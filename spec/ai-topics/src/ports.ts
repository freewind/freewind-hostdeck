/**
 * AI 话题模块外部能力抽象 Ports（SSOT）。
 *
 * 将 SQLite 存储、Pi 模型运行时、SSE 流式对话传输、URL 位置同步与诊断埋点
 * 收口成与框架无关的纯类型契约。
 */

import type {
  AiTopic,
  AiTopicDetail,
  AiTopicMessage,
  AiTopicSettingsMutation,
  AiTopicSettingsResponse,
  AiTopicStatus,
  AiTopicStreamEvent,
  AiTopicsLocation,
  AiTopicThread,
  AiTopicThreadAuthor,
  AiTopicThreadMessages,
} from "./protocol"

export type AiTopicStoragePort = {
  readonly getSettings: () => AiTopicSettingsResponse
  readonly saveSettings: (
    input: AiTopicSettingsMutation
  ) => AiTopicSettingsResponse
  readonly listTopics: () => readonly AiTopic[]
  readonly getTopic: (topicId: string) => AiTopicDetail
  readonly createTopic: (title: string) => AiTopicDetail
  readonly renameTopic: (topicId: string, title: string) => AiTopicDetail
  readonly deleteTopic: (topicId: string) => void
  readonly createThread: (
    topicId: string,
    title: string,
    createdBy?: AiTopicThreadAuthor
  ) => AiTopicThread
  readonly updateThread: (
    topicId: string,
    threadId: string,
    patch: {
      readonly title?: string
      readonly archived?: boolean
      readonly read?: boolean
    }
  ) => AiTopicThread
  readonly deleteThread: (topicId: string, threadId: string) => void
  readonly listMessages: (
    topicId: string,
    threadId: string,
    limit?: number
  ) => AiTopicThreadMessages
  readonly appendMessage: (input: {
    readonly topicId: string
    readonly threadId: string
    readonly role: "user" | "agent"
    readonly body: string
    readonly requestId?: string | null
  }) => AiTopicMessage
  readonly readEntries: (topicId: string) => string
  readonly saveEntries: (topicId: string, entries: string) => void
}

/**
 * 话题 Agent 会话运行时 Port：
 * - 一个话题绑定一份内存 AgentSession，按 `entries` JSONL 恢复完整上下文；
 * - 若 `entries` 非空却无法解析，必须显式报错，严禁退化成空上下文继续对话；
 * - 话题设置保存后只回收空闲的话题会话，运行中的会话不得被中途拔掉。
 */
export type AiTopicModelRuntimePort = {
  readonly getOrCreateTopicSession: (
    topicId: string,
    entriesText: string
  ) => Promise<void>
  readonly serializeTopicSession: (topicId: string) => string | null
  readonly disposeIdleTopicSessions: () => void
  readonly disposeTopicSession: (topicId: string) => void
}

/**
 * 话题流式对话传输 Port：
 * - POST `/api/ai-topics/:topicId/messages`（SSE，请求头可选 `x-task-request-id`）；
 * - 响应头 `x-ai-assistant-execution-id` 回传执行标识；
 * - 客户端断开连接只退订，绝不取消服务端执行；取消只能显式调用 `stopExecution`。
 */
export type AiTopicStreamPort = {
  readonly streamMessage: (options: {
    readonly topicId: string
    readonly threadId: string
    readonly prompt: string
    readonly onExecutionId?: (executionId: string) => void
    readonly onEvent: (event: AiTopicStreamEvent) => void
  }) => Promise<void>
  readonly stopExecution: (topicId: string) => Promise<{
    readonly status: AiTopicStatus
    readonly cancelled: boolean
  } | null>
}

export type AiTopicLocationPort = {
  readonly readLocation: () => AiTopicsLocation
  readonly selectTopic: (topicId: string) => void
  readonly selectThread: (threadId: string) => void
}

export type AiTopicTelemetryEvent =
  | { readonly kind: "topic_created"; readonly topicId: string }
  | { readonly kind: "topic_deleted"; readonly topicId: string }
  | {
      readonly kind: "thread_created"
      readonly topicId: string
      readonly threadId: string
      readonly createdBy: AiTopicThreadAuthor
    }
  | {
      readonly kind: "thread_archived"
      readonly topicId: string
      readonly threadId: string
      readonly archived: boolean
    }
  | {
      readonly kind: "thread_deleted"
      readonly topicId: string
      readonly threadId: string
    }
  | {
      readonly kind: "topic_run_started"
      readonly topicId: string
      readonly threadId: string
    }
  | {
      readonly kind: "topic_run_finished"
      readonly topicId: string
      readonly status: "done" | "unknown"
    }
  | { readonly kind: "topic_settings_saved" }
  | { readonly kind: "topic_settings_conflict" }

export type AiTopicTelemetryPort = {
  readonly emit: (event: AiTopicTelemetryEvent) => void
}
