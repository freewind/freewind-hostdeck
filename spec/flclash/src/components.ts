/**
 * FlClash 页面语义组件清单、布局槽位与 shadcn base-mira 落地映射（SSOT）。
 *
 * 状态机与 deriveView 只依赖 SemanticComponentId，不绑定 React 或 UI 库实现。
 */

export type SemanticComponentId =
  | "PageHeaderRegion"
  | "StatusNoticeBanner"
  | "RefreshButton"
  | "PrimaryTabNav"
  | "StatusCardsGrid"
  | "ModeSwitchControl"
  | "ExitChainCard"
  | "StatusSubTabSwitch"
  | "ProxyGroupsTable"
  | "ConnectionsPanel"
  | "CloseAllConnectionsButton"
  | "ProvidersPanel"
  | "RuleSetsSidebar"
  | "RuleSetEditorCard"
  | "SaveRuleSetButton"
  | "ExportReuseButton"
  | "ImportRulesButton"
  | "EffectiveRoutingPanel"
  | "GeoDatabasesPanel"
  | "ConfigInspectPanel"
  | "CloseConnectionConfirmModal"
  | "CloseAllConnectionsConfirmModal"
  | "DeleteRuleSetConfirmModal"
  | "ProfileFileDialog"
  | "ExportReuseDialog"
  | "ImportRulesDialog"

export type ComponentSpec = {
  readonly id: SemanticComponentId
  readonly role: "region" | "trigger" | "popover" | "modal" | "feedback"
  readonly slot: string
  readonly anchorTo?: SemanticComponentId
  readonly implement?: {
    readonly library: string
    readonly component: string
    readonly source?: string
    readonly notes?: string
  }
}

