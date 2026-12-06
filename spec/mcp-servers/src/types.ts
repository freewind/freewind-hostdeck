/**
 * MCP Servers 页面纯函数状态机类型定义：State / Overlay / Event（SSOT）。
 *
 * 约定：
 * - 不存储可派生布尔值（如 connectedCount、callDisabledReason、capabilitiesStale），
 *   统一由 deriveMcpServersView 推导。
 * - 所有模态框纳入互斥的 McpOverlay 联合类型。
 * - 只使用 `type`，禁用 `interface` 与 `enum`。
 */

import type {
  McpCallRecord,
  McpKeyValue,
  McpServer,
  McpServerInput,
  McpTab,
  McpTransport,
} from "./protocol"

export type McpLoadStatus = "idle" | "loading" | "ready" | "error"

export type McpServerFormDraft = {
  readonly name: string
  readonly description: string
  readonly transport: McpTransport
  readonly command: string
  readonly argsText: string
  readonly cwd: string
  readonly env: readonly McpKeyValue[]
  readonly url: string
  readonly headers: readonly McpKeyValue[]
  readonly enabled: boolean
  readonly tagsText: string
  readonly timeoutText: string
}

export type McpOverlay =
  | { readonly kind: "none" }
  | {
      readonly kind: "serverForm"
      readonly mode: "create" | "edit"
      readonly editingId: string | null
      readonly form: McpServerFormDraft
      readonly fieldErrors: Readonly<Record<string, string>>
      readonly jsonImportText: string
      readonly jsonParseError: string | null
      readonly jsonParseNotes: readonly string[]
      readonly submitting: boolean
      readonly submitError: string | null
    }
  | {
      readonly kind: "deleteServer"
      readonly serverId: string
      readonly serverName: string
      readonly deleting: boolean
      readonly error: string | null
    }
  | {
      readonly kind: "destructiveToolConfirm"
      readonly serverId: string
      readonly serverName: string
      readonly toolName: string
      readonly args: Readonly<Record<string, unknown>>
      readonly submitting: boolean
    }

export type McpServersState = {
  readonly loadStatus: McpLoadStatus
  readonly loadError: string | null
  readonly servers: readonly McpServer[]
  readonly readAt: number | null
  readonly selectedServerId: string | null
  readonly activeTab: McpTab
  readonly serverKeyword: string
  readonly toolKeyword: string
  /** 正在连接或断开中的服务器 ID 列表 */
  readonly busyServerIds: readonly string[]
  /** 当前正在执行的工具调用（同一时刻最多一次） */
  readonly busyToolCall: {
    readonly serverId: string
    readonly toolName: string
  } | null
  readonly busyResourceUri: string | null
  readonly busyPromptName: string | null
  /** 面板内最近一次调用结果与被拒绝失败原因，键为 `${serverId}:${toolName}` */
  readonly toolLastResults: Readonly<Record<string, McpCallRecord>>
  readonly toolFailures: Readonly<Record<string, string>>
  readonly callsStatus: McpLoadStatus
  readonly callsError: string | null
  readonly calls: readonly McpCallRecord[]
  readonly expandedCallId: string | null
  readonly logsStatus: McpLoadStatus
  readonly logsError: string | null
  readonly logs: {
    readonly lines: readonly string[]
    readonly truncated: boolean
  } | null
  readonly overlay: McpOverlay
}

