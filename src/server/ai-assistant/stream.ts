import type { AgentSession } from "@earendil-works/pi-coding-agent"
import type { Context } from "hono"
import { streamSSE } from "hono/streaming"
import {
  type ExecutionEvent,
  type ExecutionPersistence,
  startExecution,
  subscribeExecution,
} from "./runner"

/** 只依赖会话中确实要用到的能力，便于用受控替身驱动测试。 */
export type StreamableSession = Pick<
  AgentSession,
  "subscribe" | "prompt" | "abort" | "getLastAssistantText"
>

/** 只依赖 SSE 需要的响应能力，不绑定具体框架类型。 */
export type SseResponse = {
  setHeader: (name: string, value: string) => unknown
  flushHeaders: () => unknown
  write: (chunk: string) => unknown
  end: () => unknown
  on: (event: "close", listener: () => void) => unknown
}

const writeEvent = (response: SseResponse, event: ExecutionEvent): void => {
  response.write(
    `event: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`
  )
}

export const streamExecutionEvents = async (
  executionId: string,
  response: SseResponse
): Promise<void> => {
  response.setHeader("Content-Type", "text/event-stream")
  response.setHeader("Cache-Control", "no-cache")
  response.setHeader("Connection", "keep-alive")

  let settled = false
  let unsubscribe = (): void => {}
  await new Promise<void>((resolve) => {
    const finish = (): void => {
      if (settled) return
      settled = true
      resolve()
    }
    response.on("close", () => {
      unsubscribe()
      finish()
    })
    unsubscribe = subscribeExecution(executionId, {
      onEvent: (event) => writeEvent(response, event),
      onEnd: () => {
        response.end()
        finish()
      },
    })
    if (!settled) response.flushHeaders()
  })
  unsubscribe()
}

export const streamSession = async (
  session: StreamableSession,
  sessionId: string,
  prompt: string,
  response: SseResponse,
  options?: { requestId?: string | null; persistence?: ExecutionPersistence }
): Promise<void> => {
  const started = startExecution({
    session,
    sessionId,
    prompt,
    requestId: options?.requestId ?? null,
    ...(options?.persistence ? { persistence: options.persistence } : {}),
  })
  response.setHeader("x-ai-assistant-execution-id", started.execution.id)
  await streamExecutionEvents(started.execution.id, response)
}

/**
 * Hono SSE 订阅：先建立订阅（不存在时同步抛 404），再开启 SSE 流，
 * 把同步重放帧与后续实时事件依次写入，连接断开时只退订，不中止执行。
 */
export const streamExecutionSseResponse = (
  c: Context,
  executionId: string
): Response => {
  const pending: ExecutionEvent[] = []
  let ended = false
  let liveWrite: ((event: ExecutionEvent) => void) | null = null
  let liveEnd: (() => void) | null = null

  const unsubscribe = subscribeExecution(executionId, {
    onEvent: (event) => {
      if (liveWrite) liveWrite(event)
      else pending.push(event)
    },
    onEnd: () => {
      ended = true
      liveEnd?.()
    },
  })

  return streamSSE(c, async (stream) => {
    for (const event of pending) {
      await stream.writeSSE({
        event: event.type,
        data: JSON.stringify(event.data),
      })
    }
    if (ended) {
      unsubscribe()
      return
    }
    await new Promise<void>((resolve) => {
      let settled = false
      const finish = (): void => {
        if (settled) return
        settled = true
        unsubscribe()
        resolve()
      }
      liveWrite = (event) => {
        void stream
          .writeSSE({
            event: event.type,
            data: JSON.stringify(event.data),
          })
          .catch(() => finish())
      }
      liveEnd = finish
      stream.onAbort(finish)
    })
  })
}

/** 启动一次执行并返回 Hono SSE 响应，在流开启前写入 x-ai-assistant-execution-id 头。 */
export const streamSessionSseResponse = (
  c: Context,
  session: StreamableSession,
  sessionId: string,
  prompt: string,
  options?: { requestId?: string | null; persistence?: ExecutionPersistence }
): Response => {
  const started = startExecution({
    session,
    sessionId,
    prompt,
    requestId: options?.requestId ?? null,
    ...(options?.persistence ? { persistence: options.persistence } : {}),
  })
  c.header("x-ai-assistant-execution-id", started.execution.id)
  return streamExecutionSseResponse(c, started.execution.id)
}
