import { type ChildProcess, spawn } from "node:child_process"
import fs from "node:fs"
import http from "node:http"
import net from "node:net"
import os from "node:os"
import path from "node:path"
import type { Plugin } from "vite"

/** 找一个空闲的本地回环端口，供 Vite dev 下的 Go 后端监听。 */
const findFreePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.unref()
    srv.on("error", reject)
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address()
      const port = typeof addr === "object" && addr ? addr.port : 0
      srv.close((err) => (err ? reject(err) : resolve(port)))
    })
  })

/** 轮询 Go 后端 /api/health 直到就绪。 */
const waitForBackend = async (
  port: number,
  timeoutMs = 30_000
): Promise<void> => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const ok = await new Promise<boolean>((resolve) => {
      const req = http.get(
        { hostname: "127.0.0.1", port, path: "/api/health", timeout: 1000 },
        (res) => {
          res.resume()
          resolve(res.statusCode === 200)
        }
      )
      req.on("error", () => resolve(false))
      req.on("timeout", () => {
        req.destroy()
        resolve(false)
      })
    })
    if (ok) return
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error(`Go 后端在 ${timeoutMs}ms 内未就绪（127.0.0.1:${port}）`)
}

/** 增量编译 Go dev 二进制到临时路径，避免 `go run` 退出时遗留孤儿子进程。 */
const buildDevBinary = (goDir: string, outFile: string): Promise<void> =>
  new Promise((resolve, reject) => {
    const build = spawn("go", ["build", "-o", outFile, "./cmd/hostdeck"], {
      cwd: goDir,
      stdio: "inherit",
    })
    build.once("error", reject)
    build.once("exit", (code) => {
      if (code === 0) {
        resolve()
      } else {
        reject(new Error(`go build 失败（exit=${code ?? "null"}）`))
      }
    })
  })

const isGoSourceChange = (filename: string | null): boolean => {
  if (!filename) return false
  const normalized = filename.replaceAll("\\", "/")
  if (normalized.startsWith("internal/webdist/dist/")) return false
  if (normalized.endsWith("_test.go")) return false
  return (
    normalized.endsWith(".go") ||
    normalized === "go.mod" ||
    normalized === "go.sum"
  )
}

/**
 * dev 时编译并在本地回环端口运行 Go 后端，将 Vite dev server 收到的 /api/*
 * 请求（含 SSE、大文件流式上传/下载）原样转发到 Go 后端，页面与 /api 共用同一端口。
 *
 * 监听 `server/` 下的 `.go` / `go.mod` / `go.sum` 变更：自动防抖增量重编、
 * 在新端口启动就绪后无缝切换流量并停掉旧进程；编译失败时保留旧进程继续服务。
 */
