import type { IncomingMessage, ServerResponse } from "node:http"
import { getRequestListener } from "@hono/node-server"
import type { Plugin } from "vite"

type RequestListener = (
  incoming: IncomingMessage,
  outgoing: ServerResponse
) => Promise<void>

type HonoAppLike = {
  fetch: Parameters<typeof getRequestListener>[0]
}

type McpBridgeServiceLike = {
  handleHttpRequest: RequestListener
}

/** server 与契约变化都要重建 app，否则改了代码路由仍是旧的。 */
const RELOADED_PREFIXES = ["src/server/", "src/shared/"]

const isMcpBridgeRequest = (url: string | undefined): boolean => {
  const pathname = (url ?? "/").split("?")[0]
  return pathname === "/mcp" || pathname === "/perf"
}

/**
 * dev 时把后端 API 与 MCP Bridge (/mcp, /perf) 作为中间件挂进 Vite dev server，
 * 页面、/api 与 MCP Bridge 共用同一个端口。
 */
export const devApiPlugin = (): Plugin => ({
  name: "dev-api-middleware",
  configureServer(server) {
    let listenerPromise: Promise<RequestListener> | null = null
    let bridgePromise: Promise<RequestListener> | null = null

    const loadListener = (): Promise<RequestListener> => {
      listenerPromise ??= server
        .ssrLoadModule("/src/server/app.ts")
        .then((module) => {
          const app = (module as { createApp: () => HonoAppLike }).createApp()
          return getRequestListener(app.fetch)
        })
      return listenerPromise
    }

    const loadBridge = (): Promise<RequestListener> => {
      bridgePromise ??= server
        .ssrLoadModule("/src/server/mcp-bridge/service.ts")
        .then((module) => {
          const service = (
            module as { getMcpBridgeService: () => McpBridgeServiceLike }
          ).getMcpBridgeService()
          return (req, res) => service.handleHttpRequest(req, res)
        })
      return bridgePromise
    }

    const root = server.config.root
    const dropCachedApp = (file: string): void => {
      const relative = (
        file.startsWith(root) ? file.slice(root.length + 1) : file
      ).replaceAll("\\", "/")
      if (RELOADED_PREFIXES.some((prefix) => relative.startsWith(prefix))) {
        listenerPromise = null
        bridgePromise = null
      }
    }
    server.watcher.on("change", dropCachedApp)
    server.watcher.on("add", dropCachedApp)
    server.watcher.on("unlink", dropCachedApp)

    server.middlewares.use((request, response, next) => {
      if (isMcpBridgeRequest(request.url)) {
        void loadBridge()
          .then((handler) => handler(request, response))
          .catch((error: unknown) => {
            console.error("[hostdeck] MCP Bridge 加载失败", error)
            response.statusCode = 502
            response.setHeader("content-type", "text/plain; charset=utf-8")
            response.end("MCP Bridge unavailable")
          })
        return
      }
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
