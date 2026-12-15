/**
 * 与 FlClash 内嵌 Mihomo 外部控制器之间的 HTTP 传输层。
 *
 * - 只允许回环 TCP 地址（127.0.0.1 / [::1]），由 discovery 层强制校验；
 * - secret 随 target 传入，仅用于请求头，绝不写入日志或返回前端；
 * - 同时支持 JSON 读写、204 空响应、以及 /traffic 持续流首包采样。
 */

const MAX_JSON_BYTES = 4 * 1024 * 1024
const MAX_STREAM_SAMPLE_BYTES = 64 * 1024
const MAX_ERROR_BODY_BYTES = 4096
const MAX_ERROR_MESSAGE_CHARS = 300
const REQUEST_TIMEOUT_MS = 2500

export type ControllerTarget = {
  kind: "tcp"
  baseUrl: URL
  secret: string | null
  source: "env" | "runtime_config"
}

export type ControllerErrorKind =
  | "controller_disabled"
  | "not_configured"
  | "unauthorized"
  | "not_found"
  | "rate_limited"
  | "request_failed"
  | "unavailable"
  | "invalid_response"

export class ControllerError extends Error {
  constructor(
    message: string,
    readonly kind: ControllerErrorKind
  ) {
    super(message)
    this.name = "ControllerError"
  }
}

/** 仅返回脱敏地址，绝不含 secret。 */
export const describeTarget = (target: ControllerTarget): string =>
  target.baseUrl.origin

const buildHeaders = (
  secret: string | null,
  hasBody: boolean
): Record<string, string> => ({
  Accept: "application/json",
  ...(hasBody ? { "Content-Type": "application/json" } : {}),
  ...(secret ? { Authorization: `Bearer ${secret}` } : {}),
})

const statusError = (status: number): ControllerError | null => {
  if (status === 401 || status === 403) {
    return new ControllerError("代理控制接口认证失败", "unauthorized")
  }
  if (status === 404) {
    return new ControllerError(
      "代理控制接口没有这个路径或目标不存在",
      "not_found"
    )
  }
  if (status === 429) {
    return new ControllerError(
      "代理控制接口请求过于频繁，请稍后重试",
      "rate_limited"
    )
  }
  if (status < 200 || status >= 300) {
    return new ControllerError(
      `代理控制接口返回错误（HTTP ${status}）`,
      "request_failed"
    )
  }
  return null
}

/** 读取上游错误响应里的 JSON message，附在错误文案后，便于定位订阅更新失败原因。 */
const readErrorDetail = async (response: Response): Promise<string> => {
  try {
    const raw = await response.text()
    if (raw.length === 0) return ""
    const trimmed = raw.slice(0, MAX_ERROR_BODY_BYTES)
    let message = ""
    try {
      const parsed = JSON.parse(trimmed) as unknown
      if (parsed && typeof parsed === "object" && "message" in parsed) {
        const value = (parsed as { message?: unknown }).message
        if (typeof value === "string") message = value.trim()
      }
    } catch {
      return ""
    }
    if (message === "") return ""
    const chars = [...message]
    return chars.length > MAX_ERROR_MESSAGE_CHARS
      ? chars.slice(0, MAX_ERROR_MESSAGE_CHARS).join("")
      : message
  } catch {
    return ""
  }
}

const isTimeout = (error: unknown): boolean =>
  error instanceof Error &&
  (error.name === "TimeoutError" || error.name === "AbortError")

const unreachable = (error: unknown): ControllerError =>
  new ControllerError(
    isTimeout(error) ? "代理控制接口响应超时" : "代理控制接口暂不可达",
    "unavailable"
  )

