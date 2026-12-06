/**
 * 流量监控页（Traffic）语义组件清单、布局槽位与 shadcn base-mira 落地映射（SSOT）。
 */

import type { ComponentSpec } from "../../_shared/component"

export type TrafficComponentId =
  | "PageHeaderRegion"
  | "SnapshotDrawerTrigger"
  | "SnapshotDrawerSheet"
  | "AiAssistantTrigger"
  | "IgnoreProxyCheckbox"
  | "RefreshButton"
  | "RateSummaryBar"
  | "SnapshotSidebar"
  | "SaveSnapshotButton"
  | "SelectionActionBar"
  | "MergeSelectedButton"
  | "DeleteSelectedButton"
  | "ExitSelectionButton"
  | "SnapshotListGroup"
  | "SnapshotEmptyState"
  | "ProcessTableRegion"
  | "ProcessTableEmpty"
  | "ProcessDetailTable"
  | "PageFooterRegion"
  | "ConfirmActionDialog"

export const TRAFFIC_COMPONENTS: Readonly<
  Record<TrafficComponentId, ComponentSpec<TrafficComponentId>>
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
  SnapshotDrawerTrigger: {
    id: "SnapshotDrawerTrigger",
    role: "trigger",
    slot: "page.header.right",
    implement: {
      library: "shadcn/ui",
      component: "SheetTrigger + Button",
      source: "@web/components/ui/sheet",
      notes: "仅非桌面端（< 768px）显示，打开左侧快照列表抽屉",
    },
  },
  SnapshotDrawerSheet: {
    id: "SnapshotDrawerSheet",
    role: "modal",
    slot: "global.drawer",
    anchorTo: "SnapshotDrawerTrigger",
    implement: {
      library: "shadcn/ui",
      component: "Sheet (side=left)",
      source: "@web/components/ui/sheet",
      notes: "接入 useHistoryOverlay，桌面端自动隐藏左侧固定栏的抽屉替代品",
    },
  },
  AiAssistantTrigger: {
    id: "AiAssistantTrigger",
    role: "trigger",
    slot: "page.header.right",
    implement: {
      library: "project",
      component: "AiAssistantButton",
      source: "@web/features/ai-assistant/AiAssistantButton",
      notes: "groupsFailed 或 groupsLoading 时不把 0 当成真实流量发送",
    },
  },
  IgnoreProxyCheckbox: {
    id: "IgnoreProxyCheckbox",
    role: "trigger",
    slot: "page.header.right",
    implement: {
      library: "native",
      component: "input[type=checkbox]",
      notes: "默认勾选，过滤 FlClash / Clash / mihomo 等代理进程组",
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
      notes: "失效 ['traffic'] 查询缓存并触发 toast 提示",
    },
  },
  RateSummaryBar: {
    id: "RateSummaryBar",
    role: "region",
    slot: "page.header.summary",
    implement: {
      library: "native",
      component: "div + Metric",
      notes: "展示实时下载/上传速率、当前范围累计与范围文案",
    },
  },
  SnapshotSidebar: {
    id: "SnapshotSidebar",
    role: "region",
    slot: "page.body.left",
    implement: {
      library: "custom",
      component: "SnapshotList",
      source: "@web/features/traffic/TrafficPage/SnapshotList.tsx",
      notes: "桌面端常驻左栏（md:w-72），手机端承载于 SnapshotDrawerSheet 内",
    },
  },
  SaveSnapshotButton: {
    id: "SaveSnapshotButton",
    role: "trigger",
    slot: "snapshot.header.right",
    anchorTo: "SnapshotSidebar",
    implement: {
      library: "project",
      component: "ActionButton",
      source: "@web/components/ActionButton",
      notes: "多选模式下隐藏；任一快照写任务运行中禁用",
    },
  },
  SelectionActionBar: {
    id: "SelectionActionBar",
    role: "region",
    slot: "snapshot.subheader",
    anchorTo: "SnapshotSidebar",
    implement: {
      library: "shadcn/ui",
      component: "ButtonGroup",
      source: "@web/components/ui/button-group",
      notes: "仅 selectionMode=true 时显示合并/删除/完成操作栏",
    },
  },
  MergeSelectedButton: {
    id: "MergeSelectedButton",
    role: "trigger",
    slot: "snapshot.subheader.actions",
    anchorTo: "SelectionActionBar",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "至少选中 2 份快照且无快照写锁时可用，点击弹出合并确认弹窗",
    },
  },
  DeleteSelectedButton: {
    id: "DeleteSelectedButton",
    role: "trigger",
    slot: "snapshot.subheader.actions",
    anchorTo: "SelectionActionBar",
    implement: {
      library: "project",
      component: "ActionButton",
      source: "@web/components/ActionButton",
      notes: "点击弹出批量删除确认弹窗，snapshotWriteBusy 时不可重复提交",
    },
  },
  ExitSelectionButton: {
    id: "ExitSelectionButton",
    role: "trigger",
    slot: "snapshot.subheader.actions",
    anchorTo: "SelectionActionBar",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
    },
  },
  SnapshotListGroup: {
    id: "SnapshotListGroup",
    role: "region",
    slot: "snapshot.body",
    anchorTo: "SnapshotSidebar",
    implement: {
      library: "shadcn/ui",
      component: "ScrollArea + ItemGroup + ContextMenu + DropdownMenu",
      source: "@web/components/ui/item",
      notes: "首项固定为实时项，其后按保存时间倒序展示快照",
    },
  },
  SnapshotEmptyState: {
    id: "SnapshotEmptyState",
    role: "feedback",
    slot: "snapshot.body.empty",
    anchorTo: "SnapshotListGroup",
    implement: {
      library: "shadcn/ui",
      component: "Empty",
      source: "@web/components/ui/empty",
    },
  },
  ProcessTableRegion: {
    id: "ProcessTableRegion",
    role: "region",
    slot: "page.body.right",
    implement: {
      library: "shadcn/ui",
      component: "ScrollArea",
      source: "@web/components/ui/scroll-area",
      notes: "切换查看对象（resetKey 变化）时重置滚动容器回顶部",
    },
  },
  ProcessTableEmpty: {
    id: "ProcessTableEmpty",
    role: "feedback",
    slot: "page.body.right.empty",
    anchorTo: "ProcessTableRegion",
    implement: {
      library: "shadcn/ui",
      component: "Empty",
      source: "@web/components/ui/empty",
      notes: "读取失败优先显示失败态，不把 0 当成无流量",
    },
  },
  ProcessDetailTable: {
    id: "ProcessDetailTable",
    role: "region",
    slot: "page.body.right.table",
    anchorTo: "ProcessTableRegion",
    implement: {
      library: "shadcn/ui",
      component: "Table + Badge + Tooltip + DropdownMenu",
      source: "@web/components/ui/table",
      notes: "两级结构（进程组/脚本子行），支持按进程名/入/出/总计排序",
    },
  },
  PageFooterRegion: {
    id: "PageFooterRegion",
    role: "region",
    slot: "page.footer",
    implement: {
      library: "native",
      component: "footer",
      notes: "展示进程数、隐藏代理进程数与采样/明细双频率说明",
    },
  },
  ConfirmActionDialog: {
    id: "ConfirmActionDialog",
    role: "modal",
    slot: "global.modal",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog + ActionButton",
      source: "@web/components/ui/alert-dialog",
      notes: "统一承载删除快照、批量删除、合并快照与结束进程的二次确认",
    },
  },
}
