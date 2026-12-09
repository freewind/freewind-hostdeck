import type { AppHono } from "@server/common/hono"
import type { CollaborationEvent } from "@shared/api-contract/schemas/collaboration"
import { ApiPath } from "@shared/api-path"
import { streamSSE } from "hono/streaming"

type Listener = (event: CollaborationEvent) => void

/**
 * 进程内事件总线。事件只说「哪里变了」，不携带业务数据，
 * 客户端收到后必须重新读取真实数据，因此总线不承担任何一致性职责。
 */
const listeners = new Set<Listener>()

export const publishCollaborationEvent = (event: CollaborationEvent): void => {
  for (const listener of listeners) listener(event)
}

export const subscribeCollaborationEvents = (
  listener: Listener
): (() => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** SSE 事件帧：通知型事件（type: change）携带真正的 CollaborationEvent。 */
export const COLLABORATION_SSE_EVENT = "change"

/**
 * SSE 订阅端点。
 *
 * SSE 是传输例外：它不属于 OpenAPI JSON 契约，鉴权由 auth 中间件保证。
 */
export const registerCollaborationEventEndpoint = (app: AppHono): void => {
  app.get(ApiPath.collaborationEvents, (c) => {
    c.header("Connection", "keep-alive")
    return streamSSE(c, async (stream) => {
      await stream.writeSSE({ event: "ready", data: "{}" })
      await new Promise<void>((resolve) => {
        const unsubscribe = subscribeCollaborationEvents((event) => {
          void stream.writeSSE({
            event: COLLABORATION_SSE_EVENT,
            data: JSON.stringify(event),
          })
        })
        stream.onAbort(() => {
          unsubscribe()
          resolve()
        })
      })
    })
  })
}