const parseFirstJsonObject = async (
  reader: ReadableStreamDefaultReader<Uint8Array>
): Promise<unknown> => {
  const decoder = new TextDecoder()
  let text = ""
  let depth = 0
  let inString = false
  let escaped = false
  let started = false
  let scannedLength = 0

  for (;;) {
    const chunk = await reader.read()
    if (chunk.done) break
    text += decoder.decode(chunk.value, { stream: true })
    if (Buffer.byteLength(text) > MAX_STREAM_SAMPLE_BYTES) {
      await reader.cancel()
      throw new ControllerError(
        "FlClash 流量样本超出大小限制",
        "invalid_response"
      )
    }
    for (let index = scannedLength; index < text.length; index += 1) {
      const char = text[index]
      if (!started) {
        if (char === "{") {
          started = true
          depth = 1
        }
        continue
      }
      if (inString) {
        if (escaped) escaped = false
        else if (char === "\\") escaped = true
        else if (char === '"') inString = false
        continue
      }
      if (char === '"') inString = true
      else if (char === "{") depth += 1
      else if (char === "}") depth -= 1
      if (started && depth === 0) {
        await reader.cancel()
        return JSON.parse(text.slice(text.indexOf("{"), index + 1)) as unknown
      }
    }
    scannedLength = text.length
  }
  throw new ControllerError("FlClash 未返回完整流量样本", "invalid_response")
}

const readBoundedText = async (
  reader: ReadableStreamDefaultReader<Uint8Array>
): Promise<string> => {
  const chunks: Uint8Array[] = []
  let totalBytes = 0
  for (;;) {
    const chunk = await reader.read()
    if (chunk.done) break
    totalBytes += chunk.value.byteLength
    if (totalBytes > MAX_JSON_BYTES) {
      await reader.cancel()
      throw new ControllerError(
        "FlClash 返回内容超出大小限制",
        "invalid_response"
      )
    }
    chunks.push(chunk.value)
  }
  const bytes = new Uint8Array(totalBytes)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(bytes)
}

export const requestController = async (
  target: ControllerTarget,
  endpointPath: string,
  options: {
    method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"
    body?: unknown
    signal?: AbortSignal
    timeoutMs?: number
    streamFirstObject?: boolean
    allowEmpty?: boolean
  } = {}
): Promise<unknown> => {
  const method = options.method ?? "GET"
  const timeout = AbortSignal.timeout(options.timeoutMs ?? REQUEST_TIMEOUT_MS)
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeout])
    : timeout
  const url = new URL(
    endpointPath.replace(/^\//, ""),
    target.baseUrl.href.endsWith("/")
      ? target.baseUrl
      : `${target.baseUrl.href}/`
  )
  const hasBody = options.body !== undefined

  let response: Response
  try {
    response = await fetch(url, {
      method,
      headers: buildHeaders(target.secret, hasBody),
      body: hasBody ? JSON.stringify(options.body) : undefined,
      redirect: "error",
      signal,
    })
  } catch (error) {
    throw unreachable(error)
  }

  const failure = statusError(response.status)
  if (failure) {
    if (failure.kind === "request_failed") {
      const detail = await readErrorDetail(response)
      if (detail !== "") {
        throw new ControllerError(`${failure.message}：${detail}`, failure.kind)
      }
      throw failure
    }
    await response.body?.cancel().catch(() => {})
    throw failure
  }

  if (response.status === 204) {
    return null
  }

  const contentLength = Number(response.headers.get("content-length"))
  if (Number.isFinite(contentLength) && contentLength > MAX_JSON_BYTES) {
    await response.body?.cancel().catch(() => {})
    throw new ControllerError(
      "FlClash 返回内容超出大小限制",
      "invalid_response"
    )
  }

  const reader = response.body?.getReader()
  if (!reader) {
    if (options.allowEmpty) return null
    throw new ControllerError("FlClash 未返回数据", "invalid_response")
  }

  if (options.streamFirstObject) {
    try {
      return await parseFirstJsonObject(reader)
    } catch (error) {
      if (error instanceof ControllerError) throw error
      throw new ControllerError(
        "FlClash 返回了无效流量样本",
        "invalid_response"
      )
    }
  }

  const text = await readBoundedText(reader)
  if (text.trim() === "") {
    if (options.allowEmpty) return null
    throw new ControllerError("FlClash 返回了空响应", "invalid_response")
  }
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new ControllerError("FlClash 返回了无效 JSON", "invalid_response")
  }
}
