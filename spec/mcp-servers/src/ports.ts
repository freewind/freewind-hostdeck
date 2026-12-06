/**
 * MCP Servers 模块外部能力抽象 Ports 与可观测审计事件（SSOT）。
 *
 * 事实依据：
 * - `src/server/mcp-servers/store.ts`
 * - `src/server/mcp-servers/runtime.ts`
 * - `src/server/mcp-servers/service.ts`
 * - `src/server/mcp-servers/handlers.ts`
 */

import type {
  McpCallRecord,
  McpCallStatus,
  McpCapabilities,
  McpConnectionState,
  McpContentBlock,
  McpServerConfig,
  McpServerInfo,
  McpServerInput,
} from "./protocol"

export type McpRuntimeErrorCode =
  | "not_connected"
  | "already_connecting"
  | "duplicate_call"
  | "disabled"

export type McpRuntimeSnapshot = {
  readonly state: McpConnectionState
  readonly serverInfo: McpServerInfo | null
  readonly connectedAt: number | null
  readonly lastError: string | null
}

export type McpCallOutcome = {
  readonly status: McpCallStatus
  readonly content: readonly McpContentBlock[]
  readonly error: string | null
  readonly durationMs: number
}

/** SQLite 配置、能力快照与调用记录存储 Port（设置库 `settings.sqlite3`）。 */
export type McpServerStorePort = {
  readonly listConfigs: () => readonly McpServerConfig[]
  readonly findConfig: (id: string) => McpServerConfig | null
  readonly findConfigByName: (
    name: string,
    excludeId: string | null
  ) => McpServerConfig | null
  readonly createConfig: (input: McpServerInput) => McpServerConfig
  readonly updateConfig: (
    id: string,
    input: McpServerInput
  ) => McpServerConfig | null
  readonly deleteConfig: (id: string) => boolean
  readonly readCapabilities: (id: string) => McpCapabilities | null
  readonly saveCapabilities: (id: string, capabilities: McpCapabilities) => void
  readonly clearCapabilities: (id: string) => void
  readonly insertCall: (record: McpCallRecord) => void
  readonly listCalls: (options: {
    readonly serverId: string | null
    readonly limit: number
  }) => readonly McpCallRecord[]
  readonly pruneCalls: (serverId: string) => void
}

/** 进程级 MCP 运行时 Port（StdioTransport / StreamableHttpTransport）。 */
export type McpRuntimePort = {
  readonly snapshot: (serverId: string) => McpRuntimeSnapshot
  readonly capabilities: (serverId: string) => McpCapabilities | null
  readonly logs: (serverId: string) => {
    readonly lines: readonly string[]
    readonly truncated: boolean
  }
  readonly connect: (config: McpServerConfig) => Promise<{
    readonly snapshot: McpRuntimeSnapshot
    readonly capabilities: McpCapabilities | null
  }>
  readonly disconnect: (serverId: string) => Promise<McpRuntimeSnapshot>
  readonly callTool: (
    serverId: string,
    toolName: string,
    args: Readonly<Record<string, unknown>>
  ) => Promise<McpCallOutcome>
  readonly readResource: (
    serverId: string,
    uri: string
  ) => Promise<McpCallOutcome>
  readonly getPrompt: (
    serverId: string,
    name: string,
    args: Readonly<Record<string, unknown>>
  ) => Promise<McpCallOutcome>
  readonly shutdown: () => Promise<void>
}

export type McpClipboardPort = {
  readonly writeText: (text: string) => Promise<void>
}

export type McpAuditEvent =
  | {
      readonly kind: "connect_failed"
      readonly serverId: string
      readonly reason: string
    }
  | {
      readonly kind: "passive_disconnect"
      readonly serverId: string
    }
  | {
      readonly kind: "target_changed_capabilities_cleared"
      readonly serverId: string
    }
  | {
      readonly kind: "destructive_call_blocked_unacknowledged"
      readonly serverId: string
      readonly toolName: string
    }
  | {
      readonly kind: "duplicate_call_rejected"
      readonly serverId: string
      readonly key: string
    }
  | {
      readonly kind: "call_timeout_unknown"
      readonly serverId: string
      readonly callKind: "tool" | "resource" | "prompt"
      readonly name: string
      readonly durationMs: number
    }
