import { z } from "@hono/zod-openapi"
import { PublicOperationError } from "@server/common/public-error"
import { env } from "@server/env"
import type {
  PiDaemonHealth,
  PiDaemonProcessDetail,
  PiDaemonProcessInfo,
  PiDaemonProcessList,
  PiDaemonRpcMethod,
  PiDaemonRpcResult,
} from "@shared/api-contract"

export const PI_DAEMON_DEFAULT_URL = "http://127.0.0.1:56435"
const REQUEST_TIMEOUT_MS = 5_000
const MAX_RESPONSE_BYTES = 16 * 1024 * 1024

export type PiDaemonTarget = { baseUrl: string; port: number }

/** 当前配置的原始地址（未校验）：仅用于状态不可用时的展示。 */
export const piDaemonConfiguredUrl = (): string => {
  const raw = (env.PI_DAEMON_URL ?? "").trim().replace(/\/+$/, "")
  return raw || PI_DAEMON_DEFAULT_URL
}

/** 解析 pi-daemon 地址与端口；非法配置显式报错而不是静默回退默认值。 */
export const resolvePiDaemonTarget = (): PiDaemonTarget => {
  const baseUrl = piDaemonConfiguredUrl()
  let parsed: URL
  try {
    parsed = new URL(baseUrl)
  } catch {
    throw new PublicOperationError(
      500,
      `pi-daemon 地址配置非法（PI_DAEMON_URL=${baseUrl}），需为 http:// 或 https:// 开头的完整地址`
    )
  }
  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.host === ""
  ) {
    throw new PublicOperationError(
      500,
      `pi-daemon 地址配置非法（PI_DAEMON_URL=${baseUrl}），需为 http:// 或 https:// 开头的完整地址`
    )
  }
  const port =
    parsed.port !== ""
      ? Number(parsed.port)
      : parsed.protocol === "https:"
        ? 443
        : 80
  return { baseUrl, port }
}

const RawHealthSchema = z.object({
  ok: z.boolean(),
  pid: z.number().int(),
  processCount: z.number().int(),
})

const RawProcessSchema = z.object({
  id: z.string(),
  pid: z.number().int().nullable().optional(),
  cwd: z.string(),
  sessionId: z.string().optional(),
  sessionFile: z.string().optional(),
  bridgePort: z.number().int().nullable().optional(),
  startedAt: z.number(),
  alive: z.boolean(),
  exitReason: z.string().nullable().optional(),
  seq: z.number().int().optional(),
})

const RawProcessListSchema = z.object({
  processes: z.array(RawProcessSchema),
})

const RawProcessDetailSchema = z.object({
  process: RawProcessSchema,
  latestStatuses: z.array(z.record(z.string(), z.unknown())).optional(),
  turnEvents: z
    .array(
      z.object({
        seq: z.number().int(),
        event: z.record(z.string(), z.unknown()),
      })
    )
    .optional(),
})

const RawRpcSchema = z.object({ data: z.unknown() })

const RawStopSchema = z.object({ stopped: z.boolean() })

/** 只读 RPC 不改变会话状态；其余方法按写操作对待，中断时提示结果未知。 */
const READ_RPC_METHODS = new Set<PiDaemonRpcMethod>([
  "getState",
  "getSessionStats",
  "getAvailableModels",
  "getAvailableThinkingLevels",
  "getCommands",
])

const toProcessInfo = (
  raw: z.infer<typeof RawProcessSchema>
): PiDaemonProcessInfo => ({
  id: raw.id,
  pid: raw.pid ?? null,
  cwd: raw.cwd,
  sessionId: raw.sessionId ?? "",
  sessionFile: raw.sessionFile ?? "",
  bridgePort: raw.bridgePort ?? null,
  startedAt: Math.floor(raw.startedAt),
  alive: raw.alive,
  exitReason: raw.exitReason ?? null,
  seq: raw.seq ?? 0,
})

type RequestOutcome =
  | { kind: "ok"; text: string }
  | { kind: "http"; status: number; message: string }
  | { kind: "not_connected"; detail: string }
  | { kind: "failed"; detail: string }

/** 连接未建立的错误码：只有这些能断言请求未送达，其余网络失败都算结果未知。 */
const NOT_CONNECTED_CODES = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EHOSTUNREACH",
  "ENETUNREACH",
])

