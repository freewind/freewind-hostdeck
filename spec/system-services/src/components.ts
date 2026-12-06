/**
 * 系统服务页面语义组件清单、布局槽位与 shadcn base-mira 落地映射（SSOT）。
 */

import type { ComponentSpec } from "../../_shared/component"

export type SystemServicesComponentId =
  | "PageHeaderRegion"
  | "ServicesCountText"
  | "RefreshServicesButton"
  | "StateFilterGroup"
  | "ScopeFilterGroup"
  | "KeywordSearchInput"
  | "SortBySelect"
  | "LoadErrorAlert"
  | "SkippedPlistAlert"
  | "ServiceWorkbenchList"
  | "ServiceInspectorSheet"
  | "InspectorHeaderActions"
  | "InspectorDuplicateLabelAlert"
  | "InspectorTabs"
  | "LogsStreamToggle"
  | "LogsRefreshButton"
  | "LogsCopyButton"
  | "LogsFilterInput"
  | "PlistCopyButton"
  | "ConfirmActionDialog"

export const SYSTEM_SERVICES_COMPONENTS: Readonly<
  Record<SystemServicesComponentId, ComponentSpec<SystemServicesComponentId>>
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
  ServicesCountText: {
    id: "ServicesCountText",
    role: "feedback",
    slot: "page.header.summary",
    anchorTo: "PageHeaderRegion",
    implement: {
      library: "native",
      component: "span",
      notes: "展示「显示 X / Y 个 launchd 服务」",
    },
  },
  RefreshServicesButton: {
    id: "RefreshServicesButton",
    role: "trigger",
    slot: "page.header.actions",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "列表拉取中（isFetching）禁用",
    },
  },
  StateFilterGroup: {
    id: "StateFilterGroup",
    role: "trigger",
    slot: "page.toolbar.filters",
    implement: {
      library: "shadcn/ui",
      component: "ToggleGroup",
      source: "@web/components/ui/toggle-group",
      notes: "全部 / 异常 / 运行中 / 已停止 / 已禁用，带各自统计计数",
    },
  },
  ScopeFilterGroup: {
    id: "ScopeFilterGroup",
    role: "trigger",
    slot: "page.toolbar.filters",
    implement: {
      library: "shadcn/ui",
      component: "ToggleGroup",
      source: "@web/components/ui/toggle-group",
      notes: "全部归属 / 我的服务 / 可操作 / 系统只读，带各自统计计数",
    },
  },
  KeywordSearchInput: {
    id: "KeywordSearchInput",
    role: "trigger",
    slot: "page.toolbar.search",
    implement: {
      library: "shadcn/ui",
      component: "Input",
      source: "@web/components/ui/input",
      notes: "搜索服务名、短名、命令、参数、路径与监听端口，非空显示清除按钮",
    },
  },
  SortBySelect: {
    id: "SortBySelect",
    role: "trigger",
    slot: "page.toolbar.sort",
    implement: {
      library: "shadcn/ui",
      component: "Select",
      source: "@web/components/ui/select",
      notes: "smart（推荐排序）/ name / state",
    },
  },
  LoadErrorAlert: {
    id: "LoadErrorAlert",
    role: "feedback",
    slot: "page.body.top",
    implement: {
      library: "shadcn/ui",
      component: "Alert",
      source: "@web/components/ui/alert",
    },
  },
  SkippedPlistAlert: {
    id: "SkippedPlistAlert",
    role: "feedback",
    slot: "page.body.top",
    implement: {
      library: "shadcn/ui",
      component: "Alert",
      source: "@web/components/ui/alert",
      notes: "展示读取过程中跳过的 plist 数量及前 3 条路径与原因",
    },
  },
  ServiceWorkbenchList: {
    id: "ServiceWorkbenchList",
    role: "region",
    slot: "page.body.main",
    implement: {
      library: "shadcn/ui",
      component: "Table | CardList",
      source: "@web/components/ui/table",
      notes:
        "桌面端（md+）渲染全宽信息表格，手机端（<md）渲染单列卡片；行内展示重复 Label 徽标与真实 plist 文件名",
    },
  },
  ServiceInspectorSheet: {
    id: "ServiceInspectorSheet",
    role: "modal",
    slot: "global.drawer",
    anchorTo: "ServiceWorkbenchList",
    implement: {
      library: "project",
      component: "ServiceDetailSheet",
      source:
        "@web/features/system-services/SystemServicesPage/ServiceDetailSheet.tsx",
      notes:
        "右侧排障抽屉（Sheet side=right），按 filePath 唯一绑定当前查看服务",
    },
  },
  InspectorHeaderActions: {
    id: "InspectorHeaderActions",
    role: "trigger",
    slot: "inspector.header.actions",
    anchorTo: "ServiceInspectorSheet",
    implement: {
      library: "shadcn/ui",
      component: "Button + DropdownMenu",
      source: "@web/components/ui/dropdown-menu",
      notes:
        "requiresRoot 仅提供 Finder 定位；用户域提供启动/加载、重启、停止、启用/禁用开机自启、重载与卸载",
    },
  },
  InspectorDuplicateLabelAlert: {
    id: "InspectorDuplicateLabelAlert",
    role: "feedback",
    slot: "inspector.header.notice",
    anchorTo: "ServiceInspectorSheet",
    implement: {
      library: "shadcn/ui",
      component: "Alert",
      source: "@web/components/ui/alert",
      notes:
        "同目录同 Label 数量 > 1 时提醒仅移除当前 plist 文件不误杀兄弟配置",
    },
  },
  InspectorTabs: {
    id: "InspectorTabs",
    role: "region",
    slot: "inspector.body",
    anchorTo: "ServiceInspectorSheet",
    implement: {
      library: "shadcn/ui",
      component: "Tabs",
      source: "@web/components/ui/tabs",
      notes: "overview（概览）/ logs（日志）/ plist（plist 原文）",
    },
  },
  LogsStreamToggle: {
    id: "LogsStreamToggle",
    role: "trigger",
    slot: "inspector.logs.toolbar",
    anchorTo: "InspectorTabs",
    implement: {
      library: "shadcn/ui",
      component: "ToggleGroup",
      source: "@web/components/ui/toggle-group",
      notes: "切换 stderr / stdout；默认优先 stderr（未配置则回落 stdout）",
    },
  },
  LogsRefreshButton: {
    id: "LogsRefreshButton",
    role: "trigger",
    slot: "inspector.logs.toolbar",
    anchorTo: "InspectorTabs",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
    },
  },
  LogsCopyButton: {
    id: "LogsCopyButton",
    role: "trigger",
    slot: "inspector.logs.toolbar",
    anchorTo: "InspectorTabs",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "过滤后内容为空时禁用",
    },
  },
  LogsFilterInput: {
    id: "LogsFilterInput",
    role: "trigger",
    slot: "inspector.logs.filter",
    anchorTo: "InspectorTabs",
    implement: {
      library: "shadcn/ui",
      component: "Input",
      source: "@web/components/ui/input",
      notes: "前端按行大小写不敏感过滤当前日志内容",
    },
  },
  PlistCopyButton: {
    id: "PlistCopyButton",
    role: "trigger",
    slot: "inspector.plist.toolbar",
    anchorTo: "InspectorTabs",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
    },
  },
  ConfirmActionDialog: {
    id: "ConfirmActionDialog",
    role: "modal",
    slot: "global.modal",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/components/ui/alert-dialog",
      notes:
        "stop/restart/unload/disable 二次确认；重复 Label 卸载时展示具体 plist 文件名并说明不停止运行中的同 Label 服务",
    },
  },
}
