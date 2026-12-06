/**
 * MCP Servers 页面语义组件清单、布局槽位与 shadcn base-mira 落地映射（SSOT）。
 *
 * 事实依据：
 * - `src/web/features/mcp-servers/McpServersPage.tsx`
 * - `src/web/features/mcp-servers/ServerList.tsx`
 * - `src/web/features/mcp-servers/ServerDetail.tsx`
 * - `src/web/features/mcp-servers/ServerFormDialog.tsx`
 * - `src/web/features/mcp-servers/ToolsPanel.tsx`
 * - `src/web/features/mcp-servers/ResourcesPanel.tsx`
 * - `src/web/features/mcp-servers/PromptsPanel.tsx`
 * - `src/web/features/mcp-servers/CallRecords.tsx`
 * - `src/web/features/mcp-servers/ServerLogs.tsx`
 */

import type { ComponentSpec } from "../../_shared/component"

export type McpComponentId =
  | "PageHeaderRegion"
  | "RefreshServersButton"
  | "AddServerButton"
  | "TrustProcessAlert"
  | "ServerListRegion"
  | "ServerSearchInput"
  | "ServerDetailRegion"
  | "DetailBackButton"
  | "ConnectToggleButton"
  | "EditServerButton"
  | "DeleteServerButton"
  | "DetailTabGroup"
  | "ConnectionStatusBanner"
  | "ConfigSummaryCard"
  | "ToolsPanel"
  | "ResourcesPanel"
  | "PromptsPanel"
  | "CallRecordsPanel"
  | "ServerLogsPanel"
  | "ServerFormDialog"
  | "DeleteServerConfirmDialog"
  | "DestructiveToolConfirmDialog"

export const MCP_COMPONENTS: Readonly<
  Record<McpComponentId, ComponentSpec<McpComponentId>>
