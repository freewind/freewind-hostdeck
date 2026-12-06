/**
 * AI 助手模块前后端协议 DTO、SSE 事件与同构纯规则（SSOT）。
 *
 * 与 src/shared/api-contract/schemas/ai-assistant.ts、src/server/ai-assistant/*、
 * src/web/features/ai-assistant/* 保持字段与语义完全一致。
 */

import {
  AI_ASSISTANT_FORBIDDEN_API_PREFIXES,
  AI_ASSISTANT_LIMITS,
  type AI_ASSISTANT_THINKING_LEVELS,
  AI_ASSISTANT_TOOL_NAME,
  type UnixMillis,
} from "./storage"

export type AiAssistantThinkingLevel =
  (typeof AI_ASSISTANT_THINKING_LEVELS)[number]

/** 设置卡片里表示「跟随 Pi 默认（清除 thinkingLevel 字段）」的哨兵值。 */
export const ASSISTANT_THINKING_DEFAULT = "__default__" as const

export type AssistantThinkingOption =
  | typeof ASSISTANT_THINKING_DEFAULT
  | AiAssistantThinkingLevel

export type AiAssistantSessionStatus = "idle" | "running" | "done" | "unknown"

export type AiAssistantExecutionStatus = "running" | "done" | "unknown"

export type AiAssistantClearableField =
  | "providerId"
  | "modelId"
  | "thinkingLevel"
  | "systemPrompt"
  | "enabledTools"

export type AiAssistantSettings = {
  readonly providerId?: string
  readonly modelId?: string
  readonly thinkingLevel?: AiAssistantThinkingLevel
  readonly systemPrompt?: string
  readonly enabledTools?: readonly string[]
}

export type AiAssistantSettingsResponse = {
  readonly settings: AiAssistantSettings
  readonly signature: string
  readonly updatedAt: UnixMillis
  readonly defaults: {
    readonly systemPrompt: string
    readonly enabledTools: readonly string[]
  }
}

export type AiAssistantSettingsMutation = {
  readonly signature: string
  readonly settings: AiAssistantSettings
  readonly clearFields: readonly AiAssistantClearableField[]
}

export type AiAssistantSessionSummary = {
  readonly id: string
  readonly createdAt: UnixMillis
  readonly updatedAt: UnixMillis
  readonly status: AiAssistantSessionStatus
  readonly messageCount: number
}

export type AiAssistantExecution = {
  readonly id: string
  readonly sessionId: string
  readonly status: AiAssistantExecutionStatus
  readonly cancelled: boolean
  readonly prompt: string
  readonly answer: string | null
  readonly message: string | null
  readonly startedAt: UnixMillis
  readonly finishedAt: UnixMillis | null
  readonly eventCount: number
}

export type AiAssistantHistoryMessage = {
  readonly role: "user" | "assistant"
  readonly text: string
}

export type AiAssistantExecutionResponse = {
  readonly execution: AiAssistantExecution
  readonly messages: readonly AiAssistantHistoryMessage[]
}

export type AiAssistantStreamEvent =
  | {
      readonly type: "delta"
      readonly kind: "text" | "thinking"
      readonly delta: string
    }
  | {
      readonly type: "tool"
      readonly toolCallId: string
      readonly name: string
      readonly status: "running" | "done" | "error"
      readonly input: unknown
      readonly output: unknown
    }
  | { readonly type: "error"; readonly message: string }
  | {
      readonly type: "done"
      readonly status: "done" | "unknown"
      readonly sessionId: string | null
      readonly message: string | null
    }

export type AiAssistantErrorCode =
  | "INVALID_INPUT"
  | "SETTINGS_CONFLICT"
  | "SETTINGS_NOT_FOUND"
  | "MODEL_NOT_CONFIGURED"
  | "MODEL_NOT_FOUND"
  | "CREDENTIAL_COMMAND_FORBIDDEN"
  | "SESSION_NOT_FOUND"
  | "SESSION_EXPIRED"
  | "SESSION_BUSY"
  | "EXECUTION_NOT_FOUND"
  | "EXECUTION_FINISHED"
  | "REQUEST_DUPLICATE"

/** 助手是否已同时配置 providerId 与 modelId（AiAssistantDialog.tsx）。 */
export const isAssistantConfigured = (settings: AiAssistantSettings): boolean =>
  Boolean(settings.providerId && settings.modelId)

/** 按键序稳定序列化设置对象，确保同一配置生成同一 SHA-256 signature。 */
export const canonicalizeAssistantSettings = (
  settings: AiAssistantSettings
): string => {
  const ordered: Record<string, unknown> = {}
  for (const key of Object.keys(settings).sort()) {
    const value = settings[key as keyof AiAssistantSettings]
    if (value !== undefined) ordered[key] = value
  }
  return JSON.stringify(ordered)
}