export const FLCLASH_COMPONENTS: Readonly<
  Record<SemanticComponentId, ComponentSpec>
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
  StatusNoticeBanner: {
    id: "StatusNoticeBanner",
    role: "feedback",
    slot: "page.header.status",
    implement: {
      library: "native",
      component: "span[role=status]",
      notes: "展示控制器关闭/鉴权失败/不可用提示，不掩盖过期数据",
    },
  },
  RefreshButton: {
    id: "RefreshButton",
    role: "trigger",
    slot: "page.header.right",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
    },
  },
  PrimaryTabNav: {
    id: "PrimaryTabNav",
    role: "trigger",
    slot: "page.header.bottom",
    implement: {
      library: "shadcn/ui",
      component: "ToggleGroup",
      source: "@web/components/ui/toggle-group",
      notes:
        "5 个顶级分区：状态 / 订阅源 / 规则集 / 生效分流 / 规则库与配置，与 URL flclashTab 同步",
    },
  },
  StatusCardsGrid: {
    id: "StatusCardsGrid",
    role: "region",
    slot: "tab.status.top",
    implement: {
      library: "shadcn/ui",
      component: "Card",
      source: "@web/components/ui/card",
    },
  },
  ModeSwitchControl: {
    id: "ModeSwitchControl",
    role: "trigger",
    slot: "tab.status.modeCard",
    implement: {
      library: "shadcn/ui",
      component: "ToggleGroup",
      source: "@web/components/ui/toggle-group",
      notes: "热切换 rule / global / direct，提交中禁用防重复触发",
    },
  },
  ExitChainCard: {
    id: "ExitChainCard",
    role: "region",
    slot: "tab.status.overview",
    implement: {
      library: "shadcn/ui",
      component: "Card",
      source: "@web/components/ui/card",
    },
  },
  StatusSubTabSwitch: {
    id: "StatusSubTabSwitch",
    role: "trigger",
    slot: "tab.status.body.tabs",
    implement: {
      library: "shadcn/ui",
      component: "Tabs",
      source: "@web/components/ui/tabs",
    },
  },
  ProxyGroupsTable: {
    id: "ProxyGroupsTable",
    role: "region",
    slot: "tab.status.body.proxies",
    implement: {
      library: "shadcn/ui",
      component: "Table",
      source: "@web/components/ui/table",
      notes: "支持展开成员、Selector 组点选切节点、单节点与整组测速",
    },
  },
  ConnectionsPanel: {
    id: "ConnectionsPanel",
    role: "region",
    slot: "tab.status.body.connections",
    implement: {
      library: "shadcn/ui",
      component: "Collapsible",
      source: "@web/components/ui/collapsible",
      notes: "支持按目标/进程/规则过滤及单条断开",
    },
  },
  CloseAllConnectionsButton: {
    id: "CloseAllConnectionsButton",
    role: "trigger",
    slot: "tab.status.body.connections.header",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "危险动作入口：点击仅打开确认窗，绝不直接断开",
    },
  },
  ProvidersPanel: {
    id: "ProvidersPanel",
    role: "region",
    slot: "tab.providers.main",
    implement: {
      library: "shadcn/ui",
      component: "Collapsible + Table",
      source: "@web/components/ui/collapsible",
    },
  },
  RuleSetsSidebar: {
    id: "RuleSetsSidebar",
    role: "region",
    slot: "tab.ruleSets.list",
    implement: {
      library: "shadcn/ui",
      component: "Card + Button",
      source: "@web/components/ui/card",
    },
  },
  RuleSetEditorCard: {
    id: "RuleSetEditorCard",
    role: "region",
    slot: "tab.ruleSets.editor",
    implement: {
      library: "shadcn/ui",
      component: "Card + Table + Combobox",
      source: "@web/components/ui/combobox",
    },
  },
  SaveRuleSetButton: {
    id: "SaveRuleSetButton",
    role: "trigger",
    slot: "tab.ruleSets.editor.footer",
    implement: {
      library: "project",
      component: "ActionButton",
      source: "@web/components/ActionButton",
    },
  },
  ExportReuseButton: {
    id: "ExportReuseButton",
    role: "trigger",
    slot: "tab.ruleSets.toolbar",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
    },
  },
  ImportRulesButton: {
    id: "ImportRulesButton",
    role: "trigger",
    slot: "tab.ruleSets.toolbar",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
    },
  },
  EffectiveRoutingPanel: {
    id: "EffectiveRoutingPanel",
    role: "region",
    slot: "tab.routing.main",
    implement: {
      library: "shadcn/ui",
      component: "Tabs + Table",
      source: "@web/components/ui/tabs",
    },
  },
  GeoDatabasesPanel: {
    id: "GeoDatabasesPanel",
    role: "region",
    slot: "tab.resources.geo",
    implement: {
      library: "shadcn/ui",
      component: "Tabs",
      source: "@web/components/ui/tabs",
    },
  },
  ConfigInspectPanel: {
    id: "ConfigInspectPanel",
    role: "region",
    slot: "tab.resources.config",
    implement: {
      library: "shadcn/ui",
      component: "Tabs",
      source: "@web/components/ui/tabs",
    },
  },
  CloseConnectionConfirmModal: {
    id: "CloseConnectionConfirmModal",
    role: "modal",
    slot: "global.modal",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/components/ui/alert-dialog",
      notes: "显示目标地址与进程，提交中禁止 Esc/遮罩关闭",
    },
  },
  CloseAllConnectionsConfirmModal: {
    id: "CloseAllConnectionsConfirmModal",
    role: "modal",
    slot: "global.modal",
    anchorTo: "CloseAllConnectionsButton",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/components/ui/alert-dialog",
      notes: "显示当前活动连接总数与断流影响，动作化确认文案",
    },
  },
  DeleteRuleSetConfirmModal: {
    id: "DeleteRuleSetConfirmModal",
    role: "modal",
    slot: "global.modal",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/components/ui/alert-dialog",
      notes: "删除规则集及其导出 YAML 文件前二次确认",
    },
  },
  ProfileFileDialog: {
    id: "ProfileFileDialog",
    role: "modal",
    slot: "global.dialog",
    implement: {
      library: "shadcn/ui",
      component: "Dialog",
      source: "@web/components/ui/dialog",
    },
  },
  ExportReuseDialog: {
    id: "ExportReuseDialog",
    role: "modal",
    slot: "global.dialog",
    anchorTo: "ExportReuseButton",
    implement: {
      library: "shadcn/ui",
      component: "Dialog",
      source: "@web/components/ui/dialog",
      notes:
        "勾选规则集并指定出口映射，实时生成 FlClash 覆写脚本与 rule-providers YAML",
    },
  },
  ImportRulesDialog: {
    id: "ImportRulesDialog",
    role: "modal",
    slot: "global.dialog",
    anchorTo: "ImportRulesButton",
    implement: {
      library: "shadcn/ui",
      component: "Dialog",
      source: "@web/components/ui/dialog",
      notes:
        "支持从运行时 config.yaml（按出口组筛选）或历史 clash_merge_config 一键导入",
    },
  },
}
