/**
 * Tasks 模块纯函数状态机（SSOT）。
 *
 * 严格约束：
 * - 复用 spec/_shared/machine.ts 的 createStateTable 与 createStore；
 * - 无意义事件原样返回上一状态引用（nextState === prevState）；
 * - 忠实还原 TaskCenter.tsx、useTaskRecovery.ts、use-task-action.ts、
 *   pending-requests.ts 与 completion.ts 的状态迁移与防误操作规则。
 */

import {
  createStateTable,
  createStore,
  type StateStore,
} from "../../_shared/machine"
import { type TaskRecordDto, taskKindLabel } from "./protocol"
import {
  removePendingRequest,
  TASK_POLICY,
  upsertPendingRequest,
} from "./storage"
import type {
  TaskNotification,
  TaskSheetMode,
  TasksEvent,
  TasksState,
} from "./types"

export const createInitialTasksState = (
  overrides?: Partial<TasksState>
): TasksState => ({
  sheetMode: "closed",
  overlay: { kind: "none" },
  authenticated: true,
  online: true,
  visible: true,
  activeTasks: [],
  recentTasks: [],
  recentStatus: "idle",
  recentError: null,
  pendingRequests: [],
  inFlightAction: null,
  watchingTaskId: null,
  recoveryStatus: "idle",
  unresolvedCount: 0,
  notifiedTaskIds: [],
  lastNotification: null,
  completionCallbacksRun: 0,
  ...overrides,
})

const upsertTaskInList = (
  list: readonly TaskRecordDto[],
  task: TaskRecordDto
): readonly TaskRecordDto[] => {
  const index = list.findIndex((item) => item.id === task.id)
  if (index === -1) return [task, ...list]
  const next = [...list]
  next[index] = task
  return next
}

const syncTaskIntoLists = (
  state: TasksState,
  task: TaskRecordDto
): {
  readonly activeTasks: readonly TaskRecordDto[]
  readonly recentTasks: readonly TaskRecordDto[]
} => {
  const activeTasks =
    task.status === "running"
      ? upsertTaskInList(state.activeTasks, task)
      : state.activeTasks.filter((item) => item.id !== task.id)
  const recentTasks =
    state.recentTasks.length > 0 || state.recentStatus === "ready"
      ? upsertTaskInList(state.recentTasks, task)
      : state.recentTasks
  return { activeTasks, recentTasks }
}

const buildTerminalNotification = (
  task: TaskRecordDto
): TaskNotification | null => {
  if (task.status === "done") {
    return {
      taskId: task.id,
      level: "success",
      message: `已完成：${taskKindLabel(task.kind)}`,
    }
  }
  if (task.status === "partial") {
    return {
      taskId: task.id,
      level: "warning",
      message: task.message ?? `部分完成：${taskKindLabel(task.kind)}`,
    }
  }
  if (task.status === "failed") {
    return {
      taskId: task.id,
      level: "error",
      message: task.error ?? `失败：${taskKindLabel(task.kind)}`,
    }
  }
  if (task.status === "unknown") {
    return {
      taskId: task.id,
      level: "error",
      message: task.error ?? "这次操作的结果无法确认，请重新读取目标",
    }
  }
  return null
}

const recordNotifiedOnce = (
  notifiedTaskIds: readonly string[],
  task: TaskRecordDto,
  prevNotification: TaskNotification | null
): {
  readonly notifiedTaskIds: readonly string[]
  readonly lastNotification: TaskNotification | null
} => {
  if (notifiedTaskIds.includes(task.id)) {
    return { notifiedTaskIds, lastNotification: prevNotification }
  }
  const notification = buildTerminalNotification(task)
  if (!notification) {
    return { notifiedTaskIds, lastNotification: prevNotification }
  }
  const nextIds = [...notifiedTaskIds, task.id]
  const trimmed =
    nextIds.length > TASK_POLICY.notifiedDedupLimit
      ? nextIds.slice(nextIds.length - TASK_POLICY.notifiedDedupLimit)
      : nextIds
  return {
    notifiedTaskIds: trimmed,
    lastNotification: notification,
  }
}

const findTaskById = (
  state: TasksState,
  taskId: string
): TaskRecordDto | null =>
  state.recentTasks.find((item) => item.id === taskId) ??
  state.activeTasks.find((item) => item.id === taskId) ??
  null

