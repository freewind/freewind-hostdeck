/**
 * MCP Servers 页面无副作用视图派生（SSOT）。
 *
 * 从权威 McpServersState 实时投影各语义组件的可见性、禁用态、能力过期提示与确认框状态。
 */

import { isServerBusy } from "./mcpServersMachine"
import {
  deriveCallDisabledReason,
  filterMcpServers,
  filterMcpTools,
  type McpCallRecord,
  type McpConnectionState,
  type McpServer,
  type McpTab,
  type McpTool,
} from "./protocol"
import type { McpServersState } from "./types"

export type McpConnectionBannerKind =
  | "none"
  | "failed"
  | "disconnected-stale"
  | "disconnected-empty"

export type McpServersView = {
  readonly totalCount: number
  readonly connectedCount: number
  readonly visibleServers: readonly McpServer[]
  readonly selectedServer: McpServer | null
  readonly visibleTools: readonly McpTool[]
  readonly callDisabledReason: string | null
  readonly capabilitiesStale: boolean
  readonly PageHeaderRegion: {
    readonly loading: boolean
  }
  readonly RefreshServersButton: {
    readonly busy: boolean
    readonly disabled: boolean
  }
  readonly AddServerButton: {
    readonly disabled: boolean
  }
  readonly TrustProcessAlert: {
    readonly visible: boolean
  }
  readonly ServerListRegion: {
    readonly empty: boolean
    readonly noMatch: boolean
    readonly visibleCount: number
    readonly selectedId: string | null
  }
  readonly ServerSearchInput: {
    readonly keyword: string
  }
  readonly ServerDetailRegion: {
    readonly visible: boolean
    readonly serverId: string | null
    readonly serverName: string | null
    readonly connectionState: McpConnectionState | null
  }
  readonly DetailBackButton: {
    readonly visible: boolean
  }
  readonly ConnectToggleButton: {
    readonly mode: "connect" | "disconnect" | null
    readonly busy: boolean
    readonly disabled: boolean
  }
  readonly EditServerButton: {
    readonly disabled: boolean
  }
  readonly DeleteServerButton: {
    readonly disabled: boolean
  }
  readonly DetailTabGroup: {
    readonly activeTab: McpTab
    readonly toolCount: number
    readonly resourceCount: number
    readonly promptCount: number
  }
  readonly ConnectionStatusBanner: {
    readonly kind: McpConnectionBannerKind
    readonly message: string | null
  }
  readonly ConfigSummaryCard: {
    readonly visible: boolean
    readonly transport: "stdio" | "http" | null
    readonly timeoutSeconds: number | null
  }
  readonly ToolsPanel: {
    readonly visible: boolean
    readonly empty: boolean
    readonly visibleCount: number
    readonly totalCount: number
    readonly busyToolName: string | null
  }
  readonly ResourcesPanel: {
    readonly visible: boolean
    readonly resourceCount: number
    readonly templateCount: number
  }
  readonly PromptsPanel: {
    readonly visible: boolean
    readonly promptCount: number
  }
  readonly CallRecordsPanel: {
    readonly visible: boolean
    readonly loading: boolean
    readonly count: number
    readonly records: readonly McpCallRecord[]
    readonly expandedCallId: string | null
  }
  readonly ServerLogsPanel: {
    readonly visible: boolean
    readonly loading: boolean
    readonly lineCount: number
    readonly truncated: boolean
  }
  readonly ServerFormDialog: {
    readonly open: boolean
    readonly mode: "create" | "edit" | null
    readonly editingId: string | null
    readonly showJsonImporter: boolean
    readonly submitting: boolean
    readonly canDismiss: boolean
    readonly submitError: string | null
    readonly jsonParseError: string | null
    readonly jsonParseNotes: readonly string[]
  }
  readonly DeleteServerConfirmDialog: {
    readonly open: boolean
    readonly serverId: string | null
    readonly serverName: string | null
    readonly deleting: boolean
    readonly canDismiss: boolean
    readonly error: string | null
  }
  readonly DestructiveToolConfirmDialog: {
    readonly open: boolean
    readonly serverId: string | null
    readonly serverName: string | null
    readonly toolName: string | null
    readonly args: Readonly<Record<string, unknown>> | null
    readonly submitting: boolean
    readonly canDismiss: boolean
  }
}

