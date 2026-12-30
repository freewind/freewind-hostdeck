import type {
  Server as HttpServer,
  IncomingMessage,
  ServerResponse,
} from "node:http"
import { getRequestListener } from "@hono/node-server"
import type { Plugin } from "vite"

type RequestListener = (
  incoming: IncomingMessage,
  outgoing: ServerResponse
) => Promise<void>

type HonoAppLike = {
  fetch: Parameters<typeof getRequestListener>[0]
}

/** server 与契约变化都要重建 app，否则改了代码路由仍是旧的。 */
const RELOADED_PREFIXES = ["src/server/", "src/shared/"]

/**
 * dev 时把后端 API 作为中间件挂进 Vite dev server，让页面与 /api 共用同一个端口，
 * 不再需要 devProxy 和独立启动的后端进程。
 */
export const devApiPlugin = (): Plugin => ({
  name: "dev-api-middleware",
  configureServer(server) {
    let listenerPromise: Promise<RequestListener> | null = null

    const loadListener = (): Promise<RequestListener> => {
      listenerPromise ??= server
        .ssrLoadModule("/src/server/app.ts")
        .then((module) => {
          const app = (module as { createApp: () => HonoAppLike }).createApp()
          return getRequestListener(app.fetch)
        })
      return listenerPromise
    }

    if (server.httpServer) {
      const httpServer = server.httpServer as HttpServer
      httpServer.on("upgrade", (req, socket, head) => {
        if (req.url?.match(/^\/api\/ios\/devices\/[^/]+\/vnc-ws(\?|$)/)) {
          void server
            .ssrLoadModule("/src/server/ios/vnc-ws-bridge.ts")
            .then((mod) => {
              const fn = (
                mod as {
                  handleIosVncUpgrade: (
                    r: IncomingMessage,
                    s: typeof socket,
                    h: Buffer
                  ) => boolean
                }
              ).handleIosVncUpgrade
              fn(req, socket, head)
            })
            .catch((error: unknown) => {
              console.error("[hostdeck] iOS VNC WS 桥加载失败", error)
              socket.destroy()
            })
          return
        }
        if (
          req.url?.match(/^\/api\/linux-qq\/instances\/[^/]+\/vnc-ws(\?|$)/)
        ) {
          void server
            .ssrLoadModule("/src/server/linux-qq/vnc-ws-bridge.ts")
            .then((mod) => {
              const fn = (
                mod as {
                  handleLinuxQqVncUpgrade: (
                    r: IncomingMessage,
                    s: typeof socket,
                    h: Buffer
                  ) => boolean
                }
              ).handleLinuxQqVncUpgrade
              fn(req, socket, head)
            })
            .catch((error: unknown) => {
              console.error("[hostdeck] Linux QQ VNC WS 桥加载失败", error)
              socket.destroy()
            })
          return
        }
        if (req.url?.match(/^\/api\/hosts\/([^/]+\/proxy\/|relay(\?|$))/)) {
          void Promise.all([
            server.ssrLoadModule("/src/server/hosts/proxy.ts"),
            server.ssrLoadModule("/src/server/hosts/store.ts"),
          ])
            .then(([proxyMod, storeMod]) => {
              const fn = (
                proxyMod as {
                  handleHostProxyUpgrade: (
                    r: IncomingMessage,
                    s: typeof socket,
                    h: Buffer,
                    st: unknown
                  ) => boolean
                }
              ).handleHostProxyUpgrade
              const getHostStore = (storeMod as { getHostStore: () => unknown })
                .getHostStore
              fn(req, socket, head, getHostStore())
            })
            .catch((error: unknown) => {
              console.error("[hostdeck] 跨主机 WS 代理加载失败", error)
              socket.destroy()
            })
        }
      })
    }

    const root = server.config.root
    const dropCachedApp = (file: string): void => {
      const relative = (
        file.startsWith(root) ? file.slice(root.length + 1) : file
      ).replaceAll("\\", "/")
      if (RELOADED_PREFIXES.some((prefix) => relative.startsWith(prefix))) {
        listenerPromise = null
      }
    }
    server.watcher.on("change", dropCachedApp)
    server.watcher.on("add", dropCachedApp)
    server.watcher.on("unlink", dropCachedApp)

    server.middlewares.use((request, response, next) => {
      if (!request.url?.startsWith("/api")) {
        next()
        return
      }
      void loadListener()
        .then((listener) => listener(request, response))
        .catch((error: unknown) => {
          console.error("[hostdeck] 后端 app 加载失败", error)
          response.statusCode = 502
          response.setHeader("content-type", "application/json; charset=utf-8")
          response.end(JSON.stringify({ message: "后端接口加载失败" }))
        })
    })
  },
})