/** 动作槽是否正被占用（对齐 use-task-action.ts 的 busy 推导）。 */
export const isActionBusy = (
  state: TasksState,
  targetFilter?: { readonly kind: string; readonly target: string }
): boolean => {
  if (state.inFlightAction !== null) return true
  if (state.watchingTaskId !== null) {
    const watched = findTaskById(state, state.watchingTaskId)
    if (
      watched === null ||
      watched.status === "running" ||
      watched.status === "unknown"
    ) {
      return true
    }
  }
  if (targetFilter) {
    return state.pendingRequests.some(
      (item) =>
        item.kind === targetFilter.kind && item.target === targetFilter.target
    )
  }
  return state.pendingRequests.length > 0
}

const applyObservedTask = (
  state: TasksState,
  task: TaskRecordDto,
  matchedRequestId?: string
): TasksState => {
  const { activeTasks, recentTasks } = syncTaskIntoLists(state, task)
  if (task.status === "running") {
    return { ...state, activeTasks, recentTasks }
  }
  const { notifiedTaskIds, lastNotification } = recordNotifiedOnce(
    state.notifiedTaskIds,
    task,
    state.lastNotification
  )
  // status === "unknown"：保留待核实记录与 busy 保护，不触发业务完成回调。
  if (task.status === "unknown") {
    return {
      ...state,
      activeTasks,
      recentTasks,
      notifiedTaskIds,
      lastNotification,
    }
  }
  // 已知终态（done / partial / failed）：清除待核实记录、解除跟踪并执行完成回调。
  const pendingRequests = removePendingRequest(state.pendingRequests, {
    requestId: matchedRequestId ?? task.requestId ?? undefined,
    taskId: task.id,
  })
  const watchingTaskId =
    state.watchingTaskId === task.id ? null : state.watchingTaskId
  const alreadyNotified = state.notifiedTaskIds.includes(task.id)
  return {
    ...state,
    activeTasks,
    recentTasks,
    pendingRequests,
    watchingTaskId,
    notifiedTaskIds,
    lastNotification,
    completionCallbacksRun: alreadyNotified
      ? state.completionCallbacksRun
      : state.completionCallbacksRun + 1,
  }
}

export const transitionTasks = createStateTable<
  TasksState,
  TasksEvent,
  TaskSheetMode