export const deriveMcpServersView = (
  state: McpServersState
): McpServersView => {
  const visibleServers = filterMcpServers(state.servers, state.serverKeyword)
  const selectedServer =
    state.servers.find((item) => item.config.id === state.selectedServerId) ??
    null
  const connectedCount = state.servers.filter(
    (item) => item.status.state === "connected"
  ).length

  const capabilities = selectedServer?.capabilities ?? null
  const tools = capabilities?.tools ?? []
  const visibleTools = filterMcpTools(tools, state.toolKeyword)

  const selectedBusy = selectedServer
    ? isServerBusy(state, selectedServer.config.id)
    : false
  const connected = selectedServer?.status.state === "connected"
  const connecting = selectedServer?.status.state === "connecting"

  const callDisabledReason = selectedServer
    ? deriveCallDisabledReason(selectedServer.status.state)
    : null
  const capabilitiesStale =
    selectedServer !== null &&
    selectedServer.status.state !== "connected" &&
    capabilities !== null

  let bannerKind: McpConnectionBannerKind = "none"
  let bannerMessage: string | null = null
  if (selectedServer !== null) {
    if (
      selectedServer.status.state === "failed" &&
      selectedServer.status.lastError
    ) {
      bannerKind = "failed"
      bannerMessage = selectedServer.status.lastError
    } else if (selectedServer.status.state === "disconnected") {
      if (capabilities !== null) {
        bannerKind = "disconnected-stale"
        bannerMessage = "能力来自上次成功连接，可能已经过期；调用前需要先连接。"
      } else {
        bannerKind = "disconnected-empty"
        bannerMessage = "连上以后才会读到这台服务器声明的工具、资源与提示词。"
      }
    }
  }

  const serverCalls = selectedServer
    ? state.calls.filter((call) => call.serverId === selectedServer.config.id)
    : state.calls

  const formOpen = state.overlay.kind === "serverForm"
  const deleteOpen = state.overlay.kind === "deleteServer"
  const destructiveOpen = state.overlay.kind === "destructiveToolConfirm"

  return {
    totalCount: state.servers.length,
    connectedCount,
    visibleServers,
    selectedServer,
    visibleTools,
    callDisabledReason,
    capabilitiesStale,
    PageHeaderRegion: {
      loading: state.loadStatus === "loading",
    },
    RefreshServersButton: {
      busy: state.loadStatus === "loading",
      disabled: state.loadStatus === "loading",
    },
    AddServerButton: {
      disabled: false,
    },
    TrustProcessAlert: {
      visible: true,
    },
    ServerListRegion: {
      empty: state.servers.length === 0,
      noMatch: state.servers.length > 0 && visibleServers.length === 0,
      visibleCount: visibleServers.length,
      selectedId: state.selectedServerId,
    },
    ServerSearchInput: {
      keyword: state.serverKeyword,
    },
    ServerDetailRegion: {
      visible: selectedServer !== null,
      serverId: selectedServer?.config.id ?? null,
      serverName: selectedServer?.config.name ?? null,
      connectionState: selectedServer?.status.state ?? null,
    },
    DetailBackButton: {
      visible: selectedServer !== null,
    },
    ConnectToggleButton: {
      mode:
        selectedServer === null ? null : connected ? "disconnect" : "connect",
      busy: selectedBusy || connecting,
      disabled:
        selectedServer === null ||
        selectedBusy ||
        connecting ||
        (!connected && !selectedServer.config.enabled),
    },
    EditServerButton: {
      disabled: selectedServer === null || selectedBusy,
    },
    DeleteServerButton: {
      disabled: selectedServer === null || selectedBusy,
    },
    DetailTabGroup: {
      activeTab: state.activeTab,
      toolCount: tools.length,
      resourceCount:
        (capabilities?.resources.length ?? 0) +
        (capabilities?.resourceTemplates.length ?? 0),
      promptCount: capabilities?.prompts.length ?? 0,
    },
    ConnectionStatusBanner: {
      kind: bannerKind,
      message: bannerMessage,
    },
    ConfigSummaryCard: {
      visible: selectedServer !== null,
      transport: selectedServer?.config.transport ?? null,
      timeoutSeconds: selectedServer?.config.timeoutSeconds ?? null,
    },
    ToolsPanel: {
      visible: selectedServer !== null && state.activeTab === "tools",
      empty: tools.length === 0,
      visibleCount: visibleTools.length,
      totalCount: tools.length,
      busyToolName:
        selectedServer &&
        state.busyToolCall?.serverId === selectedServer.config.id
          ? state.busyToolCall.toolName
          : null,
    },
    ResourcesPanel: {
      visible: selectedServer !== null && state.activeTab === "resources",
      resourceCount: capabilities?.resources.length ?? 0,
      templateCount: capabilities?.resourceTemplates.length ?? 0,
    },
    PromptsPanel: {
      visible: selectedServer !== null && state.activeTab === "prompts",
      promptCount: capabilities?.prompts.length ?? 0,
    },
    CallRecordsPanel: {
      visible: selectedServer !== null && state.activeTab === "records",
      loading: state.callsStatus === "loading",
      count: serverCalls.length,
      records: serverCalls,
      expandedCallId: state.expandedCallId,
    },
    ServerLogsPanel: {
      visible:
        selectedServer !== null &&
        state.activeTab === "records" &&
        selectedServer.config.transport === "stdio",
      loading: state.logsStatus === "loading",
      lineCount: state.logs?.lines.length ?? 0,
      truncated: state.logs?.truncated ?? false,
    },
    ServerFormDialog: {
      open: formOpen,
      mode: state.overlay.kind === "serverForm" ? state.overlay.mode : null,
      editingId:
        state.overlay.kind === "serverForm" ? state.overlay.editingId : null,
      showJsonImporter:
        state.overlay.kind === "serverForm" && state.overlay.mode === "create",
      submitting:
        state.overlay.kind === "serverForm" ? state.overlay.submitting : false,
      canDismiss:
        state.overlay.kind !== "serverForm" || !state.overlay.submitting,
      submitError:
        state.overlay.kind === "serverForm" ? state.overlay.submitError : null,
      jsonParseError:
        state.overlay.kind === "serverForm"
          ? state.overlay.jsonParseError
          : null,
      jsonParseNotes:
        state.overlay.kind === "serverForm" ? state.overlay.jsonParseNotes : [],
    },
    DeleteServerConfirmDialog: {
      open: deleteOpen,
      serverId:
        state.overlay.kind === "deleteServer" ? state.overlay.serverId : null,
      serverName:
        state.overlay.kind === "deleteServer" ? state.overlay.serverName : null,
      deleting:
        state.overlay.kind === "deleteServer" ? state.overlay.deleting : false,
      canDismiss:
        state.overlay.kind !== "deleteServer" || !state.overlay.deleting,
      error: state.overlay.kind === "deleteServer" ? state.overlay.error : null,
    },
    DestructiveToolConfirmDialog: {
      open: destructiveOpen,
      serverId:
        state.overlay.kind === "destructiveToolConfirm"
          ? state.overlay.serverId
          : null,
      serverName:
        state.overlay.kind === "destructiveToolConfirm"
          ? state.overlay.serverName
          : null,
      toolName:
        state.overlay.kind === "destructiveToolConfirm"
          ? state.overlay.toolName
          : null,
      args:
        state.overlay.kind === "destructiveToolConfirm"
          ? state.overlay.args
          : null,
      submitting:
        state.overlay.kind === "destructiveToolConfirm"
          ? state.overlay.submitting
          : false,
      canDismiss:
        state.overlay.kind !== "destructiveToolConfirm" ||
        !state.overlay.submitting,
    },
  }
}