/** 会话发消息端点路径：新建时路径站位为 new（ai-assistant-stream.ts）。 */
export const formatAssistantMessagePath = (sessionId: string | null): string =>
  `/api/ai-assistant/sessions/${encodeURIComponent(
    sessionId && sessionId.length > 0 ? sessionId : "new"
  )}/message`

const ALLOWED_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const
type ApiMethod = (typeof ALLOWED_METHODS)[number]
const WRITE_METHODS: readonly ApiMethod[] = ["POST", "PUT", "PATCH", "DELETE"]
const ALLOWED_HOST = "127.0.0.1"

export type ResolvedApiRequest = {
  readonly method: ApiMethod
  readonly url: string
  readonly path: string
  readonly write: boolean
}

export type ApiRequestDecision =
  | { readonly ok: true; readonly request: ResolvedApiRequest }
  | { readonly ok: false; readonly reason: string }

/**
 * 校验并规范化 call_computer_manager_api 的目标请求（tool.ts）。
 * 防止路径穿越、非 127.0.0.1 主机、递归调用 /api/ai-assistant/ 或改密 /api/auth/。
 */
export const resolveApiRequest = (
  input: {
    readonly method: unknown
    readonly path: unknown
    readonly body?: unknown
  },
  port: number
): ApiRequestDecision => {
  if (typeof input.method !== "string") {
    return { ok: false, reason: `不支持的 method：${String(input.method)}` }
  }
  const method = input.method.toUpperCase()
  if (!ALLOWED_METHODS.includes(method as ApiMethod)) {
    return {
      ok: false,
      reason: `不支持的 method：${input.method}（只允许 ${ALLOWED_METHODS.join("/")}）`,
    }
  }
  if (typeof input.path !== "string" || !input.path) {
    return { ok: false, reason: "path 必须是非空字符串" }
  }
  let url: URL
  try {
    url = new URL(input.path, `http://${ALLOWED_HOST}:${port}`)
  } catch {
    return { ok: false, reason: "path 不是合法的接口路径" }
  }
  if (url.host !== `${ALLOWED_HOST}:${port}`) {
    return {
      ok: false,
      reason: `只允许访问本应用（${ALLOWED_HOST}:${port}），拒绝 ${url.host}`,
    }
  }
  if (!url.pathname.startsWith("/api/")) {
    return { ok: false, reason: "path 必须以 /api/ 开头" }
  }
  for (const prefix of AI_ASSISTANT_FORBIDDEN_API_PREFIXES) {
    if (url.pathname.startsWith(prefix)) {
      return { ok: false, reason: `禁止调用 ${prefix} 下的端点` }
    }
  }
  if (input.body !== undefined && input.body !== null) {
    const raw = JSON.stringify(input.body) ?? ""
    if (
      Buffer.byteLength(raw, "utf8") >
      AI_ASSISTANT_LIMITS.toolRequestBodyMaxBytes
    ) {
      return { ok: false, reason: "请求体超过 256KB 限制" }
    }
  }
  return {
    ok: true,
    request: {
      method: method as ApiMethod,
      url: url.toString(),
      path: `${url.pathname}${url.search}`,
      write: WRITE_METHODS.includes(method as ApiMethod),
    },
  }
}

/** 助手流内工具卡片的 part.type 映射规则（use-stream-chat.ts）。 */
const BUILTIN_PART_TYPES: Readonly<Record<string, string>> = {
  read: "tool-Read",
  bash: "tool-Bash",
  write: "tool-Write",
  edit: "tool-Edit",
  grep: "tool-Grep",
  ls: "tool-Ls",
}

export const mapToolPartType = (toolName: string): string =>
  toolName === AI_ASSISTANT_TOOL_NAME
    ? `tool-mcp__user-tools__${toolName}`
    : (BUILTIN_PART_TYPES[toolName] ?? `tool-${toolName}`)

/** 工具卡片状态徽标文案（AiAssistantToolCard.tsx）。 */
export const formatToolBadgeLabel = (
  status: "pending" | "success" | "error",
  httpStatus?: unknown
): string =>
  status === "error"
    ? "失败"
    : status === "success"
      ? typeof httpStatus === "number"
        ? `HTTP ${httpStatus}`
        : "完成"
      : "执行中"

/** 从 pi `{ content: [{ type, text }] }` 工具输出解包出 JSON 或纯文本（AiAssistantToolCard.tsx）。 */
export const unwrapToolOutput = (output: unknown): unknown => {
  if (typeof output !== "object" || output === null) return output
  const content = (output as { readonly content?: unknown }).content
  if (!Array.isArray(content)) return output
  const hit = content.find(
    (item): item is { readonly type: string; readonly text: string } =>
      typeof item === "object" &&
      item !== null &&
      typeof (item as { readonly text?: unknown }).text === "string"
  )
  if (hit === undefined) return output
  try {
    return JSON.parse(hit.text)
  } catch {
    return hit.text
  }
}

