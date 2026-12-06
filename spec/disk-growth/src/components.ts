/**
 * 磁盘增长页面语义组件清单、布局槽位与 shadcn base-mira 落地映射（SSOT）。
 *
 * 对应源码：`src/web/features/disk-growth/*`
 */

import type { ComponentSpec } from "../../_shared/component"

export type DiskGrowthComponentId =
  | "PageHeaderRegion"
  | "ViewModeSwitch"
  | "GlobalSearchInput"
  | "MobileSnapshotDrawerTrigger"
  | "MobileSnapshotDrawer"
  | "DesktopSnapshotSidebar"
  | "MoreActionsMenu"
  | "TriggerScanButton"
  | "RangeSummaryBar"
  | "ScanProgressBanner"
  | "MultiSelectToolbar"
  | "GrowthTreeTable"
  | "SearchResultTableRegion"
  | "IcicleChartPanel"
  | "DeleteSnapshotConfirmModal"
  | "MergeSnapshotsConfirmModal"
  | "TrashEntryConfirmModal"

export const DISK_GROWTH_COMPONENTS: Readonly<
  Record<DiskGrowthComponentId, ComponentSpec<DiskGrowthComponentId>>
> = {
  PageHeaderRegion: {
    id: "PageHeaderRegion",
    role: "region",
    slot: "page.header.left",
    implement: {
      library: "project",
      component: "PageHeader",
      source: "@web/components/PageHeader",
    },
  },
  ViewModeSwitch: {
    id: "ViewModeSwitch",
    role: "trigger",
    slot: "page.header.center",
    implement: {
      library: "shadcn/ui",
      component: "ToggleGroup",
      source: "@web/components/ui/toggle-group",
      notes: "看增长 / 看大小 / 分布图；切换时联动重置默认排序列",
    },
  },
  GlobalSearchInput: {
    id: "GlobalSearchInput",
    role: "region",
    slot: "page.header.search",
    implement: {
      library: "shadcn/ui",
      component: "Input",
      source: "@web/components/ui/input",
      notes: "在树形视图切到平铺搜索结果表；在分布图高亮匹配块",
    },
  },
  MobileSnapshotDrawerTrigger: {
    id: "MobileSnapshotDrawerTrigger",
    role: "trigger",
    slot: "page.header.right",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "仅窄屏可见，打开左侧快照抽屉",
    },
  },
  MobileSnapshotDrawer: {
    id: "MobileSnapshotDrawer",
    role: "modal",
    slot: "global.sheet.left",
    anchorTo: "MobileSnapshotDrawerTrigger",
    implement: {
      library: "shadcn/ui",
      component: "Sheet",
      source: "@web/components/ui/sheet",
      notes: "仅移动端挂载，接入 useHistoryOverlay 返回管理",
    },
  },
  DesktopSnapshotSidebar: {
    id: "DesktopSnapshotSidebar",
    role: "region",
    slot: "page.body.left",
    implement: {
      library: "project",
      component: "SnapshotSidebar",
      source: "@web/features/disk-growth/DiskGrowthPage/snapshot-sidebar",
      notes: "仅桌面端常驻渲染，展示快照列表、单选/连续区间多选、合并与删除",
    },
  },
  MoreActionsMenu: {
    id: "MoreActionsMenu",
    role: "popover",
    slot: "page.header.right",
    implement: {
      library: "shadcn/ui",
      component: "DropdownMenu",
      source: "@web/components/ui/dropdown-menu",
      notes: "收拢「全部收起」等次要操作",
    },
  },
  TriggerScanButton: {
    id: "TriggerScanButton",
    role: "trigger",
    slot: "page.header.right",
    implement: {
      library: "project",
      component: "ActionButton",
      source: "@web/components/ActionButton",
      notes: "触发手动对比扫描（不写库）；执行中显示「对比中…」并禁用",
    },
  },
  RangeSummaryBar: {
    id: "RangeSummaryBar",
    role: "feedback",
    slot: "page.header.bottom",
    implement: {
      library: "native",
      component: "div",
      notes: "显示当前区间份数与时间跨度天数",
    },
  },
  ScanProgressBanner: {
    id: "ScanProgressBanner",
    role: "feedback",
    slot: "page.header.progress",
    implement: {
      library: "native",
      component: "div",
      notes: "有活跃扫描任务时展示一句话真实进度，不伪造百分比",
    },
  },
  MultiSelectToolbar: {
    id: "MultiSelectToolbar",
    role: "region",
    slot: "sidebar.top",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/features/disk-growth/DiskGrowthPage/snapshot-sidebar",
      notes: "多选模式激活时显示已选数量、「合并所选」（<2 时禁用）与「退出」",
    },
  },
  GrowthTreeTable: {
    id: "GrowthTreeTable",
    role: "region",
    slot: "page.body.main",
    implement: {
      library: "project",
      component: "Table + TreeBranch",
      source: "@web/features/disk-growth/DiskGrowthPage/tree-branch",
      notes:
        "非分布图且非搜索态展示；支持按名称/大小/增长排序与递归展开（已折叠目录不可展开）",
    },
  },
  SearchResultTableRegion: {
    id: "SearchResultTableRegion",
    role: "region",
    slot: "page.body.main",
    anchorTo: "GlobalSearchInput",
    implement: {
      library: "project",
      component: "SearchResultTable",
      source: "@web/features/disk-growth/DiskGrowthPage/search-result-table",
      notes: "非分布图且关键词非空时展示平铺命中表，行不再展开",
    },
  },
  IcicleChartPanel: {
    id: "IcicleChartPanel",
    role: "region",
    slot: "page.body.main",
    implement: {
      library: "project",
      component: "IcicleChart",
      source: "@web/features/disk-growth/IcicleChart/IcicleChart",
      notes: "view === icicle 时展示 SVG 分布图、聚焦栈返回上层与关键词高亮",
    },
  },
  DeleteSnapshotConfirmModal: {
    id: "DeleteSnapshotConfirmModal",
    role: "modal",
    slot: "global.modal",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/components/ui/alert-dialog",
      notes: "删除单份快照前确认；扫描或删除进行中禁用确认按钮",
    },
  },
  MergeSnapshotsConfirmModal: {
    id: "MergeSnapshotsConfirmModal",
    role: "modal",
    slot: "global.modal",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/components/ui/alert-dialog",
      notes: "合并连续区间快照：保留最新一份，删除其余份数",
    },
  },
  TrashEntryConfirmModal: {
    id: "TrashEntryConfirmModal",
    role: "modal",
    slot: "global.modal",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/components/ui/alert-dialog",
      notes: "将文件/目录移入系统废纸篓前显示完整路径并确认",
    },
  },
}
