import { createDomainApp } from "@server/common/hono"
import { currentTraceId } from "@server/common/logduck/trace"
import { LOGDUCK_URL } from "@server/env"
import { logduckRoutes } from "@shared/api-contract/routes/logduck"

const FORWARD_TIMEOUT_MS = 3_000

/**
 * 浏览器日志上报的同源代理。
 *
 * 页面经它转发到 LOGDUCK_URL，解决 HTTPS 混合内容与地址不外露；
 * 转发失败绝不写回本地队列（避免 LogDuck 宕机时自激），对浏览器始终静默 204。
 */
export const createLogduckApp = () =>
  createDomainApp().openapi(logduckRoutes.postLogs, async (c) => {
    const body = c.req.valid("json")
    const entries = Array.isArray(body) ? body : [body]
    if (!LOGDUCK_URL) return c.body(null, 204)
    const traceId = currentTraceId()
    try {
      const response = await fetch(`${LOGDUCK_URL}/api/logs`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(traceId ? { "x-trace-id": traceId } : {}),
        },
        body: JSON.stringify(entries),
        signal: AbortSignal.timeout(FORWARD_TIMEOUT_MS),
      })
      if (!response.ok) {
        process.stderr.write(
          `[hostdeck] [logduck] 代理转发失败：HTTP ${response.status}\n`
        )
      }
    } catch (error) {
      process.stderr.write(
        `[hostdeck] [logduck] 代理转发失败：${error instanceof Error ? error.message : String(error)}\n`
      )
    }
    return c.body(null, 204)
  })
