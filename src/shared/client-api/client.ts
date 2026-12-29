import { ApiErrorSchema, TASK_REQUEST_ID_HEADER } from "@shared/api-contract"
import type { ContractDomainApps } from "@shared/api-contract/client-types"
import { hc } from "hono/client"
import { resolveTargetApiPath } from "./host-target"
import {
  getWebDeviceId,
  LOGDUCK_APP,
  newTraceId,
  sendLogDuckLogs,
  webAppVersion,
} from "./logduck"
import { beginWrite } from "./write-activity"

/**
 * 客户端等待的上限：超过就不再等这一次响应。
 * 它只解除等待，不等于服务端停止工作，也不触发重发——结果未知时必须去核实。
 */
const NETWORK_WAIT_MS = 60_000

const WRITE_METHODS = ["POST", "PUT", "PATCH", "DELETE"]

type ResponseRequestMeta = {
  method: string
  url: string
}

const responseRequestMeta = new WeakMap<Response, ResponseRequestMeta>()

const formatRequestUrl = (url: string): string => {
  try {
    if (typeof window !== "undefined" && window.location?.origin) {
      const parsed = new URL(url, window.location.origin)
      if (parsed.origin === window.location.origin) {
        return `${parsed.pathname}${parsed.search}`
      }
    }
  } catch {
    // 非法 URL 时原样返回
  }
  return url
}

export const appendRequestUrl = (
  message: string,
  requestUrl?: string | null,
  method?: string | null
): string => {
  if (!requestUrl) return message
  const target = formatRequestUrl(requestUrl)
  const label = method ? `${method.toUpperCase()} ${target}` : target
  return message.includes(target) ? message : `${message}（${label}）`
}

export class ApiRequestError extends Error {
  readonly requestUrl: string | null
  readonly method: string | null

  constructor(
    message: string,
    readonly status: number | null,
    readonly responseBody?: unknown,
    cause?: unknown,
    /** 写操作在结果无法确认时为 true：不能提示成功，也不能自动重试。 */
    readonly resultUnknown = false,
    /** 已登记的请求标识：即使这次响应丢失，也能据此查回任务。 */
    readonly requestId: string | null = null,
    requestUrl: string | null = null,
    method: string | null = null
  ) {
    super(appendRequestUrl(message, requestUrl, method), { cause })
    this.name = "ApiRequestError"
    this.requestUrl = requestUrl
    this.method = method
  }
}

const errorMessage = (body: unknown): string | null => {
  if (typeof body === "string" && body.trim()) return body.trim()
  if (body && typeof body === "object" && "message" in body) {
    const message = body.message
    return typeof message === "string" && message.trim() ? message : null
  }
  return null
}

export type ApiResult = {
  status: number
  body: unknown
  headers?: Headers
  requestUrl?: string | null
  method?: string | null
}

export const unwrap = <T>(result: ApiResult): T => {
  if (result.status >= 200 && result.status < 300) return result.body as T
  const detail = errorMessage(result.body)
  throw new ApiRequestError(
    detail
      ? `请求失败（HTTP ${result.status}）：${detail}`
      : `请求失败（HTTP ${result.status}）`,
    result.status,
    result.body,
    undefined,
    ApiErrorSchema.safeParse(result.body).data?.executionStatus === "unknown",
    null,
    result.requestUrl ?? null,
    result.method ?? null
  )
}

const parseResponseBody = async (response: Response): Promise<unknown> => {
  const text = await response.text()
  if (!text) return undefined
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

export const readApiResult = async (response: Response): Promise<ApiResult> => {
  const meta = responseRequestMeta.get(response)
  return {
    status: response.status,
    body: await parseResponseBody(response),
    headers: response.headers,
    requestUrl: meta?.url ?? (response.url || null),
    method: meta?.method ?? null,
  }
}

export const unwrapResponse = async <T>(response: Response): Promise<T> =>
  unwrap<T>(await readApiResult(response))

/**
 * 生成一次写操作的请求标识。服务端据此复用任务记录：网络重试不会变成第二次执行，
 * 响应丢失也能按这个标识查回任务。
 */
export const newRequestId = (): string => {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  const hex = [...bytes]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
  return `req_${hex}`
}

/**
 * 统一通过 crypto.getRandomValues 生成符合 RFC 4122 v4 规范的 UUID，
 * 避免浏览器在局域网 HTTP 等非安全上下文中因缺少 crypto.randomUUID 而报错。
 */
export const newUuid = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** 写操作的请求标识头；键取自契约里的常量，保证与服务端校验一致。 */
export const taskRequestHeaders = (
  requestId: string
): { [TASK_REQUEST_ID_HEADER]: string } => ({
  [TASK_REQUEST_ID_HEADER]: requestId,
})

/** 请求是写操作：结果未知时的措辞与重试策略都不同。 */
export const assertWriteOnline = (): void => {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new ApiRequestError("当前离线，操作未发送", 0)
  }
}

