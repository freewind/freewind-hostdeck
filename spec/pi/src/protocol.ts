/**
 * Pi 模块前后端契约 DTO、错误码与同构纯校验/规整函数（SSOT）。
 *
 * 事实依据：
 * - `src/shared/api-contract/schemas/pi.ts`
 * - `src/shared/api-contract/schemas/pi-lab.ts`
 * - `src/server/pi/config.ts`
 * - `src/server/pi/benchmark.ts`
 * - `src/server/pi/lab.ts`
 * - `src/web/features/pi/use-pi-tab.ts`
 * - `src/web/features/pi/benchmark-status.ts`
 * - `src/web/features/pi/provider-drafts.ts`
 */

import { PI_LIMITS } from "./storage"

export type PiTab =
  | "models"
  | "history"
  | "settings"
  | "probe"
  | "chat"
  | "assistant"

export const PI_TABS: readonly PiTab[] = [
  "models",
  "history",
  "settings",
  "probe",
  "chat",
  "assistant",
]

export type PiThinkingLevel =
  | "off"
  | "minimal"
  | "low"
  | "medium"
  | "high"
  | "xhigh"
  | "max"

export const PI_THINKING_ORDER: readonly PiThinkingLevel[] = [
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
]

export type PiRunStatus = "running" | "done" | "partial" | "failed" | "unknown"

export type PiBenchmarkErrorKind =
  | "timeout"
  | "cancelled"
  | "provider_error"
  | "output_limit"

export type PiLabMode = "chat" | "probe"
export type PiLabSampleStatus = "accepted" | "rejected" | "unknown"

export type PiModelSummary = {
  readonly id: string
  readonly name?: string
  readonly reasoning?: boolean
  readonly input?: readonly ("text" | "image")[]
  readonly contextWindow?: number
  readonly maxTokens?: number
  readonly thinkingLevelMap?: Readonly<Record<string, string | null>>
}

export type PiProviderEntry = {
  readonly id: string
  readonly name?: string
  readonly baseUrl: string
  readonly api: string
  readonly hasApiKey: boolean
  readonly apiKeyPreview?: string
  readonly models: readonly PiModelSummary[]
}

export type PiBenchmarkMetrics = {
  readonly firstEventMs: number | null
  readonly firstTextMs: number | null
  readonly durationMs: number | null
  readonly inputTokens: number | null
  readonly outputTokens: number | null
  readonly textOutputTokens: number | null
  readonly cacheReadTokens: number | null
  readonly cacheWriteTokens: number | null
  readonly totalTokens: number | null
  readonly outputTokensPerSecond: number | null
  readonly thinkingTokens: number | null
}

export type PiBenchmarkRecord = {
  readonly id: string
  readonly requestId: string
  readonly providerId: string
  readonly modelId: string
  readonly thinkingLevel: string
  readonly configuredMaxTokens: number
  readonly status: PiRunStatus
  readonly message: string
  readonly metrics: PiBenchmarkMetrics
  readonly stopReason: string | null
  readonly errorMessage: string | null
  readonly error: PiBenchmarkErrorKind | null
  readonly startedAt: number
  readonly finishedAt: number | null
  readonly source: "pi-sdk"
}

export type PiLabSample = {
  readonly requestedThinking: PiThinkingLevel
  readonly requestedMaxTokens: number
  readonly sentParameters: string | null
  readonly status: PiLabSampleStatus
  readonly stopReason: string | null
  readonly outputTokens: number | null
}

export type PiLabRunSummary = {
  readonly id: string
  readonly sessionId: string | null
  readonly providerId: string
  readonly modelId: string
  readonly mode: PiLabMode
  readonly status: PiRunStatus
  readonly message: string
  readonly samples: readonly PiLabSample[]
  readonly updatedAt: number
}

export type PiTargetKey = `${string}/${string}`

export const piTargetKey = (providerId: string, modelId: string): PiTargetKey =>
  `${providerId}/${modelId}`

/** URL 分区解析：合法 `piTab` 优先；否则带 `piRun` 落到 `chat`，其余默认 `models`。 */
export const resolvePiTabFromSearch = (
  search: Readonly<Record<string, string | undefined>>
): PiTab => {
  const { piTab, piRun } = search
  if (piTab && (PI_TABS as readonly string[]).includes(piTab)) {
    return piTab as PiTab
  }
  return piRun ? "chat" : "models"
}

