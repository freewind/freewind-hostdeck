/**
 * 端口管理页（Ports）语义组件清单、布局槽位与 shadcn base-mira 落地映射（SSOT）。
 */

import type { ComponentSpec } from "../../_shared/component"

export type PortsComponentId =
  | "PageHeaderRegion"
  | "ViewSelectControl"
  | "SearchInput"
  | "AutoRefreshCheckbox"
  | "RefreshButton"
  | "SummaryStatsBar"
  | "QuickViewsSidebar"
  | "FilterBarRegion"
  | "MobileFilterCollapseTrigger"
  | "MobileFilterSummaryText"
  | "ProtocolFilterGroup"
  | "ScopeFilterGroup"
  | "ExposureFilterGroup"
  | "PortTableRegion"
  | "PortEmptyState"
  | "PortGroupTable"
  | "PortBindingDetailList"
  | "PageFooterRegion"
  | "KillConfirmDialog"

export const PORTS_COMPONENTS: Readonly<
  Record<PortsComponentId, ComponentSpec<PortsComponentId>>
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
  ViewSelectControl: {
    id: "ViewSelectControl",
    role: "trigger",
    slot: "page.header.right",
    implement: {
      library: "shadcn/ui",
      component: "Select",
      source: "@web/components/ui/select",
      notes: "仅非桌面端（< 768px）显示，替代桌面左栏快捷视图",
    },
  },
  SearchInput: {
    id: "SearchInput",
    role: "trigger",
    slot: "page.header.right",
    implement: {
      library: "shadcn/ui",
      component: "Input",
      source: "@web/components/ui/input",
      notes: "按端口、常见用途、进程名、命令或工作目录关键词过滤",
    },
  },
  AutoRefreshCheckbox: {
    id: "AutoRefreshCheckbox",
    role: "trigger",
    slot: "page.header.right",
    implement: {
      library: "shadcn/ui",
      component: "Checkbox",
      source: "@web/components/ui/checkbox",
      notes: "控制 5 秒轮询开关（portsPollMs）",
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
      notes: "失效 portKeys.bindings 立即重采并提示「端口列表已更新」",
    },
  },
  SummaryStatsBar: {
    id: "SummaryStatsBar",
    role: "region",
    slot: "page.header.summary",
    implement: {
      library: "native",
      component: "div + StatItem",
      notes: "展示监听端口、已建立连接、对外暴露、涉及进程四项汇总计数",
    },
  },
  QuickViewsSidebar: {
    id: "QuickViewsSidebar",
    role: "region",
    slot: "page.body.left",
    implement: {
      library: "custom",
      component: "PortQuickViews",
      source: "@web/features/ports/PortsPage/PortQuickViews.tsx",
      notes: "仅桌面端（>= 768px）显示 9 个快捷视图及其动态计数",
    },
  },
  FilterBarRegion: {
    id: "FilterBarRegion",
    role: "region",
    slot: "page.body.right.top",
    implement: {
      library: "custom",
      component: "PortFilterBar",
      source: "@web/features/ports/PortsPage/PortFilterBar.tsx",
      notes: "桌面端平铺展示，移动端收入 Collapsible 折叠条",
    },
  },
  MobileFilterCollapseTrigger: {
    id: "MobileFilterCollapseTrigger",
    role: "trigger",
    slot: "filter.mobile.header",
    anchorTo: "FilterBarRegion",
    implement: {
      library: "shadcn/ui",
      component: "CollapsibleTrigger + Button",
      source: "@web/components/ui/collapsible",
    },
  },
  MobileFilterSummaryText: {
    id: "MobileFilterSummaryText",
    role: "feedback",
    slot: "filter.mobile.header",
    anchorTo: "FilterBarRegion",
    implement: {
      library: "native",
      component: "span",
      notes: "折叠态显示非「全部」筛选摘要或「未设置筛选条件」",
    },
  },
  ProtocolFilterGroup: {
    id: "ProtocolFilterGroup",
    role: "trigger",
    slot: "filter.groups",
    anchorTo: "FilterBarRegion",
    implement: {
      library: "shadcn/ui",
      component: "ToggleGroup",
      source: "@web/components/ui/toggle-group",
    },
  },
  ScopeFilterGroup: {
    id: "ScopeFilterGroup",
    role: "trigger",
    slot: "filter.groups",
    anchorTo: "FilterBarRegion",
    implement: {
      library: "shadcn/ui",
      component: "ToggleGroup",
      source: "@web/components/ui/toggle-group",
    },
  },
  ExposureFilterGroup: {
    id: "ExposureFilterGroup",
    role: "trigger",
    slot: "filter.groups",
    anchorTo: "FilterBarRegion",
    implement: {
      library: "shadcn/ui",
      component: "ToggleGroup",
      source: "@web/components/ui/toggle-group",
    },
  },
  PortTableRegion: {
    id: "PortTableRegion",
    role: "region",
    slot: "page.body.right.main",
    implement: {
      library: "shadcn/ui",
      component: "ScrollArea",
      source: "@web/components/ui/scroll-area",
    },
  },
  PortEmptyState: {
    id: "PortEmptyState",
    role: "feedback",
    slot: "page.body.right.empty",
    anchorTo: "PortTableRegion",
    implement: {
      library: "shadcn/ui",
      component: "Empty",
      source: "@web/components/ui/empty",
    },
  },
  PortGroupTable: {
    id: "PortGroupTable",
    role: "region",
    slot: "page.body.right.table",
    anchorTo: "PortTableRegion",
    implement: {
      library: "shadcn/ui",
      component: "Table + Badge + Tooltip + DropdownMenu",
      source: "@web/components/ui/table",
      notes:
        "按端口聚合行，操作列 sticky right-0；支持按端口/常见用途/PID数排序",
    },
  },
  PortBindingDetailList: {
    id: "PortBindingDetailList",
    role: "region",
    slot: "table.row.expanded",
    anchorTo: "PortGroupTable",
    implement: {
      library: "shadcn/ui",
      component: "ItemGroup + Item",
      source: "@web/components/ui/item",
      notes:
        "展开行展示每条套接字协议、族、对端地址、启动者、启动时间、目录与命令",
    },
  },
  PageFooterRegion: {
    id: "PageFooterRegion",
    role: "region",
    slot: "page.footer",
    implement: {
      library: "native",
      component: "footer",
      notes: "展示当前视图、端口/套接字总数、自动刷新状态与上次更新时钟",
    },
  },
  KillConfirmDialog: {
    id: "KillConfirmDialog",
    role: "modal",
    slot: "global.modal",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog + ActionButton",
      source: "@web/components/ui/alert-dialog",
      notes:
        "接入 useDialogSubmit 与 useHistoryOverlay，提交失败保留弹窗上下文",
    },
  },
}