export const isWriteMethod = (method: string): boolean =>
  WRITE_METHODS.includes(method.toUpperCase())

/**
 * 自定义 query 序列化：
 * - 对象或对象数组（如数据库筛选/排序/复合主键）序列化成单个 JSON 字符串，配对 jsonArrayQuery；
 * - 原始值数组按重复键展开（key=a&key=b），配对 stringArrayQuery。
 */
const buildSearchParams = (query: Record<string, unknown>): URLSearchParams => {
  const searchParams = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined) continue
    if (Array.isArray(value)) {
      if (
        value.length > 0 &&
        value.some((item) => item !== null && typeof item === "object")
      ) {
        searchParams.set(key, JSON.stringify(value))
      } else {
        for (const item of value) {
          if (item === undefined) continue
          searchParams.append(key, String(item))
        }
      }
      continue
    }
    if (value !== null && typeof value === "object") {
      searchParams.set(key, JSON.stringify(value))
      continue
    }
    searchParams.set(key, String(value))
  }
  return searchParams
}

const requestPathOf = (input: RequestInfo | URL): string => {
  if (typeof input === "string") return input
  if (input instanceof URL) return `${input.pathname}${input.search}`
  return input.url
}

export type RequestLogSink = (
  level: "warn" | "error",
  message: string,
  extra: Record<string, unknown>,
  options: { traceId: string; durationMs: number; tag?: string }
) => void

let requestLogSink: RequestLogSink | null = null

/** 由 web 端启动时挂载，使请求层日志复用统一缓冲、脱敏与离线队列。 */
export const setRequestLogSink = (sink: RequestLogSink | null): void => {
  requestLogSink = sink
}

const currentPageUrl = (): string | undefined => {
  try {
    return `${window.location.pathname}${window.location.search}`
  } catch {
    return undefined
  }
}

/** 前端统一走相对路径，所有请求都附带访问密码与任务请求标识。 */
/** 请求层上报：只打慢请求与失败请求，避免把 3 秒轮询写成日志灾。 */
export const reportRequestEvent = (
  level: "warn" | "error",
  message: string,
  traceId: string,
  durationMs: number,
  extra: Record<string, unknown>
): void => {
  const url = currentPageUrl()
  const mergedExtra = url && extra.url === undefined ? { ...extra, url } : extra
  if (requestLogSink) {
    requestLogSink(level, message, mergedExtra, {
      traceId,
      durationMs,
      tag: "perf",
    })
    return
  }
  void sendLogDuckLogs([
    {
      app: LOGDUCK_APP,
      version: webAppVersion(),
      platform: "web",
      device_id: getWebDeviceId(),
      level,
      tag: "perf",
      message,
      trace_id: traceId,
      duration_ms: Math.round(durationMs),
      timestamp: Date.now(),
      extra: mergedExtra,
    },
  ])
}

const LOCAL_API_BUDGET_MS = 300
const REMOTE_API_BUDGET_MS = 2_000

const stripQuery = (path: string): string => {
  const idx = path.indexOf("?")
  return idx >= 0 ? path.slice(0, idx) : path
}

const budgetForTargetPath = (targetPath: string): number =>
  targetPath.startsWith("/api/hosts/")
    ? REMOTE_API_BUDGET_MS
    : LOCAL_API_BUDGET_MS

/**
 * 传输例外（SSE / 文件下载 / 表单上传）使用的 fetch 包装：
 * 统一附带 x-trace-id 并在失败或超预算时上报 LogDuck。
 */
export const loggedFetch = async (
  input: RequestInfo | URL,
  init?: RequestInit,
  options?: { skipSlowLog?: boolean; hostId?: string; rawPath?: string }
): Promise<Response> => {
  const targetPath = requestPathOf(input)
  const logicalPath = options?.rawPath ?? targetPath
  const method = (init?.method ?? "GET").toUpperCase()
  const headers = new Headers(init?.headers)
  const traceId = headers.get("x-trace-id") ?? newTraceId()
  headers.set("x-trace-id", traceId)
  const startedAt = performance.now()
  const budgetMs = budgetForTargetPath(targetPath)
  const hostExtra = options?.hostId ? { host_id: options.hostId } : {}
  let response: Response
  try {
    response = await fetch(input, { ...init, method, headers })
  } catch (error) {
    if (!init?.signal?.aborted) {
      const reason =
        error instanceof Error && error.name === "TimeoutError"
          ? "timeout"
          : "network_error"
      reportRequestEvent(
        "warn",
        "web.api_network_error",
        traceId,
        performance.now() - startedAt,
        {
          status: 0,
          method,
          path: stripQuery(logicalPath),
          reason,
          budget_ms: 0,
          target_path: targetPath,
          ...hostExtra,
        }
      )
    }
    throw error
  }
  const durationMs = performance.now() - startedAt
  if (response.status >= 400) {
    reportRequestEvent(
      response.status >= 500 ? "error" : "warn",
      "web.api_error",
      traceId,
      durationMs,
      {
        status: response.status,
        method,
        path: stripQuery(logicalPath),
        budget_ms: budgetMs,
        target_path: targetPath,
        ...hostExtra,
      }
    )
  } else if (!options?.skipSlowLog && durationMs > budgetMs) {
    reportRequestEvent("warn", "web.api_slow", traceId, durationMs, {
      status: response.status,
      method,
      path: stripQuery(logicalPath),
      budget_ms: budgetMs,
      target_path: targetPath,
      ...hostExtra,
    })
  }
  responseRequestMeta.set(response, { method, url: targetPath })
  return response
}