const errorCodeOf = (error: unknown): string | null => {
  if (typeof error !== "object" || error === null) return null
  const cause = "cause" in error ? (error as { cause?: unknown }).cause : null
  for (const candidate of [cause, error]) {
    if (typeof candidate !== "object" || candidate === null) continue
    if ("code" in candidate) {
      const code = (candidate as { code?: unknown }).code
      if (typeof code === "string") return code
    }
  }
  return null
}

const describeFetchError = (error: unknown): string =>
  error instanceof Error ? error.message || error.name : String(error)

const extractUpstreamMessage = (text: string): string => {
  const trimmed = text.trim()
  if (!trimmed) return ""
  try {
    const parsed: unknown = JSON.parse(trimmed)
    if (parsed && typeof parsed === "object") {
      for (const key of ["error", "message"]) {
        const value = (parsed as Record<string, unknown>)[key]
        if (typeof value === "string" && value.trim()) return value.trim()
      }
    }
  } catch {
    // 非 JSON 错误体按原文截断返回
  }
  return trimmed.slice(0, 200)
}

/** 带上限读取响应体，避免单个异常响应把 Node 进程读爆内存。 */
const readTextBounded = async (response: Response): Promise<string | null> => {
  if (!response.body) return ""
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MAX_RESPONSE_BYTES) {
      await reader.cancel().catch(() => undefined)
      return null
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString("utf8")
}

const requestPiDaemon = async (
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit
): Promise<RequestOutcome> => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    let response: Response
    try {
      response = await fetchImpl(url, { ...init, signal: controller.signal })
    } catch (error) {
      const code = errorCodeOf(error)
      if (code !== null && NOT_CONNECTED_CODES.has(code)) {
        return { kind: "not_connected", detail: describeFetchError(error) }
      }
      return {
        kind: "failed",
        detail: controller.signal.aborted
          ? "等待响应超时"
          : describeFetchError(error),
      }
    }
    let text: string | null
    try {
      text = await readTextBounded(response)
    } catch (error) {
      return {
        kind: "failed",
        detail: controller.signal.aborted
          ? "等待响应超时"
          : `读取响应失败：${describeFetchError(error)}`,
      }
    }
    if (text === null) {
      return { kind: "failed", detail: "响应体超过 16 MiB 上限" }
    }
    if (!response.ok) {
      return {
        kind: "http",
        status: response.status,
        message: extractUpstreamMessage(text),
      }
    }
    return { kind: "ok", text }
  } finally {
    clearTimeout(timer)
  }
}

const toPublicError = (
  outcome: Exclude<RequestOutcome, { kind: "ok" }>,
  baseUrl: string,
  mode: "read" | "write",
  actionLabel: string
): PublicOperationError => {
  if (outcome.kind === "http") {
    const status =
      outcome.status === 404 ? 404 : outcome.status === 400 ? 400 : 500
    return new PublicOperationError(
      status,
      `pi-daemon 返回 HTTP ${outcome.status}${outcome.message ? `：${outcome.message}` : ""}`
    )
  }
  if (outcome.kind === "not_connected") {
    return new PublicOperationError(
      500,
      `无法连接 pi-daemon（${baseUrl}）：${outcome.detail}${
        mode === "write" ? `，${actionLabel}未发送` : ""
      }`
    )
  }
  if (mode === "write") {
    return new PublicOperationError(
      500,
      `${actionLabel}的结果未知（${baseUrl}）：${outcome.detail}，请重新读取进程状态确认`
    )
  }
  return new PublicOperationError(
    500,
    `读取 pi-daemon 失败（${baseUrl}）：${outcome.detail}`
  )
}

const parseJson = <T>(text: string, schema: z.ZodType<T>, what: string): T => {
  let raw: unknown
  try {
    raw = JSON.parse(text) as unknown
  } catch {
    throw new PublicOperationError(
      500,
      `解析 pi-daemon ${what}响应失败：不是合法 JSON`
    )
  }
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    throw new PublicOperationError(500, `pi-daemon ${what}响应格式不符合预期`)
  }
  return parsed.data
}

export type PiDaemonClientDeps = {
  fetchImpl?: typeof fetch
  resolveTarget?: () => PiDaemonTarget
}