export const devApiPlugin = (): Plugin => ({
  name: "dev-api-middleware",
  configureServer(server) {
    const projectRoot = server.config.root
    const goDir = path.join(projectRoot, "server")
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "hostdeck-go-dev-"))

    let activeChild: ChildProcess | null = null
    let activePort: number | null = null
    let starting: Promise<number> | null = null
    let buildSeq = 0
    let reloadTimer: ReturnType<typeof setTimeout> | null = null
    let reloadPending = false
    let closed = false

    const killChild = (proc: ChildProcess | null): void => {
      if (proc && !proc.killed) {
        proc.kill("SIGTERM")
      }
    }

    const startNewInstance = async (): Promise<number> => {
      const seq = ++buildSeq
      const binPath = path.join(tmpDir, `hostdeck-dev-${seq}`)
      const t0 = Date.now()
      await buildDevBinary(goDir, binPath)
      if (closed) return 0

      const port = await findFreePort()
      const proc = spawn(binPath, [], {
        cwd: projectRoot,
        env: {
          ...process.env,
          APP_PORT: String(port),
          HOSTDECK_MODE: "dev",
          HOSTDECK_BIND_HOST: "127.0.0.1",
          HOSTDECK_SERVE_STATIC: "0",
        },
        stdio: "inherit",
      })

      let exitedEarly = false
      proc.once("exit", (code) => {
        exitedEarly = true
        if (activeChild === proc) {
          activeChild = null
          activePort = null
        }
        if (!closed && code !== null && code !== 0) {
          console.error(`[hostdeck] Go dev 后端退出（code=${code}）`)
        }
        fs.rm(binPath, { force: true }, () => undefined)
      })

      try {
        await waitForBackend(port)
      } catch (err) {
        if (!exitedEarly) killChild(proc)
        throw err
      }

      if (closed) {
        killChild(proc)
        return 0
      }

      const prevChild = activeChild
      activeChild = proc
      activePort = port
      if (prevChild) {
        killChild(prevChild)
        console.log(
          `[hostdeck] Go 后端已热重启（${Date.now() - t0}ms，端口 ${port}）`
        )
      }
      return port
    }

    const ensureBackend = (): Promise<number> => {
      if (activePort !== null && activeChild && !activeChild.killed) {
        return Promise.resolve(activePort)
      }
      if (starting) return starting

      starting = startNewInstance().finally(() => {
        starting = null
      })
      return starting
    }

    const triggerReload = (): void => {
      if (closed) return
      if (starting) {
        reloadPending = true
        return
      }
      reloadPending = false
      starting = startNewInstance()
        .catch((err: unknown) => {
          console.error(
            "[hostdeck] Go 后端热重启编译失败，保留旧实例继续服务：",
            err instanceof Error ? err.message : err
          )
          return activePort ?? 0
        })
        .finally(() => {
          starting = null
          if (reloadPending && !closed) {
            reloadPending = false
            triggerReload()
          }
        })
    }

    const scheduleReload = (): void => {
      if (closed) return
      if (reloadTimer) clearTimeout(reloadTimer)
      reloadTimer = setTimeout(() => {
        reloadTimer = null
        triggerReload()
      }, 200)
    }

    const watcher = fs.watch(goDir, { recursive: true }, (_event, filename) => {
      if (isGoSourceChange(filename)) {
        scheduleReload()
      }
    })

    const cleanup = (): void => {
      if (closed) return
      closed = true
      if (reloadTimer) clearTimeout(reloadTimer)
      watcher.close()
      killChild(activeChild)
      activeChild = null
      activePort = null
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }

    // 启动 Vite 时预热 Go 后端，减少首次请求等待。
    void ensureBackend().catch((err) => {
      console.error("[hostdeck] Go 后端预热失败", err)
    })

    server.httpServer?.once("close", cleanup)
    process.once("SIGINT", cleanup)
    process.once("SIGTERM", cleanup)

    server.middlewares.use((request, response, next) => {
      if (!request.url?.startsWith("/api")) {
        next()
        return
      }
      void ensureBackend()
        .then((port) => {
          const upstream = http.request(
            {
              hostname: "127.0.0.1",
              port,
              path: request.url,
              method: request.method,
              headers: {
                ...request.headers,
                host: request.headers.host ?? `127.0.0.1:${port}`,
              },
            },
            (upstreamRes) => {
              response.writeHead(
                upstreamRes.statusCode ?? 502,
                upstreamRes.headers
              )
              upstreamRes.pipe(response)
            }
          )
          upstream.on("error", (error) => {
            console.error("[hostdeck] 转发到 Go 后端失败", error)
            if (!response.headersSent) {
              response.statusCode = 502
              response.setHeader(
                "content-type",
                "application/json; charset=utf-8"
              )
              response.end(JSON.stringify({ message: "Go 后端转发失败" }))
            } else {
              response.end()
            }
          })
          request.on("aborted", () => upstream.destroy())
          request.pipe(upstream)
        })
        .catch((error: unknown) => {
          console.error("[hostdeck] Go 后端启动失败", error)
          response.statusCode = 502
          response.setHeader("content-type", "application/json; charset=utf-8")
          response.end(JSON.stringify({ message: "Go 后端接口启动失败" }))
        })
    })
  },
})