const createHonoFetch =
  (hostId?: string): typeof fetch =>
  async (input, init) => {
    const path = requestPathOf(input)
    const method = (init?.method ?? "GET").toUpperCase()
    const requestHeaders = new Headers(init?.headers)
    // 访问密码从 cookie 读出后放进 Authorization：不依赖 cookie 自动携带。
    const write = isWriteMethod(method)
    const requestId = requestHeaders.get(TASK_REQUEST_ID_HEADER)
    if (write) assertWriteOnline()
    // 跨端 trace：每个动作带一个 trace_id，服务端与远程主机日志沿用它。
    const traceId = requestHeaders.get("x-trace-id") ?? newTraceId()
    requestHeaders.set("x-trace-id", traceId)
    const startedAt = performance.now()
    const endWrite = write ? beginWrite() : () => {}
    try {
      const targetPath = resolveTargetApiPath(path, hostId)
      const timeoutSignal = AbortSignal.timeout(NETWORK_WAIT_MS)
      const combined = init?.signal
        ? AbortSignal.any([init.signal, timeoutSignal])
        : timeoutSignal

      let response: Response
      try {
        response = await fetch(targetPath, {
          ...init,
          method,
          headers: requestHeaders,
          credentials: "same-origin",
          signal: combined,
        })
      } catch (error) {
        const exceeded =
          timeoutSignal.aborted ||
          (error instanceof Error && error.name === "TimeoutError")
        const message = exceeded
          ? write
            ? "等待响应超时，结果未知，请重新读取确认"
            : "请求超时"
          : write
            ? "请求结果未知，请重新读取确认"
            : "网络请求失败"
        reportRequestEvent(
          "warn",
          "web.api_network_error",
          traceId,
          performance.now() - startedAt,
          {
            status: 0,
            method,
            path: stripQuery(path),
            reason: exceeded ? "timeout" : "network_error",
            budget_ms: 0,
            target_path: targetPath,
            ...(hostId ? { host_id: hostId } : {}),
          }
        )
        throw new ApiRequestError(
          message,
          null,
          undefined,
          error,
          write,
          requestId,
          targetPath,
          method
        )
      }
      let text: string
      try {
        text = await response.text()
      } catch (error) {
        throw new ApiRequestError(
          write ? "响应中断，结果未知，请重新读取确认" : "响应读取失败",
          null,
          undefined,
          error,
          write,
          requestId,
          targetPath,
          method
        )
      }
      const nullBodyStatus =
        response.status === 204 ||
        response.status === 205 ||
        response.status === 304
      const durationMs = performance.now() - startedAt
      const budgetMs = budgetForTargetPath(targetPath)
      if (response.status >= 400) {
        reportRequestEvent(
          response.status >= 500 ? "error" : "warn",
          "web.api_error",
          traceId,
          durationMs,
          {
            status: response.status,
            method,
            path: stripQuery(path),
            budget_ms: budgetMs,
            target_path: targetPath,
            ...(hostId ? { host_id: hostId } : {}),
          }
        )
      } else if (durationMs > budgetMs) {
        reportRequestEvent("warn", "web.api_slow", traceId, durationMs, {
          status: response.status,
          method,
          path: stripQuery(path),
          budget_ms: budgetMs,
          target_path: targetPath,
          ...(hostId ? { host_id: hostId } : {}),
        })
      }
      const wrapped = new Response(
        nullBodyStatus || text.length === 0 ? null : text,
        {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
        }
      )
      responseRequestMeta.set(wrapped, { method, url: targetPath })
      return wrapped
    } finally {
      endWrite()
    }
  }

const honoFetch = createHonoFetch()

export const createDomainClient = <K extends keyof ContractDomainApps>(
  hostId?: string
) =>
  hc<ContractDomainApps[K]>("", {
    fetch: hostId ? createHonoFetch(hostId) : honoFetch,
    buildSearchParams,
  })
