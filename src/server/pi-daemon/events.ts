import type { AppEnv, AppHono } from "@server/common/hono"
import { ApiPath } from "@shared/api-path"
import { describeError } from "@shared/format"
import type { Context } from "hono"
import { type PiDaemonTarget, resolvePiDaemonTarget } from "./client"

export type PiDaemonEventDeps = {
  fetchImpl?: typeof fetch
  resolveTarget?: () => PiDaemonTarget
}

const cleanupStream = (
  upstreamBody: ReadableStream<Uint8Array>,
  controller: AbortController,
  onAbort: () => void,
  requestSignal: AbortSignal
): ReadableStream<Uint8Array> => {
  const reader = upstreamBody.getReader()
  let cleaned = false
  const cleanup = () => {
    if (cleaned) return
    cleaned = true
    requestSignal.removeEventListener("abort", onAbort)
  }
  return new ReadableStream<Uint8Array>({
    async pull(streamController) {
      try {
        const { done, value } = await reader.read()
        if (done) {
          cleanup()
          streamController.close()
          return
        }
        streamController.enqueue(value)
      } catch (error) {
        cleanup()
        streamController.error(error)
      }
    },
    cancel() {
      cleanup()
      controller.abort()
      return reader.cancel().catch(() => undefined)
    },
  })
}

/**
 * pi-daemon SSE 事件流透传端点（传输例外，不进 OpenAPI 契约）。
 * 事件只用于通知前端刷新缓存，不承担数据真相；连接由 auth 中间件统一鉴权。
 */
export const registerPiDaemonEventEndpoint = (
  app: AppHono,
  deps: PiDaemonEventDeps = {}
): void => {
  const fetchImpl = deps.fetchImpl ?? fetch
  const targetOf = deps.resolveTarget ?? resolvePiDaemonTarget

  app.get(ApiPath.piDaemonEvents, async (c: Context<AppEnv>) => {
    let target: PiDaemonTarget
    try {
      target = targetOf()
    } catch (error) {
      return c.json({ message: describeError(error) }, 500)
    }
    const controller = new AbortController()
    let upstream: Response
    try {
      upstream = await fetchImpl(`${target.baseUrl}/events`, {
        headers: { Accept: "text/event-stream" },
        signal: controller.signal,
      })
    } catch (error) {
      return c.json(
        {
          message: `无法连接 pi-daemon 事件流（${target.baseUrl}）：${describeError(error)}`,
        },
        500
      )
    }
    if (!upstream.ok || !upstream.body) {
      return c.json(
        {
          message: `pi-daemon 事件流不可用：HTTP ${upstream.status}`,
        },
        500
      )
    }
    const requestSignal = c.req.raw.signal
    const abortUpstream = () => controller.abort()
    requestSignal.addEventListener("abort", abortUpstream, { once: true })
    return new Response(
      cleanupStream(
        upstream.body,
        controller,
        abortUpstream,
        requestSignal
      ) as unknown as BodyInit,
      {
        status: 200,
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
          "X-Accel-Buffering": "no",
        },
      }
    )
  })
}
