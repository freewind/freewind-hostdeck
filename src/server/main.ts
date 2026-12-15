import { serve } from "@hono/node-server"
import { serveStatic } from "@hono/node-server/serve-static"
import { createApp } from "./app"
import {
  registerDatabaseUser,
  runStartupMaintenanceBarrier,
} from "./common/database-maintenance"
import { runPendingRestore } from "./database/backups/restore"
import { hasPendingRestoreWork } from "./database/backups/restore-plan"
import {
  createEmbeddedStaticMiddleware,
  type EmbeddedWebAssetMap,
} from "./embedded-static"
import { IS_ROUTER_BUNDLE, resolveServerPort, WEB_DIST_DIR } from "./env"
import { createTaskRuntime } from "./tasks/runtime"
import { startTrafficSampler } from "./traffic/service"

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

  const app = createApp({ tasks })
  if (options.embeddedAssets) {
    app.use("*", createEmbeddedStaticMiddleware(options.embeddedAssets))
  } else {
    app.use("*", serveStatic({ root: WEB_DIST_DIR }))
  }

  if (restoreOutcome?.status === "applied") {
    console.log(`[hostdeck] ${restoreOutcome.message}，启动迁移已通过`)
  }

  const port = resolveServerPort()
  const BIND_HOST = "0.0.0.0"
  const server = serve({ fetch: app.fetch, port, hostname: BIND_HOST }, () => {
    console.log(
      `[hostdeck] 服务已启动：http://127.0.0.1:${port}（监听 ${BIND_HOST}）`
    )
    // 禁止后台定时主动触发全盘索引扫描，仅保留手动触发入口。
    startTrafficSampler()
  })

  // 端口来自 package.json 的 ports.prod：被占用时直接启动失败，不自动换端口。
  server.on("error", (error) => {
    console.error(`[hostdeck] 无法监听 ${BIND_HOST}:${port}：${error.message}`)
    process.exit(1)
  })

  /**
   * 关闭时先停止接收新请求，再中止执行中的任务。
   */
  const shutdown = (signal: string): void => {
    console.log(`[hostdeck] 收到 ${signal}，正在停止服务`)
    server.close()
    tasks.runner.shutdown()
    tasks.store.close()
    databaseUser.unregister()
    process.exit(0)
  }

  process.on("SIGINT", () => shutdown("SIGINT"))
  process.on("SIGTERM", () => shutdown("SIGTERM"))
}

if (!IS_ROUTER_BUNDLE) {
  await startServer()
}