/** Provider ID 合法性校验（与 `src/server/pi/config.ts#validateProviderId` 一致）。 */
export const isValidPiProviderId = (providerId: string): boolean =>
  providerId.length >= 1 &&
  providerId.length <= PI_LIMITS.providerIdMaxLength &&
  providerId.trim() === providerId &&
  providerId !== "__proto__" &&
  /^[\p{L}\p{N}_.:@/-]+$/u.test(providerId)

/** API Key 列表掩码：长度 > 8 仅露末 4 位，其余统一 `••••`，空串返回 `undefined`。 */
export const apiKeyPreviewOf = (apiKey: unknown): string | undefined => {
  if (typeof apiKey !== "string" || apiKey === "") return undefined
  return apiKey.length > 8 ? `••••${apiKey.slice(-4)}` : "••••"
}

/** 递归检测 models.json 中是否包含以 `!` 开头的凭据命令（运行时 403 拒绝）。 */
export const containsCredentialCommand = (value: unknown): boolean => {
  if (typeof value === "string") return value.trimStart().startsWith("!")
  if (Array.isArray(value)) return value.some(containsCredentialCommand)
  if (value !== null && typeof value === "object") {
    return Object.values(value).some(containsCredentialCommand)
  }
  return false
}

/** 测速记录是否已超服务端 65s 运行上限（60s + 5s 宽限）。 */
export const isBenchmarkRunningExpired = (
  record: Pick<PiBenchmarkRecord, "status" | "startedAt">,
  now: number
): boolean =>
  record.status === "running" &&
  now - record.startedAt > PI_LIMITS.benchmarkRunningLimitMs

/** Lab 运行记录是否已超 70s 无进度陈旧判据。 */
export const isLabRunStale = (
  run: Pick<PiLabRunSummary, "status" | "updatedAt">,
  now: number
): boolean =>
  run.status === "running" && now - run.updatedAt > PI_LIMITS.labStaleLimitMs

/**
 * 有效 Thinking 档位推导：模型 `thinkingLevelMap[level] === null` 表示不支持，
 * 自动回退到 `PI_THINKING_ORDER` 中首个支持的档位。
 */
export const resolveEffectiveThinking = (
  requested: PiThinkingLevel,
  thinkingLevelMap?: Readonly<Record<string, string | null>>
): PiThinkingLevel => {
  const supports = (level: PiThinkingLevel): boolean =>
    thinkingLevelMap?.[level] !== null
  if (supports(requested)) return requested
  return PI_THINKING_ORDER.find(supports) ?? requested
}

/**
 * 能力探测请求矩阵：tokenCandidates 与 thinkingCandidates 去重后各取前 2 项的笛卡尔积，
 * 最多 4 次请求（与 `src/server/pi/lab.ts` 一致）。
 */
export const buildProbeRequestMatrix = (
  tokenCandidates: readonly number[],
  thinkingCandidates: readonly PiThinkingLevel[]
): readonly {
  readonly maxTokens: number
  readonly thinking: PiThinkingLevel
}[] => {
  const uniqueTokens = [...new Set(tokenCandidates)].slice(0, 2)
  const uniqueThinking = [...new Set(thinkingCandidates)].slice(0, 2)
  const result: {
    readonly maxTokens: number
    readonly thinking: PiThinkingLevel
  }[] = []
  for (const maxTokens of uniqueTokens) {
    for (const thinking of uniqueThinking) {
      result.push({ maxTokens, thinking })
    }
  }
  return result
}

/** Provider 列表关键词过滤：仅匹配 providerId、name、baseUrl、模型 id 与 name。 */
export const filterProvidersByKeyword = (
  providers: readonly PiProviderEntry[],
  keyword: string
): readonly PiProviderEntry[] => {
  const needle = keyword.trim().toLowerCase()
  if (needle === "") return providers
  return providers.filter((entry) => {
    const haystack = [
      entry.id,
      entry.name ?? "",
      entry.baseUrl,
      ...entry.models.flatMap((model) => [model.id, model.name ?? ""]),
    ]
      .join("\n")
      .toLowerCase()
    return haystack.includes(needle)
  })
}

/** 校验模型 JSON 文本：必须是对象且包含非空字符串 `id`。 */
export const parseModelJsonDraft = (
  text: string
):
  | { readonly ok: true; readonly id: string }
  | { readonly ok: false; readonly error: string } => {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, error: "模型 JSON 不是合法 JSON" }
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false, error: "模型 JSON 必须是对象" }
  }
  const id = (parsed as { id?: unknown }).id
  if (typeof id !== "string" || id.trim() === "") {
    return { ok: false, error: "模型 JSON 需要非空的 id" }
  }
  return { ok: true, id: id.trim() }
}
