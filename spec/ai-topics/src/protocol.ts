/**
 * AI 话题模块前后端协议 DTO、SSE 事件与同构纯规则（SSOT）。
 *
 * 与 src/shared/api-contract/schemas/ai-topic.ts、src/server/ai-assistant/topic-*.ts、
 * src/web/features/ai-topics/* 保持字段与语义完全一致。
 */

import { AI_TOPIC_LIMITS, type UnixMillis } from "./storage"

export const AI_TOPIC_THINKING_LEVELS = [
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const

export type AiTopicThinkingLevel = (typeof AI_TOPIC_THINKING_LEVELS)[number]

/** 设置表单里用于表示「跟随 Pi 默认（清除 thinkingLevel 字段）」的哨兵值。 */
export const TOPIC_THINKING_DEFAULT = "__default__" as const

export type TopicThinkingOption =
  | typeof TOPIC_THINKING_DEFAULT
  | AiTopicThinkingLevel

export type AiTopicStatus = "idle" | "running" | "done" | "unknown"

export type AiTopicThreadAuthor = "user" | "agent"

export type AiTopicThread = {
  readonly id: string
  readonly topicId: string
  readonly title: string
  readonly archivedAt: UnixMillis | null
  readonly createdBy: AiTopicThreadAuthor
  readonly position: number
  readonly createdAt: UnixMillis
  readonly updatedAt: UnixMillis
  readonly messageCount: number
  readonly unreadCount: number
}

export type AiTopic = {
  readonly id: string
  readonly title: string
  readonly status: AiTopicStatus
  readonly createdAt: UnixMillis
  readonly updatedAt: UnixMillis
  /** 仅统计未归档线程数（archived_at IS NULL）。 */
  readonly threadCount: number
  readonly unreadCount: number
}

export type AiTopicMessage = {
  readonly id: string
  readonly threadId: string
  readonly role: "user" | "agent"
  readonly body: string
  readonly seq: number
  readonly createdAt: UnixMillis
}

export type AiTopicDetail = {
  readonly topic: AiTopic
  readonly threads: readonly AiTopicThread[]
}

export type AiTopicThreadMessages = {
  readonly thread: AiTopicThread
  readonly messages: readonly AiTopicMessage[]
}

export type AiTopicSettings = {
  readonly providerId?: string
  readonly modelId?: string
  readonly thinkingLevel?: AiTopicThinkingLevel
  readonly systemPrompt?: string
}

export type AiTopicClearableField =
  | "providerId"
  | "modelId"
  | "thinkingLevel"
  | "systemPrompt"

export type AiTopicSettingsResponse = {
  readonly settings: AiTopicSettings
  readonly signature: string
  readonly updatedAt: UnixMillis
  readonly defaults: { readonly systemPrompt: string }
}

export type AiTopicSettingsMutation = {
  readonly signature: string
  readonly settings: AiTopicSettings
  readonly clearFields: readonly AiTopicClearableField[]
}

export type AiTopicMessageRequest = {
  readonly threadId: string
  readonly prompt: string
}

export type AiTopicStreamEvent =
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

export type AiTopicErrorCode =
  | "INVALID_INPUT"
  | "MODEL_NOT_CONFIGURED"
  | "TOPIC_NOT_FOUND"
  | "THREAD_NOT_FOUND"
  | "THREAD_ARCHIVED"
  | "TOPIC_RUNNING"
  | "LAST_ACTIVE_THREAD"
  | "THREAD_LIMIT_REACHED"
  | "SETTINGS_CONFLICT"
  | "ENTRIES_TOO_LARGE"
  | "NO_RUNNING_EXECUTION"

export type AiTopicsLocation = {
  readonly topicId: string | null
  readonly threadId: string | null
}

/**
 * URL 查询参数规整：空串按未选中处理，避免手工构造 `?topic=&thread=` 进入查询。
 */
export const normalizeTopicLocation = (search: {
  readonly topic?: string | null
  readonly thread?: string | null
}): AiTopicsLocation => ({
  topicId: search.topic && search.topic.length > 0 ? search.topic : null,
  threadId: search.thread && search.thread.length > 0 ? search.thread : null,
})

/**
 * 活动线程解析规则：
 * 1. 若显式选中的 threadId 存在于当前话题线程列表，则命中它（含已归档线程，用于只读回看）；
 * 2. 否则落到第一个未归档线程（archivedAt === null）；
 * 3. 若不存在可用线程，返回 null。
 */
export const resolveActiveThread = <
  T extends { readonly id: string; readonly archivedAt: number | null },
>(
  threads: readonly T[],
  requestedThreadId: string | null
): T | null => {
  if (requestedThreadId !== null) {
    const matched = threads.find((thread) => thread.id === requestedThreadId)
    if (matched) return matched
  }
  return threads.find((thread) => thread.archivedAt === null) ?? null
}

/** 服务端注入给模型的提问信封，告知模型本次提问来自哪个线程。 */
export const buildTopicPromptEnvelope = (
  thread: { readonly id: string; readonly title: string },
  prompt: string
): string => `【线程 ${thread.title}｜${thread.id}】\n${prompt}`

/** 自定义话题提示词时强制追加的线程工具硬规则，防止覆盖后丢失 reply_thread 约束。 */
export const AI_TOPIC_TOOL_RULES = `线程工具规则（必须遵守）：
1. 回答用户问题时必须调用 reply_thread 把内容写进线程，不要只在正文里直接作答；threadId 省略表示本次提问所在线程。
2. 一个问题里包含多个互不相关的问题时，用 create_thread 分别建线程，再用 reply_thread 把答案写进对应线程。
3. 需要确认线程 id 时先调用 list_threads；线程标题失效用 rename_thread；已解决不再跟进用 archive_thread。
4. 所有线程共享同一对话上下文：你在任何线程里讨论过的内容都仍然有效。
5. 你不能删除线程或话题；用户要求删除时，让他在界面上确认。`

/** 系统提示词拼接规则：未自定义或全空白时用默认规则，自定义时追加线程工具规则。 */
export const buildTopicSystemPrompt = (
  customPrompt: string | undefined,
  defaultPrompt: string
): string => {
  const custom = customPrompt?.trim()
  if (!custom) return defaultPrompt
  return `${custom}\n\n${AI_TOPIC_TOOL_RULES}`
}

/** 线程工具执行时的顶部活动提示映射（与 use-topic-chat.ts 一致）。 */
export const AI_TOPIC_TOOL_ACTIVITY_LABELS: Readonly<Record<string, string>> = {
  create_thread: "正在新建线程",
  reply_thread: "正在写入线程",
  rename_thread: "正在重命名线程",
  archive_thread: "正在归档线程",
  list_threads: "正在查看线程",
}

export const toolActivityLabel = (toolName: string): string =>
  AI_TOPIC_TOOL_ACTIVITY_LABELS[toolName] ?? "正在执行"

/** 按键序稳定序列化设置对象，确保同一份配置始终得到同一份 SHA-256 签名。 */
export const canonicalizeTopicSettings = (
  settings: AiTopicSettings
): string => {
  const ordered: Record<string, unknown> = {}
  for (const key of Object.keys(settings).sort()) {
    const value = settings[key as keyof AiTopicSettings]
    if (value !== undefined) ordered[key] = value
  }
  return JSON.stringify(ordered)
}

/** 校验线程是否允许删除：已归档线程可直接删；未归档线程必须至少保留 1 个。 */
export const canDeleteThread = (
  threads: readonly {
    readonly id: string
    readonly archivedAt: number | null
  }[],
  threadId: string
): { readonly ok: true } | { readonly ok: false; readonly reason: string } => {
  const target = threads.find((thread) => thread.id === threadId)
  if (!target) return { ok: false, reason: "线程不存在" }
  if (target.archivedAt !== null) return { ok: true }
  const activeCount = threads.filter(
    (thread) => thread.archivedAt === null
  ).length
  if (activeCount <= 1) {
    return {
      ok: false,
      reason: "这是话题里最后一个可用线程，不能删除；可以新建线程后再删",
    }
  }
  return { ok: true }
}

/** 校验话题/线程标题（去空白后 1..200 字符）。 */
export const validateTopicTitle = (
  raw: string
):
  | { readonly ok: true; readonly title: string }
  | { readonly ok: false; readonly reason: string } => {
  const trimmed = raw.trim()
  if (!trimmed) return { ok: false, reason: "标题不能为空" }
  if (trimmed.length > AI_TOPIC_LIMITS.titleMax) {
    return {
      ok: false,
      reason: `标题不能超过 ${AI_TOPIC_LIMITS.titleMax} 字符`,
    }
  }
  return { ok: true, title: trimmed }
}

/** 计算单个线程的未读数：仅统计 role='agent' 且 seq > lastReadSeq 的消息。 */
export const computeThreadUnreadCount = (
  messages: readonly {
    readonly threadId: string
    readonly role: "user" | "agent"
    readonly seq: number
  }[],
  threadId: string,
  lastReadSeq: number
): number =>
  messages.filter(
    (message) =>
      message.threadId === threadId &&
      message.role === "agent" &&
      message.seq > lastReadSeq
  ).length