export const summarizeToolBody = (
  value: unknown,
  limit = AI_ASSISTANT_LIMITS.toolSummaryMaxChars
): string => {
  if (value === undefined || value === null) return ""
  const text =
    typeof value === "string" ? value : JSON.stringify(value, null, 2)
  return text.length > limit ? `${text.slice(0, limit)}\n…` : text
}

export const AI_CONTEXT_NOTICE =
  "优先调用本应用 API 核实最新状态；本上下文为页面快照，不代表实时状态。" as const

const REDACTED = "（已省略疑似凭据内容）"
const TRUNCATION_MARKER = "…（上下文已截断，省略了部分内容）"
const SECRET_PATTERN =
  /(api[_-]?key|access[_-]?key|secret|token|password|passwd|authorization|bearer|credential|private[_-]?key)/i
const MAX_TIME_MS = 8.64e15

export type AiAssistantContextInput = {
  readonly feature: string
  readonly subject?: string | null
  readonly collectedAt?: number | null
  readonly cachedAt?: number | null
  readonly status: "loading" | "error" | "ready"
  readonly errorMessage?: string | null
  readonly summary?: readonly string[]
  readonly lists?: readonly {
    readonly label: string
    readonly items: readonly string[]
    readonly total?: number
  }[]
}

const sanitizeLine = (line: string): string =>
  SECRET_PATTERN.test(line) ? REDACTED : line

const formatContextUtcTime = (
  value: number | null | undefined
): string | null => {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value <= 0 ||
    value > MAX_TIME_MS
  ) {
    return null
  }
  return `${new Date(value)
    .toISOString()
    .replace("T", " ")
    .replace(/\.\d+Z$/, "")} UTC`
}

/**
 * 确定性页面快照上下文构造（context.ts）：
 * 1. 敏感词整行脱敏；
 * 2. 固定 UTC 时间格式；
 * 3. 每个列表最多 10 条，整体严格不超过 4000 字符。
 */
export const buildAiAssistantContext = (
  input: AiAssistantContextInput
): string => {
  const feature = sanitizeLine(input.feature.trim() || "未命名功能")
  const subject = input.subject?.trim()
    ? sanitizeLine(input.subject.trim())
    : null
  const heading = subject
    ? `【AI 助手上下文 · ${feature}】${subject}`
    : `【AI 助手上下文 · ${feature}】`

  const statusLine = (() => {
    if (input.status === "loading") {
      return "数据状态：尚未获取（页面仍在加载，未拿到可摘录的数据）"
    }
    if (input.status === "error") {
      const reason = input.errorMessage?.trim()
      return `数据状态：读取失败（${
        reason ? sanitizeLine(reason) : "页面未提供失败原因"
      }）`
    }
    const times: string[] = []
    const collected = formatContextUtcTime(input.collectedAt)
    const cached = formatContextUtcTime(input.cachedAt)
    if (collected) times.push(`采集时间 ${collected}`)
    if (cached) times.push(`缓存时间 ${cached}`)
    return times.length > 0
      ? `数据状态：正常（${times.join("，")}）`
      : "数据状态：正常（未提供时间）"
  })()

  const header = [heading, sanitizeLine(statusLine)]
  const body: string[] = []
  const summary = (input.summary ?? [])
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
  if (summary.length > 0) {
    body.push(
      "已显示的指标：",
      ...summary.map((line) => `- ${sanitizeLine(line)}`)
    )
  }
  for (const list of input.lists ?? []) {
    const items = list.items.slice(
      0,
      AI_ASSISTANT_LIMITS.contextMaxItemsPerList
    )
    const total = list.total ?? list.items.length
    const listHeader =
      total > items.length
        ? `${sanitizeLine(list.label)}（共 ${total} 条，仅列前 ${items.length} 条）：`
        : `${sanitizeLine(list.label)}（${items.length} 条）：`
    const lines =
      items.length === 0
        ? [`${sanitizeLine(list.label)}：页面尚未展示条目。`]
        : [listHeader, ...items.map((item) => `- ${sanitizeLine(item)}`)]
    if (body.length > 0) body.push("")
    body.push(...lines)
  }
  if (body.length === 0 && input.status === "ready") {
    body.push("页面尚未展示可摘录的数据，请先在页面上完成一次读取。")
  }

  const bodyText = body.join("\n")
  const full =
    bodyText.length > 0
      ? [header.join("\n"), bodyText, AI_CONTEXT_NOTICE].join("\n\n")
      : [header.join("\n"), AI_CONTEXT_NOTICE].join("\n\n")
  if (full.length <= AI_ASSISTANT_LIMITS.contextMaxChars) return full

  const suffix = `\n\n${TRUNCATION_MARKER}\n\n${AI_CONTEXT_NOTICE}`
  const keep = Math.max(0, AI_ASSISTANT_LIMITS.contextMaxChars - suffix.length)
  const cut = full.slice(0, keep).trimEnd()
  const safe = /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut
  return `${safe}${suffix}`
}
