/**
 * 进程管理页（Processes）语义组件清单、布局槽位与 shadcn base-mira 落地映射（SSOT）。
 */

import type { ComponentSpec } from "../../_shared/component"

export type ProcessesComponentId =
  | "PageHeaderRegion"
  | "ProcessSearchInput"
  | "ProcessScopeToggleGroup"
  | "AutoRefreshToggle"
  | "AiAssistantTrigger"
  | "ManualRefreshButton"
  | "ResourceSummaryBar"
  | "ResourcesCollapsibleTrigger"
  | "ResourcesCollapsiblePanel"
  | "ResourcesSkeletonGrid"
  | "ProcessOverviewCards"
  | "ProcessTable"
  | "ProcessSelectAllCheckbox"
  | "ProcessPortPopover"
  | "ProcessRowMenu"
  | "BatchActionBar"
  | "ProcessDetailSheet"
  | "TerminateConfirmDialog"

export const PROCESSES_COMPONENTS: Readonly<
  Record<ProcessesComponentId, ComponentSpec<ProcessesComponentId>>
> = {
  PageHeaderRegion: {
    id: "PageHeaderRegion",
    role: "region",
    slot: "page.header.top",
    implement: {
      library: "project",
      component: "PageHeader",
      source: "@web/components/PageHeader",
    },
  },
  ProcessSearchInput: {
    id: "ProcessSearchInput",
    role: "trigger",
    slot: "page.header.controls",
    implement: {
      library: "shadcn/ui",
      component: "InputGroup + InputGroupInput",
      source: "@web/components/ui/input-group",
      notes: "实时模糊匹配进程名、PID、用户、命令行与监听端口",
    },
  },
  ProcessScopeToggleGroup: {
    id: "ProcessScopeToggleGroup",
    role: "trigger",
    slot: "page.header.controls",
    implement: {
      library: "shadcn/ui",
      component: "ToggleGroup + ToggleGroupItem",
      source: "@web/components/ui/toggle-group",
      notes: "单选范围：全部 / 我的进程 / 系统进程 / 占用端口",
    },
  },
  AutoRefreshToggle: {
    id: "AutoRefreshToggle",
    role: "trigger",
    slot: "page.header.controls",
    implement: {
      library: "shadcn/ui",
      component: "Toggle",
      source: "@web/components/ui/toggle",
      notes: "切换 2 秒自动轮询开关（自动刷新 / 已暂停）",
    },
  },
  AiAssistantTrigger: {
    id: "AiAssistantTrigger",
    role: "trigger",
    slot: "page.header.controls",
    implement: {
      library: "project",
      component: "AiAssistantButton",
      source: "@web/features/ai-assistant/AiAssistantButton",
      notes: "仅传递 PID、名称与资源占用摘要，脱敏不传命令行与可执行文件路径",
    },
  },
  ManualRefreshButton: {
    id: "ManualRefreshButton",
    role: "trigger",
    slot: "page.header.controls",
    implement: {
      library: "shadcn/ui",
      component: "Button",
      source: "@web/components/ui/button",
      notes: "立即触发一次重新采样",
    },
  },
  ResourceSummaryBar: {
    id: "ResourceSummaryBar",
    role: "feedback",
    slot: "page.header.summary",
    implement: {
      library: "project",
      component: "ResourceSummary",
      source: "@web/features/processes/ProcessesPage/ProcessesPage",
      notes: "固定区单行摘要：CPU、内存、磁盘、网络与采样状态/错误信息",
    },
  },
  ResourcesCollapsibleTrigger: {
    id: "ResourcesCollapsibleTrigger",
    role: "trigger",
    slot: "page.header.summary",
    anchorTo: "ResourceSummaryBar",
    implement: {
      library: "shadcn/ui",
      component: "CollapsibleTrigger + Button",
      source: "@web/components/ui/collapsible",
      notes: "按需展开或收起完整资源详情卡片（默认收起）",
    },
  },
  ResourcesCollapsiblePanel: {
    id: "ResourcesCollapsiblePanel",
    role: "region",
    slot: "page.body.resources",
    anchorTo: "ResourcesCollapsibleTrigger",
    implement: {
      library: "shadcn/ui",
      component: "CollapsibleContent",
      source: "@web/components/ui/collapsible",
      notes: "置于列表滚动容器顶部，随进程列表一起滚动",
    },
  },
  ResourcesSkeletonGrid: {
    id: "ResourcesSkeletonGrid",
    role: "feedback",
    slot: "page.body.resources",
    anchorTo: "ResourcesCollapsiblePanel",
    implement: {
      library: "shadcn/ui",
      component: "Skeleton",
      source: "@web/components/ui/skeleton",
      notes: "展开资源详情且 overview 尚未到达时展示 4 张骨架卡",
    },
  },
  ProcessOverviewCards: {
    id: "ProcessOverviewCards",
    role: "region",
    slot: "page.body.resources",
    anchorTo: "ResourcesCollapsiblePanel",
    implement: {
      library: "project",
      component: "ProcessOverviewCards",
      source: "@web/features/processes/ProcessesPage/ProcessOverviewCards",
      notes: "CPU / 内存 / 磁盘 / 网络四张概览卡",
    },
  },
  ProcessTable: {
    id: "ProcessTable",
    role: "region",
    slot: "page.body.table",
    implement: {
      library: "shadcn/ui",
      component: "Table + Badge + Progress + Empty",
      source: "@web/components/ui/table",
      notes:
        "支持 6 列排序与窄屏副标题摘要；点击行打开详情抽屉，筛选无结果时展示 Empty",
    },
  },
  ProcessSelectAllCheckbox: {
    id: "ProcessSelectAllCheckbox",
    role: "trigger",
    slot: "page.body.table.header",
    anchorTo: "ProcessTable",
    implement: {
      library: "shadcn/ui",
      component: "Checkbox",
      source: "@web/components/ui/checkbox",
      notes: "全选或清空当前可见过滤行 PID",
    },
  },
  ProcessPortPopover: {
    id: "ProcessPortPopover",
    role: "popover",
    slot: "page.body.table.row",
    anchorTo: "ProcessTable",
    implement: {
      library: "shadcn/ui",
      component: "Popover",
      source: "@web/components/ui/popover",
      notes: "多端口进程表格列仅展示首端口与 +N，点击展开全部监听端口",
    },
  },
  ProcessRowMenu: {
    id: "ProcessRowMenu",
    role: "popover",
    slot: "page.body.table.row.actions",
    anchorTo: "ProcessTable",
    implement: {
      library: "shadcn/ui",
      component: "DropdownMenu",
      source: "@web/components/ui/dropdown-menu",
      notes: "提供查看详情、复制 PID、结束进程（SIGTERM）、强制结束（SIGKILL）",
    },
  },
  BatchActionBar: {
    id: "BatchActionBar",
    role: "region",
    slot: "page.footer.batch",
    implement: {
      library: "native",
      component: "div + Button",
      source: "@web/components/ui/button",
      notes:
        "仅当已勾选存活进程数 > 0 时展示，汇总 CPU/内存并提供批量结束、强制结束与取消选择",
    },
  },
  ProcessDetailSheet: {
    id: "ProcessDetailSheet",
    role: "modal",
    slot: "global.sheet",
    implement: {
      library: "shadcn/ui",
      component: "Sheet + ScrollArea + Item + Progress",
      source: "@web/components/ui/sheet",
      notes:
        "展示资源占用、命令行、可执行文件、端口、父进程与子进程导航，接入 history overlay",
    },
  },
  TerminateConfirmDialog: {
    id: "TerminateConfirmDialog",
    role: "modal",
    slot: "global.modal",
    implement: {
      library: "shadcn/ui",
      component: "AlertDialog",
      source: "@web/components/ui/alert-dialog",
      notes:
        "危险动作二次确认：标明 SIGTERM/SIGKILL 影响与完整目标 PID 列表，提交期间防重入",
    },
  },
}
