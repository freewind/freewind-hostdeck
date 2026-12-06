/**
 * AI 话题页状态机类型定义（SSOT）。
 *
 * 严格使用纯 `type`，禁止 `interface` 与运行时框架依赖。
 */

import type { AiTopicStatus, TopicThinkingOption } from "./protocol"

export type ViewportMode = "mobile" | "desktop"

export type AsyncLoadStatus = "loading" | "ready" | "error"

export type TopicSummary = {
  readonly id: string
  readonly title: string
  readonly status: AiTopicStatus
  readonly threadCount: number
  readonly unreadCount: number
}

export type ThreadSummary = {
  readonly id: string
  readonly title: string
  readonly archivedAt: number | null
  readonly messageCount: number
  readonly unreadCount: number
}

export type AiTopicsOverlay =
  | { readonly kind: "none" }
  | {
      readonly kind: "topicSettings"
      readonly draftProviderId: string
      readonly draftModelId: string
      readonly draftThinkingLevel: TopicThinkingOption
      readonly draftSystemPrompt: string | null
      readonly selectionValid: boolean
      readonly submitting: boolean
      readonly error: string | null
    }
  | { readonly kind: "mobileTopicSheet" }
  | { readonly kind: "mobileThreadSheet" }
  | {
      readonly kind: "createTopic"
      readonly title: string
      readonly submitting: boolean
    }
  | {
      readonly kind: "createThread"
      readonly title: string
      readonly submitting: boolean
    }
  | {
      readonly kind: "renameThread"
      readonly threadId: string
      readonly title: string
      readonly submitting: boolean
    }
  | {
      readonly kind: "confirmDeleteThread"
      readonly threadId: string
      readonly threadTitle: string
      readonly messageCount: number
      readonly submitting: boolean
      readonly error: string | null
    }

export type AiTopicsState = {
  readonly viewport: ViewportMode
  readonly settingsStatus: AsyncLoadStatus
  readonly configured: boolean
  readonly topicsStatus: AsyncLoadStatus
  readonly topics: readonly TopicSummary[]
  /** URL ?topic= 规整后的值（空串一律为 null）。 */
  readonly selectedTopicId: string | null
  /** URL ?thread= 规整后的值（切话题时清为 null）。 */
  readonly selectedThreadId: string | null
  readonly threads: readonly ThreadSummary[]
  readonly messagesLoading: boolean
  /** 本浏览器标签发起的 SSE 流是否仍在进行。 */
  readonly chatRunning: boolean
  readonly chatActivity: string | null
  readonly chatError: string | null
  readonly chatErrorStatus: number | null
  readonly overlay: AiTopicsOverlay
}

export type AiTopicsEvent =
  | { readonly type: "SET_VIEWPORT"; readonly viewport: ViewportMode }
  | {
      readonly type: "SYNC_SETTINGS"
      readonly status: AsyncLoadStatus
      readonly configured: boolean
    }
  | {
      readonly type: "SYNC_TOPICS"
      readonly status: AsyncLoadStatus
      readonly topics: readonly TopicSummary[]
    }
  | {
      readonly type: "SYNC_TOPIC_DETAIL"
      readonly topicId: string
      readonly status: AiTopicStatus
      readonly threads: readonly ThreadSummary[]
    }
  | { readonly type: "SET_MESSAGES_LOADING"; readonly loading: boolean }
  | {
      readonly type: "APPLY_LOCATION"
      readonly topic: string | null
      readonly thread: string | null
    }
  | { readonly type: "SELECT_TOPIC"; readonly topicId: string }
  | { readonly type: "SELECT_THREAD"; readonly threadId: string }
  | { readonly type: "MARK_THREAD_READ_OK"; readonly threadId: string }
  | {
      readonly type: "OPEN_SETTINGS"
      readonly providerId?: string
      readonly modelId?: string
      readonly thinkingLevel?: TopicThinkingOption
      readonly systemPrompt?: string | null
      readonly selectionValid?: boolean
    }
  | {
      readonly type: "UPDATE_SETTINGS_DRAFT"
      readonly providerId?: string
      readonly modelId?: string
      readonly thinkingLevel?: TopicThinkingOption
      readonly systemPrompt?: string | null
      readonly selectionValid?: boolean
    }
  | { readonly type: "SUBMIT_SETTINGS" }
  | { readonly type: "SETTINGS_SAVE_OK"; readonly configured: boolean }
  | { readonly type: "SETTINGS_SAVE_ERR"; readonly message: string }
  | { readonly type: "OPEN_MOBILE_TOPIC_SHEET" }
  | { readonly type: "OPEN_MOBILE_THREAD_SHEET" }
  | { readonly type: "OPEN_CREATE_TOPIC" }
  | { readonly type: "SET_CREATE_TOPIC_TITLE"; readonly title: string }
  | { readonly type: "SUBMIT_CREATE_TOPIC" }
  | {
      readonly type: "CREATE_TOPIC_OK"
      readonly topic: TopicSummary
      readonly threads: readonly ThreadSummary[]
    }
  | { readonly type: "CREATE_TOPIC_ERR" }
  | { readonly type: "OPEN_CREATE_THREAD" }
  | { readonly type: "SET_CREATE_THREAD_TITLE"; readonly title: string }
  | { readonly type: "SUBMIT_CREATE_THREAD" }
  | { readonly type: "CREATE_THREAD_OK"; readonly thread: ThreadSummary }
  | { readonly type: "CREATE_THREAD_ERR" }
  | { readonly type: "OPEN_RENAME_THREAD"; readonly threadId: string }
  | { readonly type: "SET_RENAME_THREAD_TITLE"; readonly title: string }
  | { readonly type: "SUBMIT_RENAME_THREAD" }
  | {
      readonly type: "RENAME_THREAD_OK"
      readonly threadId: string
      readonly title: string
    }
  | { readonly type: "RENAME_THREAD_ERR" }
  | {
      readonly type: "TOGGLE_ARCHIVE_THREAD_OK"
      readonly threadId: string
      readonly archivedAt: number | null
    }
  | { readonly type: "OPEN_DELETE_THREAD"; readonly threadId: string }
  | { readonly type: "CONFIRM_DELETE_THREAD" }
  | { readonly type: "DELETE_THREAD_OK"; readonly threadId: string }
  | { readonly type: "DELETE_THREAD_ERR"; readonly message: string }
  | { readonly type: "SEND_PROMPT"; readonly prompt: string }
  | {
      readonly type: "STREAM_TOOL"
      readonly name: string
      readonly status: "running" | "done" | "error"
    }
  | { readonly type: "STREAM_DELTA" }
  | { readonly type: "STREAM_ERROR"; readonly message: string }
  | { readonly type: "STREAM_DONE" }
  | { readonly type: "STREAM_DISCONNECTED" }
  | {
      readonly type: "STREAM_FAILED"
      readonly aborted: boolean
      readonly message: string
      readonly status: number | null
    }
  | { readonly type: "STOP_CHAT" }
  | { readonly type: "CLOSE_OVERLAY" }