>({
  getMode: (state) => state.sheetMode,
  states: {
    closed: {
      OPEN_SHEET: (state) => {
        if (!state.authenticated) return state
        return {
          ...state,
          sheetMode: "open",
          overlay: { kind: "task_center_sheet", historyPushed: true },
          recentStatus:
            state.online && state.recentStatus === "idle"
              ? "loading"
              : state.recentStatus,
        }
      },
    },
    open: {
      CLOSE_SHEET: (state) => ({
        ...state,
        sheetMode: "closed",
        overlay: { kind: "none" },
      }),
      HISTORY_POP_OVERLAY: (state) => ({
        ...state,
        sheetMode: "closed",
        overlay: { kind: "none" },
      }),
    },
  },
  onAny: {
    SET_AUTHENTICATED: (state, event) => {
      if (state.authenticated === event.authenticated) return state
      if (!event.authenticated) {
        return {
          ...state,
          authenticated: false,
          sheetMode: "closed",
          overlay: { kind: "none" },
          recoveryStatus: "idle",
        }
      }
      return { ...state, authenticated: true }
    },
    SET_ONLINE: (state, event) => {
      if (state.online === event.online) return state
      if (!event.online) {
        return {
          ...state,
          online: false,
          recoveryStatus: "idle",
          recentStatus:
            state.recentStatus === "loading" ? "idle" : state.recentStatus,
        }
      }
      // 恢复联网且存在待核实记录时，自动触发只读恢复核实（不重发写动作）。
      const autoRecover =
        state.authenticated && state.pendingRequests.length > 0
      return {
        ...state,
        online: true,
        recoveryStatus: autoRecover ? "verifying" : state.recoveryStatus,
      }
    },
    SET_VISIBILITY: (state, event) => {
      if (state.visible === event.visible) return state
      // PWA 从后台切回前台且在线：存在待核实记录则触发只读恢复核实。
      const autoRecover =
        event.visible &&
        state.online &&
        state.authenticated &&
        state.pendingRequests.length > 0
      return {
        ...state,
        visible: event.visible,
        recoveryStatus: autoRecover ? "verifying" : state.recoveryStatus,
      }
    },
    SYNC_ACTIVE_TASKS: (state, event) => {
      if (!state.authenticated || !state.online) return state
      return { ...state, activeTasks: event.tasks }
    },
    RECENT_LOAD_START: (state) => {
      if (!state.online || state.sheetMode !== "open") return state
      if (state.recentStatus === "loading") return state
      return { ...state, recentStatus: "loading", recentError: null }
    },
    SYNC_RECENT_TASKS_OK: (state, event) => {
      if (!state.online) return state
      return {
        ...state,
        recentTasks: event.tasks,
        recentStatus: "ready",
        recentError: null,
      }
    },
    SYNC_RECENT_TASKS_ERR: (state, event) => {
      if (!state.online) return state
      return {
        ...state,
        recentStatus: "error",
        recentError: event.message,
      }
    },
    BEGIN_ACTION: (state, event) => {
      if (!state.authenticated || !state.online) return state
      if (isActionBusy(state, { kind: event.kind, target: event.target })) {
        return state
      }
      // 先持久化待核实记录再发送：持久化失败时直接阻止发包。
      if (event.storageWritable === false) return state
      return {
        ...state,
        inFlightAction: {
          requestId: event.requestId,
          kind: event.kind,
          target: event.target,
          startedAt: event.startedAt,
        },
        pendingRequests: upsertPendingRequest(state.pendingRequests, {
          requestId: event.requestId,
          kind: event.kind,
          target: event.target,
          startedAt: event.startedAt,
          taskId: null,
        }),
      }
    },
    ACTION_COMPLETED_FAST: (state, event) => {
      if (state.inFlightAction?.requestId !== event.requestId) return state
      return {
        ...state,
        inFlightAction: null,
        watchingTaskId: null,
        pendingRequests: removePendingRequest(state.pendingRequests, {
          requestId: event.requestId,
        }),
      }
    },
    ACTION_ACCEPTED: (state, event) => {
      if (state.inFlightAction?.requestId !== event.requestId) return state
      const acceptedRecord: TaskRecordDto = {
        id: event.taskId,
        requestId: event.requestId,
        kind: event.kind,
        target: event.target,
        status: "running",
        progress: null,
        message: null,
        error: null,
        result: null,
        startedAt: event.startedAt,
        finishedAt: null,
        updatedAt: event.startedAt,
      }
      return {
        ...state,
        inFlightAction: null,
        watchingTaskId: event.taskId,
        pendingRequests: upsertPendingRequest(state.pendingRequests, {
          requestId: event.requestId,
          kind: event.kind,
          target: event.target,
          startedAt: state.inFlightAction.startedAt,
          taskId: event.taskId,
        }),
        activeTasks: upsertTaskInList(state.activeTasks, acceptedRecord),
      }
    },
    ACTION_REJECTED_BEFORE_START: (state, event) => {
      if (state.inFlightAction?.requestId !== event.requestId) return state
      return {
        ...state,
        inFlightAction: null,
        pendingRequests: removePendingRequest(state.pendingRequests, {
          requestId: event.requestId,
        }),
      }
    },
    ACTION_RESULT_UNKNOWN: (state, event) => {
      if (state.inFlightAction?.requestId !== event.requestId) return state
      // 结果未知：解除传输态，但必须保留 pendingRequest 防止盲目重试，并标示待核实。
      return {
        ...state,
        inFlightAction: null,
        unresolvedCount: Math.max(state.unresolvedCount, 1),
      }
    },
    START_RECOVERY: (state) => {
      if (
        !state.authenticated ||
        !state.online ||
        state.recoveryStatus === "verifying"
      ) {
        return state
      }
      return { ...state, recoveryStatus: "verifying" }
    },
    RECOVERY_SYNC_TASK: (state, event) =>
      applyObservedTask(state, event.task, event.requestId),
    RECOVERY_FINISH: (state, event) => {
      const nextUnresolved = Math.max(0, event.unresolved)
      if (
        state.recoveryStatus === "idle" &&
        state.unresolvedCount === nextUnresolved
      ) {
        return state
      }
      return {
        ...state,
        recoveryStatus: "idle",
        unresolvedCount: nextUnresolved,
      }
    },
    TASK_DETAIL_UPDATED: (state, event) => applyObservedTask(state, event.task),
  },
})

export const createTasksStore = (
  initial?: Partial<TasksState>
): StateStore<TasksState, TasksEvent> =>
  createStore(createInitialTasksState(initial), transitionTasks)
