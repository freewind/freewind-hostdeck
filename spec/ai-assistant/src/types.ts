/**
 * AI 助手状态机类型定义（SSOT）。
 *
 * 严格使用纯 `type`，禁止 `interface` 与运行时框架依赖。
 */

import type { AssistantThinkingOption } from "./protocol"

export type AsyncLoadStatus = "loading" | "ready" | "error"

export type ChatStatus = "ready" | "submitted" | "streaming" | "error"

export type ChatPart =
  | { readonly type: "text"; readonly text: string }
  | {
      readonly type: "thinking"
      readonly text: string
      readonly done: boolean
    }
  | {
      readonly type: "tool"
      readonly toolCallId: string
      readonly name: string
      readonly status: "running" | "done" | "error"
      readonly input: unknown
      readonly output: unknown
    }

export type AssistantChatMessage = {
  readonly id: string
  readonly role: "user" | "assistant"
  readonly parts: readonly ChatPart[]
}

export type SettingsCardDraft = {
  readonly providerId: string
  readonly modelId: string
  readonly thinkingLevel: AssistantThinkingOption
  readonly systemPrompt: string
}

export type SettingsCardState = {
  readonly dirty: boolean
  readonly draft: SettingsCardDraft
  readonly defaultSystemPrompt: string
  readonly directoryStatus: AsyncLoadStatus
  readonly providersCount: number
  readonly providerKnown: boolean
  readonly modelKnown: boolean
  readonly submitting: boolean
  readonly saveError: string | null
  readonly conflict: boolean
}

export type PendingNavigation = "none" | "piModelSettings"

export type AiAssistantState = {
  readonly open: boolean
  /** 从功能页点击 AI 助手按钮传入的上下文快照，输入框消费后清空。 */
  readonly initialContext: string | null
  /** 后端会话标识，跨浮层关闭保留。 */
  readonly sessionId: string | null
  /** 当前或最近一次执行标识，用于显式停止与断线重连。 */
  readonly executionId: string | null
  readonly settingsStatus: AsyncLoadStatus
  readonly configured: boolean
  readonly chatStatus: ChatStatus
  readonly messages: readonly AssistantChatMessage[]
  readonly chatError: string | null
  readonly errorStatus: number | null
  /** 点击「去设置模型」后触发的跨页跳转意图（目标：Pi 页 assistant 子标签）。 */
  readonly pendingNavigation: PendingNavigation
  readonly settingsCard: SettingsCardState
}

export type AiAssistantEvent =
  | { readonly type: "OPEN_DIALOG"; readonly context?: string }
  | { readonly type: "CLOSE_DIALOG" }
  | { readonly type: "CONSUME_INITIAL_CONTEXT" }
  | { readonly type: "OPEN_MODEL_SETTINGS" }
  | { readonly type: "ACK_NAVIGATION" }
  | {
      readonly type: "SYNC_SETTINGS"
      readonly status: AsyncLoadStatus
      readonly configured: boolean
    }
  | { readonly type: "SEND_PROMPT"; readonly prompt: string }
  | { readonly type: "SET_SESSION_ID"; readonly sessionId: string }
  | { readonly type: "SET_EXECUTION_ID"; readonly executionId: string }
  | {
      readonly type: "STREAM_DELTA"
      readonly kind: "text" | "thinking"
      readonly delta: string
    }
  | {
      readonly type: "STREAM_TOOL"
      readonly toolCallId: string
      readonly name: string
      readonly status: "running" | "done" | "error"
      readonly input?: unknown
      readonly output?: unknown
    }
  | { readonly type: "STREAM_ERROR"; readonly message: string }
  | {
      readonly type: "STREAM_DONE"
      readonly status: "done" | "unknown"
      readonly sessionId?: string | null
      readonly message?: string | null
    }
  | { readonly type: "STREAM_DISCONNECTED" }
  | {
      readonly type: "STREAM_FAILED"
      readonly aborted: boolean
      readonly message: string
      readonly status: number | null
    }
  | { readonly type: "STOP_CHAT" }
  | { readonly type: "RESET_CONVERSATION" }
  | {
      readonly type: "SYNC_SETTINGS_CARD"
      readonly status: AsyncLoadStatus
      readonly providerId: string
      readonly modelId: string
      readonly thinkingLevel: AssistantThinkingOption
      readonly systemPrompt: string
      readonly defaultSystemPrompt: string
    }
  | {
      readonly type: "SYNC_MODEL_DIRECTORY"
      readonly status: AsyncLoadStatus
      readonly providersCount: number
      readonly providerKnown: boolean
      readonly modelKnown: boolean
    }
  | {
      readonly type: "UPDATE_SETTINGS_DRAFT"
      readonly providerId?: string
      readonly modelId?: string
      readonly thinkingLevel?: AssistantThinkingOption
      readonly systemPrompt?: string
      readonly providerKnown?: boolean
      readonly modelKnown?: boolean
    }
  | { readonly type: "RESTORE_DEFAULT_PROMPT" }
  | { readonly type: "SUBMIT_SETTINGS_CARD" }
  | { readonly type: "SAVE_SETTINGS_OK"; readonly configured: boolean }
  | {
      readonly type: "SAVE_SETTINGS_ERR"
      readonly status: number | null
      readonly message: string
    }
  | { readonly type: "REREAD_SETTINGS_OK" }