export type McpServersEvent =
  | { readonly type: "FETCH_SERVERS_START" }
  | {
      readonly type: "FETCH_SERVERS_OK"
      readonly servers: readonly McpServer[]
      readonly readAt: number
    }
  | { readonly type: "FETCH_SERVERS_ERR"; readonly message: string }
  | { readonly type: "SET_SERVER_KEYWORD"; readonly keyword: string }
  | { readonly type: "SET_TOOL_KEYWORD"; readonly keyword: string }
  | { readonly type: "SELECT_SERVER"; readonly serverId: string | null }
  | { readonly type: "SELECT_TAB"; readonly tab: McpTab }
  /** Connect / Disconnect */
  | { readonly type: "REQUEST_CONNECT"; readonly serverId: string }
  | { readonly type: "CONNECT_OK"; readonly server: McpServer }
  | {
      readonly type: "CONNECT_ERR"
      readonly serverId: string
      readonly message: string
    }
  | { readonly type: "REQUEST_DISCONNECT"; readonly serverId: string }
  | { readonly type: "DISCONNECT_OK"; readonly server: McpServer }
  | {
      readonly type: "DISCONNECT_ERR"
      readonly serverId: string
      readonly message: string
    }
  /** Server Form (Create / Edit + JSON import) */
  | { readonly type: "OPEN_CREATE_SERVER" }
  | { readonly type: "OPEN_EDIT_SERVER"; readonly serverId: string }
  | {
      readonly type: "UPDATE_SERVER_FORM"
      readonly patch: Partial<McpServerFormDraft>
    }
  | { readonly type: "SET_JSON_IMPORT_TEXT"; readonly text: string }
  | { readonly type: "APPLY_JSON_IMPORT" }
  | { readonly type: "SUBMIT_SERVER_FORM" }
  | { readonly type: "SUBMIT_SERVER_FORM_OK"; readonly server: McpServer }
  | { readonly type: "SUBMIT_SERVER_FORM_ERR"; readonly message: string }
  /** Delete Server */
  | { readonly type: "OPEN_DELETE_SERVER"; readonly serverId: string }
  | { readonly type: "CONFIRM_DELETE_SERVER" }
  | { readonly type: "DELETE_SERVER_OK"; readonly serverId: string }
  | { readonly type: "DELETE_SERVER_ERR"; readonly message: string }
  /** Tool / Resource / Prompt Calls */
  | {
      readonly type: "REQUEST_TOOL_CALL"
      readonly serverId: string
      readonly toolName: string
      readonly args: Readonly<Record<string, unknown>>
    }
  | { readonly type: "CONFIRM_DESTRUCTIVE_TOOL_CALL" }
  | { readonly type: "TOOL_CALL_OK"; readonly record: McpCallRecord }
  | {
      readonly type: "TOOL_CALL_ERR"
      readonly serverId: string
      readonly toolName: string
      readonly message: string
    }
  | {
      readonly type: "CLEAR_TOOL_RESULT"
      readonly serverId: string
      readonly toolName: string
    }
  | {
      readonly type: "REQUEST_RESOURCE_READ"
      readonly serverId: string
      readonly uri: string
    }
  | { readonly type: "RESOURCE_READ_OK"; readonly record: McpCallRecord }
  | { readonly type: "RESOURCE_READ_ERR"; readonly message: string }
  | {
      readonly type: "REQUEST_PROMPT_GET"
      readonly serverId: string
      readonly name: string
    }
  | { readonly type: "PROMPT_GET_OK"; readonly record: McpCallRecord }
  | { readonly type: "PROMPT_GET_ERR"; readonly message: string }
  /** Calls & Logs */
  | { readonly type: "FETCH_CALLS_START" }
  | {
      readonly type: "FETCH_CALLS_OK"
      readonly calls: readonly McpCallRecord[]
    }
  | { readonly type: "FETCH_CALLS_ERR"; readonly message: string }
  | { readonly type: "TOGGLE_EXPAND_CALL"; readonly callId: string }
  | { readonly type: "FETCH_LOGS_START" }
  | {
      readonly type: "FETCH_LOGS_OK"
      readonly lines: readonly string[]
      readonly truncated: boolean
    }
  | { readonly type: "FETCH_LOGS_ERR"; readonly message: string }
  | { readonly type: "CLOSE_OVERLAY" }

export type McpServerInputBuilder = (form: McpServerFormDraft) => McpServerInput
