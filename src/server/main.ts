import type { Server as HttpServer } from "node:http"
import { hostname } from "node:os"
import { serve } from "@hono/node-server"
import { serveStatic } from "@hono/node-server/serve-static"
import { createApp } from "./app"
import {
  registerDatabaseUser,
  runStartupMaintenanceBarrier,
} from "./common/database-maintenance"
import { logduck } from "./common/logduck/client"
import { runPendingRestore } from "./database/backups/restore"
import { hasPendingRestoreWork } from "./database/backups/restore-plan"
import {
  createEmbeddedStaticMiddleware,
  type EmbeddedWebAssetMap,
} from "./embedded-static"
import {
  APP_VERSION,
  DATA_DIR,
  IS_ROUTER_BUNDLE,
  LOGDUCK_URL,
  resolveServerPort,
  WEB_DIST_DIR,
} from "./env"
import { createFileSyncRuntime } from "./file-sync/scheduler"
import { registerSelfRestartHandler } from "./global/self-deploy"
import { attachHostProxyWsBridge } from "./hosts/proxy"
import { getHostStore } from "./hosts/store"
import { attachIosVncWsBridge } from "./ios/vnc-ws-bridge"
import { attachLinuxQqVncWsBridge } from "./linux-qq/vnc-ws-bridge"
import { napcatWsListener } from "./napcat/listener"
import { createSchedulesRuntime } from "./schedules/handlers"
import { createTaskRuntime } from "./tasks/runtime"

export type StartServerOptions = {
  /** 单文件 bundle 内嵌的前端静态资源；缺省时从 WEB_DIST_DIR 读取。 */
  embeddedAssets?: EmbeddedWebAssetMap
}

/**
 * 启动顺序（不可调换）：
 * 1. 维护屏障：有恢复计划时先完成受控恢复——此时还没有任何业务连接；
 * 2. 登记本进程为数据库使用者（登记晚于恢复，否则会挡住自己）；
 * 3. 创建任务运行时与业务连接，最后才启动采样与调度。
 */
export const startServer = async (
  options: StartServerOptions = {}
): Promise<void> => {
  const restoreOutcome = await runStartupMaintenanceBarrier({
    hasPendingWork: () => hasPendingRestoreWork(),
    executeRestore: () => runPendingRestore(),
  })

  const databaseUser = registerDatabaseUser("server")

  const tasks = createTaskRuntime()
  const schedules = createSchedulesRuntime()
  const fileSync = createFileSyncRuntime(getHostStore())

  const app = createApp({ tasks, schedules, fileSync })
  if (options.embeddedAssets) {
    app.use("*", createEmbeddedStaticMiddleware(options.embeddedAssets))
  } else {
    // 与单文件内嵌中间件保持一致：入口 HTML / sw.js 强制协商缓存，带 hash 的 /assets/* 长缓存。
    app.use("*", async (c, next) => {
      await next()
      if (c.req.method !== "GET" && c.req.method !== "HEAD") return
      if (c.res.status !== 200 || c.res.headers.has("cache-control")) return
      const pathname = new URL(c.req.url).pathname
      if (pathname.startsWith("/api/")) return
      c.res.headers.set(
        "cache-control",
        pathname.startsWith("/assets/")
          ? "public, max-age=31536000, immutable"
          : "no-cache"
      )
    })
    app.use("*", serveStatic({ root: WEB_DIST_DIR }))
  }

  if (restoreOutcome?.status === "applied") {
    logduck.info(`${restoreOutcome.message}，启动迁移已通过`, {
      tag: "lifecycle",
    })
  }

  const port = resolveServerPort()
  const BIND_HOST = "0.0.0.0"
  let activeConnections = 0
  let stopHeartbeat: (() => void) | null = null
  const server = serve({ fetch: app.fetch, port, hostname: BIND_HOST }, () => {
    logduck.info("app_started", {
      tag: "lifecycle",
      extra: {
        version: APP_VERSION,
        node: process.version,
        platform: process.platform,
        host: hostname(),
        data_dir: DATA_DIR,
        logduck_configured: LOGDUCK_URL.length > 0,
      },
    })
    // 心跳：startServer 只在真实常驻进程里跑（开发 Vite 中间件与测试都不走这里）。
    stopHeartbeat = logduck.startHeartbeat({
      intervalSec: 60,
      status: () => (logduck.pendingCount() > 10 ? "degraded" : "ok"),
      metrics: () => ({
        mem_mb: Math.round(process.memoryUsage().rss / 1024 / 1024),
        active_handles: process.getActiveResourcesInfo().length,
        pending_logs: logduck.pendingCount(),
        active_conns: activeConnections,
      }),
    })
    schedules.scheduler.start()
    fileSync.startScheduler()
    napcatWsListener.start()
    // 主机配置与密文等跨主机同步统一由「全局视角 → 数据同步」手动触发并校验摘要，不在启动时静默覆盖。
    // 禁止后台定时主动触发全盘索引扫描，仅保留手动触发入口。
  })
  server.on("connection", (socket) => {
    activeConnections += 1
    socket.once("close", () => {
      activeConnections = Math.max(0, activeConnections - 1)
    })
  })
  attachIosVncWsBridge(server as HttpServer)
  attachLinuxQqVncWsBridge(server as HttpServer)
  attachHostProxyWsBridge(server as HttpServer, getHostStore())

  // 端口来自 package.json 的 ports.prod：被占用时直接启动失败，不自动换端口。
  server.on("error", (error) => {
    const message = `无法监听 ${BIND_HOST}:${port}：${error.message}`
    logduck.error(message, { tag: "lifecycle" })
    console.error(`[hostdeck] ${message}`)
    void logduck.shutdown(1000).finally(() => process.exit(1))
  })

  /**
   * 关闭时先停止接收新请求，再中止执行中的任务，最后限时把日志队列发出去。
   */
  const shutdown = async (signal: string, exitCode = 0): Promise<void> => {
    // 提前写入 exitCode，防止 await logduck.shutdown 期间事件循环排空导致自然退出为 0，
    // 使 systemd Restart=on-failure 误判为正常停止而不自动拉起。
    process.exitCode = exitCode
    logduck.info(`收到 ${signal}，正在停止服务`, { tag: "lifecycle" })
    stopHeartbeat?.()
    server.close()
    schedules.scheduler.stop()
    schedules.runner.shutdown()
    schedules.store.close()
    fileSync.shutdown()
    fileSync.store.close()
    tasks.runner.shutdown()
    tasks.store.close()
    databaseUser.unregister()
    await logduck.shutdown(1500)
    process.exit(exitCode)
  }

  registerSelfRestartHandler((exitCode) => {
    void shutdown("SELF_DEPLOY", exitCode)
  })

  process.on("SIGINT", () => {
    void shutdown("SIGINT")
  })
  process.on("SIGTERM", () => {
    void shutdown("SIGTERM")
  })
}

if (!IS_ROUTER_BUNDLE) {
  await startServer()
}
