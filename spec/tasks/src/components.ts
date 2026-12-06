/**
 * Tasks 模块语义组件清单、布局槽位与真实 UI 落地映射（SSOT）。
 *
 * 状态机与 deriveTasksView 仅依赖 TasksComponentId，不耦合 React 或 UI 库。
 */

import type { ComponentSpec } from "../../_shared/component"

export type TasksComponentId =
  | "TaskCenterTriggerButton"
  | "ActiveTasksCountBadge"
  | "TaskCenterSheet"
  | "OfflinePauseBanner"
  | "UnresolvedRecoveryBanner"
  | "VerifyRecoveryButton"
  | "TaskListLoadingSkeleton"
  | "TaskListErrorBanner"
  | "TaskListEmptyState"
  | "TaskCardsList"
  | "TaskCardProgressBar"
  | "TaskCardElapsedRow"
  | "TaskCardResultSection"
  | "TaskCardUnknownNotice"
  | "TaskActionGuardSlot"

export const TASKS_COMPONENTS: Readonly<
  Record<TasksComponentId, ComponentSpec<TasksComponentId>>
> = {
  TaskCenterTriggerButton: {
    id: "TaskCenterTriggerButton",
    role: "trigger",
    slot: "app.header.right",
    implement: {
      library: "shadcn/ui",
      component: "SheetTrigger + Button (variant=outline, size=sm)",
      source: "@web/components/ui/sheet",
      notes: "aria-label=「任务，进行中 N 个」，仅 authenticated=true 挂载",
    },
  },
  ActiveTasksCountBadge: {
    id: "ActiveTasksCountBadge",
    role: "feedback",
    slot: "app.header.right.trigger",
    anchorTo: "TaskCenterTriggerButton",
    implement: {
      library: "shadcn/ui",
      component: "Badge (variant=secondary)",
      source: "@web/components/ui/badge",
      notes: "仅进行中任务数 > 0 时显示",
    },
  },
  TaskCenterSheet: {
    id: "TaskCenterSheet",
    role: "modal",
    slot: "global.sheet",
    anchorTo: "TaskCenterTriggerButton",
    implement: {
      library: "shadcn/ui",
      component: "Sheet + SheetContent (side=right)",
      source: "@web/components/ui/sheet",
      notes:
        "接入 useHistoryOverlay 支持手机返回关闭；关闭只隐藏界面，不取消任务",
    },
  },
  OfflinePauseBanner: {
    id: "OfflinePauseBanner",
    role: "feedback",
    slot: "tasks.sheet.banners",
    anchorTo: "TaskCenterSheet",
    implement: {
      library: "project",
      component: "TaskCenter (offline notice)",
      source: "@web/features/tasks/TaskCenter",
      notes: "离线时展示并暂停全部任务查询轮询，避免用过期数据冒充实时进度",
    },
  },
  UnresolvedRecoveryBanner: {
    id: "UnresolvedRecoveryBanner",
    role: "feedback",
    slot: "tasks.sheet.banners",
    anchorTo: "TaskCenterSheet",
    implement: {
      library: "project",
      component: "TaskCenter (recovery banner)",
      source: "@web/features/tasks/TaskCenter",
      notes: "存在查不到记录或状态为 unknown 的待核实操作时持续展示",
    },
  },
  VerifyRecoveryButton: {
    id: "VerifyRecoveryButton",
    role: "trigger",
    slot: "tasks.sheet.banners.recovery",
    anchorTo: "UnresolvedRecoveryBanner",
    implement: {
      library: "native",
      component: "button[type=button]",
      source: "@web/features/tasks/TaskCenter",
      notes: "文案「重新核实」，只读重查不重发写动作；离线或核实中禁用",
    },
  },
  TaskListLoadingSkeleton: {
    id: "TaskListLoadingSkeleton",
    role: "feedback",
    slot: "tasks.sheet.body",
    anchorTo: "TaskCenterSheet",
    implement: {
      library: "shadcn/ui",
      component: "Skeleton",
      source: "@web/components/ui/skeleton",
      notes: "近期任务首次加载时展示两条占位骨架",
    },
  },
  TaskListErrorBanner: {
    id: "TaskListErrorBanner",
    role: "feedback",
    slot: "tasks.sheet.body",
    anchorTo: "TaskCenterSheet",
    implement: {
      library: "project",
      component: "TaskCenter (error text)",
      source: "@web/features/tasks/TaskCenter",
      notes: "近期任务查询失败时在抽屉内持续展示错误文案",
    },
  },
  TaskListEmptyState: {
    id: "TaskListEmptyState",
    role: "feedback",
    slot: "tasks.sheet.body",
    anchorTo: "TaskCenterSheet",
    implement: {
      library: "shadcn/ui",
      component: "Empty",
      source: "@web/components/ui/empty",
      notes: "非加载、非错误且无近期/活跃任务时展示「没有近期任务」",
    },
  },
  TaskCardsList: {
    id: "TaskCardsList",
    role: "region",
    slot: "tasks.sheet.body",
    anchorTo: "TaskCenterSheet",
    implement: {
      library: "project",
      component: "TaskCard[]",
      source: "@web/features/tasks/TaskCard",
      notes: "优先展示 recentTasks，未就绪时回落 activeTasks",
    },
  },
  TaskCardProgressBar: {
    id: "TaskCardProgressBar",
    role: "feedback",
    slot: "tasks.card.progress",
    anchorTo: "TaskCardsList",
    implement: {
      library: "shadcn/ui",
      component: "Progress",
      source: "@web/components/ui/progress",
      notes:
        "仅 status=running 显示；总量未知传 value=null 呈不确定态，不伪造百分比",
    },
  },
  TaskCardElapsedRow: {
    id: "TaskCardElapsedRow",
    role: "feedback",
    slot: "tasks.card.meta",
    anchorTo: "TaskCardsList",
    implement: {
      library: "project",
      component: "TaskCard (elapsed & updatedAt)",
      source: "@web/features/tasks/TaskCard",
      notes:
        "仅 running 订阅秒级时钟 useClockSeconds；已用时间不参与进度百分比",
    },
  },
  TaskCardResultSection: {
    id: "TaskCardResultSection",
    role: "region",
    slot: "tasks.card.result",
    anchorTo: "TaskCardsList",
    implement: {
      library: "project",
      component: "TaskResult",
      source: "@web/features/tasks/TaskResult",
      notes: "按任务结果结构渲染批量逐项明细、磁盘扫描统计、快照或消息结果",
    },
  },
  TaskCardUnknownNotice: {
    id: "TaskCardUnknownNotice",
    role: "feedback",
    slot: "tasks.card.unknown",
    anchorTo: "TaskCardsList",
    implement: {
      library: "project",
      component: "TaskCard (unknown warning)",
      source: "@web/features/tasks/TaskCard",
      notes:
        "status=unknown 时提示结果无法确认、禁止盲目重试，可选挂接重新核实入口",
    },
  },
  TaskActionGuardSlot: {
    id: "TaskActionGuardSlot",
    role: "trigger",
    slot: "feature.action",
    implement: {
      library: "project",
      component: "useTaskAction + ActionButton",
      source: "@web/hooks/use-task-action",
      notes: "点击立刻 busy，202 受理或结果未知时延续保护至确认终态",
    },
  },
}