/** pi-daemon HTTP 客户端：只调用固定接口路径，不拼接调用方提供的任意路径。 */
export const createPiDaemonClient = (deps: PiDaemonClientDeps = {}) => {
  const fetchImpl = deps.fetchImpl ?? fetch
  const targetOf = deps.resolveTarget ?? resolvePiDaemonTarget

  const read = async (
    target: PiDaemonTarget,
    path: string,
    init: RequestInit,
    what: string
  ): Promise<string> => {
    const outcome = await requestPiDaemon(
      fetchImpl,
      `${target.baseUrl}${path}`,
      init
    )
    if (outcome.kind !== "ok") {
      throw toPublicError(outcome, target.baseUrl, "read", what)
    }
    return outcome.text
  }

  const write = async (
    target: PiDaemonTarget,
    path: string,
    init: RequestInit,
    actionLabel: string
  ): Promise<string> => {
    const outcome = await requestPiDaemon(
      fetchImpl,
      `${target.baseUrl}${path}`,
      init
    )
    if (outcome.kind !== "ok") {
      throw toPublicError(outcome, target.baseUrl, "write", actionLabel)
    }
    return outcome.text
  }

  return {
    getTarget: targetOf,
    configuredUrl: piDaemonConfiguredUrl,

    /** 健康探测不抛错：不可达是状态的一部分，由调用方随状态展示。 */
    health: async (
      target: PiDaemonTarget
    ): Promise<{ health: PiDaemonHealth | null; error: string | null }> => {
      const outcome = await requestPiDaemon(
        fetchImpl,
        `${target.baseUrl}/health`,
        { method: "GET" }
      )
      if (outcome.kind !== "ok") {
        const mapped = toPublicError(
          outcome,
          target.baseUrl,
          "read",
          "健康检查"
        )
        return { health: null, error: mapped.message }
      }
      try {
        const raw = parseJson(outcome.text, RawHealthSchema, "健康检查")
        return { health: raw, error: null }
      } catch (error) {
        return {
          health: null,
          error: error instanceof Error ? error.message : String(error),
        }
      }
    },

    listProcesses: async (): Promise<PiDaemonProcessList> => {
      const target = targetOf()
      const text = await read(
        target,
        "/processes",
        { method: "GET" },
        "进程列表"
      )
      const raw = parseJson(text, RawProcessListSchema, "进程列表")
      return { processes: raw.processes.map(toProcessInfo) }
    },

    getProcess: async (id: string): Promise<PiDaemonProcessDetail> => {
      const target = targetOf()
      const text = await read(
        target,
        `/processes/${encodeURIComponent(id)}`,
        { method: "GET" },
        "进程详情"
      )
      const raw = parseJson(text, RawProcessDetailSchema, "进程详情")
      return {
        process: toProcessInfo(raw.process),
        latestStatuses: raw.latestStatuses ?? [],
        turnEvents: raw.turnEvents ?? [],
      }
    },

    rpc: async (
      id: string,
      method: PiDaemonRpcMethod,
      args: unknown[] = []
    ): Promise<PiDaemonRpcResult> => {
      const target = targetOf()
      const params: RequestInit = {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method, args }),
      }
      const text = READ_RPC_METHODS.has(method)
        ? await read(
            target,
            `/processes/${encodeURIComponent(id)}/rpc`,
            params,
            `RPC ${method}`
          )
        : await write(
            target,
            `/processes/${encodeURIComponent(id)}/rpc`,
            params,
            `RPC ${method}`
          )
      const raw = parseJson(text, RawRpcSchema, `RPC ${method}`)
      return { method, data: raw.data ?? null }
    },

    abortProcess: async (id: string): Promise<string> => {
      const target = targetOf()
      await write(
        target,
        `/processes/${encodeURIComponent(id)}/rpc`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ method: "abort" }),
        },
        "中止请求"
      )
      return `已向进程 ${id} 发送中止请求（abort）`
    },

    stopProcess: async (id: string): Promise<string> => {
      const target = targetOf()
      const text = await write(
        target,
        `/processes/${encodeURIComponent(id)}`,
        { method: "DELETE" },
        "停止进程"
      )
      const raw = parseJson(text, RawStopSchema, "停止进程")
      return raw.stopped
        ? `已停止进程 ${id}`
        : `进程 ${id} 已不在 pi-daemon 托管列表中`
    },
  }
}

export type PiDaemonClient = ReturnType<typeof createPiDaemonClient>
