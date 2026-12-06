/**
 * AI 助手模块外部能力抽象 Ports（SSOT）。
 *
 * 将 SQLite 存储、Pi 模型运行时、执行运行器、SSE 流/重连传输、
 * 内部 Loopback API 工具、导航跳转与遥测收口为纯类型契约。
 */

import type {
  AiAssistantExecution,
  AiAssistantExecutionResponse,
  AiAssistantSessionSummary,
  AiAssistantSettingsMutation,
  AiAssistantSettingsResponse,
  AiAssistantStreamEvent,
} from "./protocol"

export type AiAssistantStoragePort = {
  readonly getSettings: () => AiAssistantSettingsResponse
  readonly saveSettings: (
    input: AiAssistantSettingsMutation
  ) => AiAssistantSettingsResponse
  readonly listSessions: () => readonly AiAssistantSessionSummary[]
  readonly clearSession: (sessionId: string) => void
  readonly startSessionRun: (
    sessionId: string,
    userMessage: { readonly role: "user"; readonly text: string },
    requestId: string | null
  ) => void
  readonly saveSessionAnswer: (sessionId: string, answer: string) => void
  readonly finishSessionRun: (
    sessionId: string,
    status: "done" | "unknown",
    answer?: string | null
  ) => void
}

/**
 * 助手模型与内存会话运行时 Port：
 * - 不加载全局 extensions/skills/contextFiles，防止全局插件污染助手工具集；
 * - 拒绝 models.json 中的 `!` 命令凭据（403）；
 * - 空闲 30 分钟回收内存会话，正在执行的会话绝不回收。
 */
export type AiAssistantModelRuntimePort = {
  readonly createSession: (
    settings: AiAssistantSettingsResponse
  ) => Promise<{ readonly sessionId: string }>
  readonly hasSession: (sessionId: string) => boolean
  readonly disposeSession: (sessionId: string) => void
}

/**
 * 服务端执行运行器 Port：
 * - 执行生命周期与 HTTP 连接解耦，断线只退订，不中止；
 * - 同一 requestId 复用既有执行（幂等），同一会话并发提交返回 409；
 * - 仅 stopExecution 与会话销毁触发受控取消（终态均标 unknown + cancelled=true）。
 */
export type AiAssistantRunnerPort = {
  readonly getExecution: (executionId: string) => AiAssistantExecution
  readonly stopExecution: (executionId: string) => AiAssistantExecution
  readonly runningExecutionId: (sessionId: string) => string | null
}

/**
 * 前端助手 SSE 流与执行恢复 Port：
 * - POST `/api/ai-assistant/sessions/:sessionId/message`（回传 sessionId/executionId 响应头）；
 * - GET `/api/ai-assistant/executions/:executionId/events`（只重放订阅，不重发指令）；
 * - GET `/api/ai-assistant/executions/:executionId` / POST `.../stop`。
 */
export type AiAssistantStreamPort = {
  readonly streamMessage: (options: {
    readonly sessionId: string | null
    readonly prompt: string
    readonly onSessionId?: (sessionId: string) => void
    readonly onExecutionId?: (executionId: string) => void
    readonly onEvent: (event: AiAssistantStreamEvent) => void
  }) => Promise<void>
  readonly subscribeExecution: (options: {
    readonly executionId: string
    readonly onEvent: (event: AiAssistantStreamEvent) => void
  }) => Promise<void>
  readonly fetchExecution: (
    executionId: string
  ) => Promise<AiAssistantExecutionResponse>
  readonly stopExecution: (
    executionId: string
  ) => Promise<AiAssistantExecutionResponse>
}

/**
 * 助手内建应用 API 工具 Port（call_computer_manager_api）：
 * - 仅允许 127.0.0.1 当前端口下 `/api/*`，拒绝 `/api/ai-assistant/*` 与 `/api/auth/*`；
 * - 写操作携带 `x-task-request-id`，60s 超时且响应截断上限 64KiB。
 */
export type AiAssistantApiToolPort = {
  readonly executeLoopbackCall: (input: {
    readonly toolCallId: string
    readonly method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"
    readonly path: string
    readonly body?: unknown
  }) => Promise<{
    readonly status: number
    readonly body: unknown
    readonly truncated?: boolean
  }>
}

/**
 * 前端跨模块导航 Port：
 * 未配置模型时点击「去设置模型」，关闭浮层后跳到 Pi 页的 `assistant` 子标签（?feature=pi&piTab=assistant）。
 */
export type AiAssistantNavigationPort = {
  readonly openModelSettings: () => void
}

export type AiAssistantTelemetryEvent =
  | { readonly kind: "dialog_opened"; readonly hasContext: boolean }
  | { readonly kind: "dialog_closed" }
  | { readonly kind: "navigated_to_pi_settings" }
  | {
      readonly kind: "assistant_run_started"
      readonly sessionId: string | null
    }
  | {
      readonly kind: "assistant_run_finished"
      readonly status: "done" | "unknown"
    }
  | { readonly kind: "assistant_run_stopped"; readonly executionId: string }
  | { readonly kind: "conversation_reset" }
  | { readonly kind: "settings_saved" }
  | { readonly kind: "settings_conflict" }

export type AiAssistantTelemetryPort = {
  readonly emit: (event: AiAssistantTelemetryEvent) => void
}
