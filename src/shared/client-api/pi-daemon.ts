import type {
  ActionResponse,
  PiDaemonProcessDetail,
  PiDaemonProcessList,
  PiDaemonRpcMethod,
  PiDaemonRpcResult,
  PiDaemonServiceAction,
  PiDaemonSseEvent,
  PiDaemonStatus,
} from "@shared/api-contract"
import { PiDaemonSseEventSchema } from "@shared/api-contract/schemas/pi-daemon"
import { ApiPath } from "@shared/api-path"
import {
  ApiRequestError,
  createDomainClient,
  loggedFetch,
  taskRequestHeaders,
  unwrapResponse,
} from "./client"
import { type Execution, runExecution } from "./execution"
import { resolveTargetApiPath } from "./host-target"
import { parseSseFrames } from "./sse"

const piDaemonApi = createDomainClient<"piDaemon">()

export const fetchPiDaemonStatus = async (): Promise<PiDaemonStatus> =>
  unwrapResponse<PiDaemonStatus>(
    await piDaemonApi.api["pi-daemon"].status.$get()
  )

export const fetchPiDaemonProcesses = async (): Promise<PiDaemonProcessList> =>
  unwrapResponse<PiDaemonProcessList>(
    await piDaemonApi.api["pi-daemon"].processes.$get()
  )

export const fetchPiDaemonProcess = async (
  id: string
): Promise<PiDaemonProcessDetail> =>
  unwrapResponse<PiDaemonProcessDetail>(
    await piDaemonApi.api["pi-daemon"].processes[":id"].$get({
      param: { id },
    })
  )

export const rpcPiDaemonProcess = async (
  id: string,
  method: PiDaemonRpcMethod,
  args: unknown[] = []
): Promise<PiDaemonRpcResult> =>
  unwrapResponse<PiDaemonRpcResult>(
    await piDaemonApi.api["pi-daemon"].processes[":id"].rpc.$post({
      param: { id },
      json: { method, args },
    })
  )

export const abortPiDaemonProcess = async (
  id: string
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await piDaemonApi.api["pi-daemon"].processes[":id"].abort.$post({
      param: { id },
    })
  )

export const stopPiDaemonProcess = async (
  id: string
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await piDaemonApi.api["pi-daemon"].processes[":id"].$delete({
      param: { id },
    })
  )

/** 服务启停由请求标识驱动：服务端据此复用任务，重发不会变成第二次执行。 */
export const controlPiDaemonService = async (
  requestId: string,
  input: PiDaemonServiceAction
): Promise<Execution<ActionResponse>> =>
  runExecution<ActionResponse>(() =>
    piDaemonApi.api["pi-daemon"].service.$post({
      json: input,
      header: taskRequestHeaders(requestId),
    })
  )

export type PiDaemonStreamEvent = PiDaemonSseEvent | { type: "connected" }

/**
 * 订阅 pi-daemon 实时事件流。
 *
 * SSE 是传输例外：事件只用于通知前端刷新缓存，不是数据真相来源，
 * 断线后由调用方重新订阅并重新读取真实数据。
 */
export const subscribePiDaemonEvents = async (options: {
  signal: AbortSignal
  onOpen?: () => void
  onEvent: (event: PiDaemonStreamEvent) => void
}): Promise<void> => {
  const targetUrl = resolveTargetApiPath(ApiPath.piDaemonEvents)
  const response = await loggedFetch(
    targetUrl,
    {
      headers: { Accept: "text/event-stream" },
      signal: options.signal,
    },
    { skipSlowLog: true, rawPath: ApiPath.piDaemonEvents }
  )
  if (!response.ok) {
    let message = `pi-daemon 事件流订阅失败：HTTP ${response.status}`
    const text = await response.text().catch(() => "")
    try {
      const parsed: unknown = JSON.parse(text)
      if (
        typeof parsed === "object" &&
        parsed !== null &&
        "message" in parsed &&
        typeof (parsed as { message?: unknown }).message === "string" &&
        (parsed as { message: string }).message.trim() !== ""
      ) {
        message = (parsed as { message: string }).message
      }
    } catch {
      // 非 JSON 错误体时使用通用文案
    }
    throw new ApiRequestError(
      message,
      response.status,
      undefined,
      undefined,
      false,
      null,
      targetUrl,
      "GET"
    )
  }
  if (!response.body) {
    throw new ApiRequestError(
      "pi-daemon 事件流没有响应体",
      response.status,
      undefined,
      undefined,
      false,
      null,
      targetUrl,
      "GET"
    )
  }
  options.onOpen?.()
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return
    buffer += decoder.decode(value, { stream: true })
    const frames = parseSseFrames(buffer)
    buffer = frames.rest
    for (const frame of frames.events) {
      if (frame.event === "connected" || frame.event === "heartbeat") {
        options.onEvent({ type: "connected" })
        continue
      }
      if (frame.event !== "message") continue
      try {
        const parsed = PiDaemonSseEventSchema.safeParse(JSON.parse(frame.data))
        if (parsed.success) options.onEvent(parsed.data)
      } catch {
        // 单帧解析失败不影响后续事件
      }
    }
  }
}
