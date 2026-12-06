/**
 * Tasks 模块无副作用视图派生函数（SSOT）。
 *
 * 从权威状态推导任务中心顶栏入口、抽屉、离线横幅、待核实告警、
 * 轮询开关、PWA 更新拦截状态与单张任务卡进度视图，绝不产生副作用。
 */

import {
  computeProgressRatio,
  formatProgressText,
  type TaskRecordDto,
  taskKindLabel,
  taskStatusLabel,
} from "./protocol"
import { isActionBusy } from "./tasksMachine"
import type { TasksState } from "./types"

export type TaskCardView = {
  readonly id: string
  readonly kindLabel: string
  readonly statusLabel: string
  readonly target: string
  readonly progressVisible: boolean
  readonly progressRatio: number | null
  readonly progressIndeterminate: boolean
  readonly progressText: string | null
  readonly clockSubscribed: boolean
  readonly unknownNoticeVisible: boolean
}

export type TasksView = {
  readonly TaskCenterTriggerButton: {
    readonly visible: boolean
    readonly ariaLabel: string
  }
  readonly ActiveTasksCountBadge: {
    readonly visible: boolean
    readonly count: number
  }
  readonly TaskCenterSheet: {
    readonly open: boolean
    readonly historyOverlayPushed: boolean
  }
  readonly OfflinePauseBanner: {
    readonly visible: boolean
  }
  readonly UnresolvedRecoveryBanner: {
    readonly visible: boolean
    readonly unresolvedCount: number
  }
  readonly VerifyRecoveryButton: {
    readonly visible: boolean
    readonly disabled: boolean
    readonly loading: boolean
  }
  readonly TaskListLoadingSkeleton: {
    readonly visible: boolean
  }
  readonly TaskListErrorBanner: {
    readonly visible: boolean
    readonly message: string | null
  }
  readonly TaskListEmptyState: {
    readonly visible: boolean
  }
  readonly TaskCardsList: {
    readonly visible: boolean
    readonly count: number
    readonly items: readonly TaskCardView[]
  }
  readonly TaskActionGuardSlot: {
    readonly busy: boolean
    readonly canStartWrite: boolean
  }
  readonly polling: {
    readonly activeEnabled: boolean
    readonly activePolling: boolean
    readonly recentEnabled: boolean
    readonly recentPolling: boolean
    readonly recoveryEnabled: boolean
    readonly recoveryPolling: boolean
  }
  readonly pwaUpdateBlocked: boolean
}

const toTaskCardView = (task: TaskRecordDto): TaskCardView => {
  const running = task.status === "running"
  const ratio = computeProgressRatio(task.progress)
  return {
    id: task.id,
    kindLabel: taskKindLabel(task.kind),
    statusLabel: taskStatusLabel(task.status),
    target: task.target,
    progressVisible: running,
    progressRatio: ratio,
    progressIndeterminate: running && ratio === null,
    progressText: formatProgressText(task.kind, task.progress),
    clockSubscribed: running,
    unknownNoticeVisible: task.status === "unknown",
  }
}

export const deriveTasksView = (state: TasksState): TasksView => {
  const activeCount = state.activeTasks.length
  const displayTasks =
    state.recentStatus === "ready" || state.recentTasks.length > 0
      ? state.recentTasks
      : state.activeTasks
  const sheetOpen = state.sheetMode === "open"
  const activeEnabled = state.authenticated && state.online
  const recentEnabled = state.authenticated && state.online && sheetOpen
  const recoveryEnabled = state.authenticated && state.online
  const actionBusy = isActionBusy(state)

  return {
    TaskCenterTriggerButton: {
      visible: state.authenticated,
      ariaLabel: `任务，进行中 ${activeCount} 个`,
    },
    ActiveTasksCountBadge: {
      visible: state.authenticated && activeCount > 0,
      count: activeCount,
    },
    TaskCenterSheet: {
      open: sheetOpen,
      historyOverlayPushed:
        state.overlay.kind === "task_center_sheet" &&
        state.overlay.historyPushed,
    },
    OfflinePauseBanner: {
      visible: sheetOpen && !state.online,
    },
    UnresolvedRecoveryBanner: {
      visible: sheetOpen && state.unresolvedCount > 0,
      unresolvedCount: state.unresolvedCount,
    },
    VerifyRecoveryButton: {
      visible: sheetOpen && state.unresolvedCount > 0,
      disabled: !state.online || state.recoveryStatus === "verifying",
      loading: state.recoveryStatus === "verifying",
    },
    TaskListLoadingSkeleton: {
      visible: sheetOpen && state.recentStatus === "loading",
    },
    TaskListErrorBanner: {
      visible:
        sheetOpen &&
        state.recentStatus === "error" &&
        state.recentError !== null,
      message: state.recentStatus === "error" ? state.recentError : null,
    },
    TaskListEmptyState: {
      visible:
        sheetOpen &&
        state.recentStatus !== "loading" &&
        state.recentStatus !== "error" &&
        displayTasks.length === 0,
    },
    TaskCardsList: {
      visible: sheetOpen && displayTasks.length > 0,
      count: displayTasks.length,
      items: displayTasks.map(toTaskCardView),
    },
    TaskActionGuardSlot: {
      busy: actionBusy,
      canStartWrite: state.authenticated && state.online && !actionBusy,
    },
    polling: {
      activeEnabled,
      activePolling: activeEnabled && activeCount > 0,
      recentEnabled,
      recentPolling:
        recentEnabled &&
        state.recentTasks.some((task) => task.status === "running"),
      recoveryEnabled,
      recoveryPolling: recoveryEnabled && state.pendingRequests.length > 0,
    },
    pwaUpdateBlocked:
      state.inFlightAction !== null || state.pendingRequests.length > 0,
  }
}