> = {
  PageHeaderRegion: {
    id: "PageHeaderRegion",
    role: "region",
    slot: "page.header",
    implement: {
      library: "project",
      component: "PageHeader",
      source: "@web/components/PageHeader",
    },
  },
  RefreshServersButton: {
    id: "RefreshServersButton",
    role: "trigger",
    slot: "page.header.right",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
    },
  },
  AddServerButton: {
    id: "AddServerButton",
    role: "trigger",
    slot: "page.header.right",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
    },
  },
  TrustProcessAlert: {
    id: "TrustProcessAlert",
    role: "feedback",
    slot: "page.top",
    implement: {
      library: "shadcn/ui",
      component: "Alert",
      source: "@web/components/ui/alert",
      notes: "提示 stdio 会启动本机子进程、http 会从本机发起请求",
    },
  },
  ServerListRegion: {
    id: "ServerListRegion",
    role: "region",
    slot: "workspace.left",
    implement: {
      library: "project",
      component: "ServerList",
      source: "@web/features/mcp-servers/ServerList",
      notes: "桌面固定左侧栏，手机在未选中服务器时全屏展示",
    },
  },
  ServerSearchInput: {
    id: "ServerSearchInput",
    role: "trigger",
    slot: "workspace.left.top",
    anchorTo: "ServerListRegion",
    implement: {
      library: "shadcn/ui",
      component: "Input",
      source: "@web/components/ui/input",
    },
  },
  ServerDetailRegion: {
    id: "ServerDetailRegion",
    role: "region",
    slot: "workspace.right",
    implement: {
      library: "project",
      component: "ServerDetail",
      source: "@web/features/mcp-servers/ServerDetail",
    },
  },
  DetailBackButton: {
    id: "DetailBackButton",
    role: "trigger",
    slot: "detail.header.left",
    anchorTo: "ServerDetailRegion",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "仅窄屏显示（md:hidden），点击清除 URL mcpServer 返回列表",
    },
  },
  ConnectToggleButton: {
    id: "ConnectToggleButton",
    role: "trigger",
    slot: "detail.header.right",
    anchorTo: "ServerDetailRegion",
    implement: {
      library: "project",
      component: "ActionButton",
      source: "@web/components/ActionButton",
      notes: "connected 时显示断开，否则显示连接；connecting 或动作中禁用",
    },
  },
  EditServerButton: {
    id: "EditServerButton",
    role: "trigger",
    slot: "detail.header.right",
    anchorTo: "ServerDetailRegion",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "连接/断开进行中禁用",
    },
  },
  DeleteServerButton: {
    id: "DeleteServerButton",
    role: "trigger",
    slot: "detail.header.right",
    anchorTo: "ServerDetailRegion",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "连接/断开进行中禁用，点击打开 DeleteServerConfirmDialog",
    },
  },
  DetailTabGroup: {
    id: "DetailTabGroup",
    role: "trigger",
    slot: "detail.header.tabs",
    anchorTo: "ServerDetailRegion",
    implement: {
      library: "shadcn/ui",
      component: "ToggleGroup",
      source: "@web/components/ui/toggle-group",
      notes: "tools / resources / prompts / records，与 URL mcpTab 同步",
    },
  },
  ConnectionStatusBanner: {
    id: "ConnectionStatusBanner",
    role: "feedback",
    slot: "detail.body.top",
    anchorTo: "ServerDetailRegion",
    implement: {
      library: "shadcn/ui",
      component: "Alert",
      source: "@web/components/ui/alert",
      notes: "连接失败展示错误原因；未连接但有能力快照时标明「可能已过期」",
    },
  },
  ConfigSummaryCard: {
    id: "ConfigSummaryCard",
    role: "region",
    slot: "detail.body.summary",
    anchorTo: "ServerDetailRegion",
    implement: {
      library: "native",
      component: "ConfigSummary",
      source: "@web/features/mcp-servers/ServerDetail",
      notes: "连接前只读展示即将执行的命令/URL，并支持复制标准 mcpServers JSON",
    },
  },
  ToolsPanel: {
    id: "ToolsPanel",
    role: "region",
    slot: "detail.tab.tools",
    anchorTo: "ServerDetailRegion",
    implement: {
      library: "project",
      component: "ToolsPanel",
      source: "@web/features/mcp-servers/ToolsPanel",
    },
  },
  ResourcesPanel: {
    id: "ResourcesPanel",
    role: "region",
    slot: "detail.tab.resources",
    anchorTo: "ServerDetailRegion",
    implement: {
      library: "project",
      component: "ResourcesPanel",
      source: "@web/features/mcp-servers/ResourcesPanel",
    },
  },
  PromptsPanel: {
    id: "PromptsPanel",
    role: "region",
    slot: "detail.tab.prompts",
    anchorTo: "ServerDetailRegion",
    implement: {
      library: "project",
      component: "PromptsPanel",
      source: "@web/features/mcp-servers/PromptsPanel",
    },
  },
  CallRecordsPanel: {
    id: "CallRecordsPanel",
    role: "region",
    slot: "detail.tab.records",
    anchorTo: "ServerDetailRegion",
    implement: {
      library: "project",
      component: "CallRecords",
      source: "@web/features/mcp-servers/CallRecords",
      notes: "timeout-unknown 明确标成结果未知且不提供重试按钮",
    },
  },
  ServerLogsPanel: {
    id: "ServerLogsPanel",
    role: "region",
    slot: "detail.tab.records.bottom",
    anchorTo: "CallRecordsPanel",
    implement: {
      library: "project",
      component: "ServerLogs",
      source: "@web/features/mcp-servers/ServerLogs",
      notes: "仅 transport === 'stdio' 时显示子进程 stderr 尾部",
    },
  },
  ServerFormDialog: {
    id: "ServerFormDialog",
    role: "modal",
    slot: "global.modal",
    anchorTo: "AddServerButton",
    implement: {
      library: "project",
      component: "ServerFormDialog",
      source: "@web/features/mcp-servers/ServerFormDialog",
      notes: "新增支持标准 JSON 导入；保存只写配置，不自动启动进程",
    },
  },
  DeleteServerConfirmDialog: {
    id: "DeleteServerConfirmDialog",
    role: "modal",
    slot: "global.modal",
    anchorTo: "DeleteServerButton",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/components/ui/alert-dialog",
      notes: "明示只删配置与调用记录，不删外部资源或卸载程序",
    },
  },
  DestructiveToolConfirmDialog: {
    id: "DestructiveToolConfirmDialog",
    role: "modal",
    slot: "global.modal",
    anchorTo: "ToolsPanel",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/components/ui/alert-dialog",
      notes:
        "对 destructive 工具展示服务器名、工具名与最终参数，确认后带 acknowledgedRisk: true 提交",
    },
  },
}
