/**
 * 流量监控页（Traffic）纯函数状态机（SSOT）。
 *
 * 按 `confirmFlow.kind`（idle / confirming / submitting）分表管理危险动作，
 * 并用 `snapshotWrite` 表达快照域级锁（`target = "traffic:snapshots"`）的并发互斥：
 * 1. 保存、合并、删除共用域级锁：任一写操作处于 `submitting` / `accepted` / `unknown` 时，
 *    禁止发起新的快照写操作；
 * 2. 合并至少需要 2 份非实时快照，删除至少需要 1 份非实时快照；
 * 3. `confirmFlow.kind === "submitting"` 时防重入，忽略取消、关闭遮罩与重复确认；
 * 4. 无意义事件原样返回上一状态引用。
 */

import { createStateTable, createStore } from "../../_shared/machine"
import {
  classifyKillOutcome,
  REALTIME_SNAPSHOT_ID,
  TRAFFIC_LIMITS,
} from "./protocol"
import type {
  TrafficConfirmMode,
  TrafficEvent,
  TrafficSnapshotWriteFlow,
  TrafficState,
} from "./types"

export const createInitialTrafficState = (
  patch?: Partial<TrafficState>
): TrafficState => ({
  isDesktop: false,
  snapshotDrawerOpen: false,
  status: null,
  statusLoading: true,
  statusError: null,
  snapshots: [],
  snapshotsLoading: true,
  snapshotsError: null,
  allGroups: [],
  groupsPending: true,
  groupsError: null,
  selectedIds: [REALTIME_SNAPSHOT_ID],
  selectionMode: false,
  ignoreProxy: true,
  expandedNames: [...TRAFFIC_LIMITS.defaultExpandedNames],
  selectedRowKey: null,
  sortKey: "total",
  sortDescending: true,
  confirmFlow: { kind: "idle" },
  snapshotWrite: { kind: "idle" },
  refreshRequestSeq: 0,
  lastNotice: null,
  lastWriteError: null,
  lastKillOutcome: null,
  lastKillError: null,
  ...patch,
})

const sameStringArray = (
  left: readonly string[],
  right: readonly string[]
): boolean =>
  left.length === right.length &&
  left.every((value, index) => value === right[index])

const isSnapshotWriteBusy = (flow: TrafficSnapshotWriteFlow): boolean =>
  flow.kind !== "idle"

const selectedSnapshotIdsOnly = (
  selectedIds: readonly string[]
): readonly string[] => selectedIds.filter((id) => id !== REALTIME_SNAPSHOT_ID)

const computeAdditiveSlice = (
  snapshots: TrafficState["snapshots"],
  anchorId: string,
  targetId: string
): readonly string[] => {
  const order = snapshots.map((item) => item.id)
  const from = order.indexOf(anchorId)
  const to = order.indexOf(targetId)
  if (from < 0 || to < 0) return [targetId]
  const [start, end] = from <= to ? [from, to] : [to, from]
  return order.slice(start, end + 1)
}

const commonHandlers = {
  SET_DESKTOP: (
    state: TrafficState,
    event: Extract<TrafficEvent, { readonly type: "SET_DESKTOP" }>
  ): TrafficState =>
    state.isDesktop === event.isDesktop
      ? state
      : {
          ...state,
          isDesktop: event.isDesktop,
          snapshotDrawerOpen: event.isDesktop
            ? false
            : state.snapshotDrawerOpen,
        },

  SET_SNAPSHOT_DRAWER_OPEN: (
    state: TrafficState,
    event: Extract<TrafficEvent, { readonly type: "SET_SNAPSHOT_DRAWER_OPEN" }>
  ): TrafficState => {
    if (state.isDesktop) return state
    if (state.snapshotDrawerOpen === event.open) return state
    return { ...state, snapshotDrawerOpen: event.open }
  },

  STATUS_OK: (
    state: TrafficState,
    event: Extract<TrafficEvent, { readonly type: "STATUS_OK" }>
  ): TrafficState => ({
    ...state,
    status: event.status,
    statusLoading: false,
    statusError: null,
  }),

  STATUS_ERR: (
    state: TrafficState,
    event: Extract<TrafficEvent, { readonly type: "STATUS_ERR" }>
  ): TrafficState =>
    !state.statusLoading && state.statusError === event.message
      ? state
      : { ...state, statusLoading: false, statusError: event.message },

  SNAPSHOTS_OK: (
    state: TrafficState,
    event: Extract<TrafficEvent, { readonly type: "SNAPSHOTS_OK" }>
  ): TrafficState => ({
    ...state,
    snapshots: event.snapshots,
    snapshotsLoading: false,
    snapshotsError: null,
  }),

  SNAPSHOTS_ERR: (
    state: TrafficState,
    event: Extract<TrafficEvent, { readonly type: "SNAPSHOTS_ERR" }>
  ): TrafficState =>
    !state.snapshotsLoading && state.snapshotsError === event.message
      ? state
      : { ...state, snapshotsLoading: false, snapshotsError: event.message },

  GROUPS_LOADING: (state: TrafficState): TrafficState =>
    state.groupsPending && state.groupsError === null
      ? state
      : { ...state, groupsPending: true, groupsError: null },

  GROUPS_OK: (
    state: TrafficState,
    event: Extract<TrafficEvent, { readonly type: "GROUPS_OK" }>
  ): TrafficState => ({
    ...state,
    allGroups: event.groups,
    groupsPending: false,
    groupsError: null,
  }),

  GROUPS_ERR: (
    state: TrafficState,
    event: Extract<TrafficEvent, { readonly type: "GROUPS_ERR" }>
  ): TrafficState =>
    !state.groupsPending && state.groupsError === event.message
      ? state
      : { ...state, groupsPending: false, groupsError: event.message },

  REQUEST_REFRESH: (state: TrafficState): TrafficState => ({
    ...state,
    refreshRequestSeq: state.refreshRequestSeq + 1,
    lastNotice: "已刷新",
  }),

  SELECT_SNAPSHOT: (
    state: TrafficState,
    event: Extract<TrafficEvent, { readonly type: "SELECT_SNAPSHOT" }>
  ): TrafficState => {
    const previous = state.selectedIds
    const canExtend =
      Boolean(event.additive) &&
      event.id !== REALTIME_SNAPSHOT_ID &&
      previous.length > 0 &&
      !previous.includes(REALTIME_SNAPSHOT_ID)

    const anchor = previous[previous.length - 1]
    const nextIds =
      canExtend && anchor !== undefined
        ? computeAdditiveSlice(state.snapshots, anchor, event.id)
        : [event.id]

    return sameStringArray(state.selectedIds, nextIds)
      ? state
      : { ...state, selectedIds: nextIds }
  },

  START_SELECTION: (
    state: TrafficState,
    event: Extract<TrafficEvent, { readonly type: "START_SELECTION" }>
  ): TrafficState => {
    if (event.id === REALTIME_SNAPSHOT_ID) return state
    const nextIds = [event.id]
    if (state.selectionMode && sameStringArray(state.selectedIds, nextIds)) {
      return state
    }
    return {
      ...state,
      selectionMode: true,
      selectedIds: nextIds,
      lastNotice: "多选模式：勾选另一份，中间的快照会一起选中",
    }
  },

  EXIT_SELECTION: (state: TrafficState): TrafficState =>
    state.selectionMode ? { ...state, selectionMode: false } : state,

  TOGGLE_SELECTION: (
    state: TrafficState,
    event: Extract<TrafficEvent, { readonly type: "TOGGLE_SELECTION" }>
  ): TrafficState => {
    if (event.id === REALTIME_SNAPSHOT_ID) return state
    let nextIds: readonly string[]
    if (state.selectedIds.includes(event.id)) {
      const filtered = state.selectedIds.filter((item) => item !== event.id)
      nextIds = filtered.length > 0 ? filtered : [REALTIME_SNAPSHOT_ID]
    } else {
      const anchor =
        state.selectedIds.find((item) => item !== REALTIME_SNAPSHOT_ID) ??
        event.id
      nextIds = computeAdditiveSlice(state.snapshots, anchor, event.id)
    }
    return sameStringArray(state.selectedIds, nextIds)
      ? state
      : { ...state, selectedIds: nextIds }
  },

  SET_IGNORE_PROXY: (
    state: TrafficState,
    event: Extract<TrafficEvent, { readonly type: "SET_IGNORE_PROXY" }>
  ): TrafficState =>
    state.ignoreProxy === event.enabled
      ? state
      : { ...state, ignoreProxy: event.enabled },

  TOGGLE_EXPANDED: (
    state: TrafficState,
    event: Extract<TrafficEvent, { readonly type: "TOGGLE_EXPANDED" }>
  ): TrafficState => ({
    ...state,
    expandedNames: state.expandedNames.includes(event.name)
      ? state.expandedNames.filter((item) => item !== event.name)
      : [...state.expandedNames, event.name],
  }),

  SELECT_ROW: (
    state: TrafficState,
    event: Extract<TrafficEvent, { readonly type: "SELECT_ROW" }>
  ): TrafficState =>
    state.selectedRowKey === event.rowKey
      ? state
      : { ...state, selectedRowKey: event.rowKey },

  SET_SORT: (
    state: TrafficState,
    event: Extract<TrafficEvent, { readonly type: "SET_SORT" }>
  ): TrafficState =>
    state.sortKey === event.key
      ? { ...state, sortDescending: !state.sortDescending }
      : { ...state, sortKey: event.key, sortDescending: true },

  START_SAVE_SNAPSHOT: (state: TrafficState): TrafficState => {
    if (
      state.selectionMode ||
      isSnapshotWriteBusy(state.snapshotWrite) ||
      state.confirmFlow.kind === "submitting"
    ) {
      return state
    }
    return {
      ...state,
      snapshotWrite: { kind: "submitting", action: "save" },
      lastWriteError: null,
    }
  },

  SNAPSHOT_SAVE_COMPLETED: (
    state: TrafficState,
    event: Extract<TrafficEvent, { readonly type: "SNAPSHOT_SAVE_COMPLETED" }>
  ): TrafficState => {
    if (state.snapshotWrite.kind === "idle") return state
    return {
      ...state,
      selectedIds: [event.result.snapshotId],
      snapshotWrite: { kind: "idle" },
      lastNotice: `已保存快照 ${event.result.rangeText}`,
      lastWriteError: null,
      refreshRequestSeq: state.refreshRequestSeq + 1,
    }
  },

  SNAPSHOT_MERGE_COMPLETED: (
    state: TrafficState,
    _event: Extract<TrafficEvent, { readonly type: "SNAPSHOT_MERGE_COMPLETED" }>
  ): TrafficState => {
    if (state.snapshotWrite.kind === "idle") return state
    const mergedCount = selectedSnapshotIdsOnly(state.selectedIds).length
    const nextIds =
      state.selectedIds.length > 0
        ? state.selectedIds.slice(0, 1)
        : [REALTIME_SNAPSHOT_ID]
    return {
      ...state,
      selectedIds: nextIds,
      confirmFlow: { kind: "idle" },
      snapshotWrite: { kind: "idle" },
      lastNotice: `已把 ${mergedCount} 份快照合并成一份`,
      lastWriteError: null,
      refreshRequestSeq: state.refreshRequestSeq + 1,
    }
  },

  SNAPSHOT_DELETE_COMPLETED: (
    state: TrafficState,
    _event: Extract<
      TrafficEvent,
      { readonly type: "SNAPSHOT_DELETE_COMPLETED" }
    >
  ): TrafficState => {
    if (state.snapshotWrite.kind === "idle") return state
    return {
      ...state,
      selectedIds: [REALTIME_SNAPSHOT_ID],
      selectionMode: false,
      confirmFlow: { kind: "idle" },
      snapshotWrite: { kind: "idle" },
      lastNotice: "已删除快照，后继快照已重新计算为合并区间",
      lastWriteError: null,
      refreshRequestSeq: state.refreshRequestSeq + 1,
    }
  },

  SNAPSHOT_WRITE_ACCEPTED: (
    state: TrafficState,
    event: Extract<TrafficEvent, { readonly type: "SNAPSHOT_WRITE_ACCEPTED" }>
  ): TrafficState => {
    if (state.snapshotWrite.kind !== "submitting") return state
    return {
      ...state,
      confirmFlow: { kind: "idle" },
      snapshotWrite: {
        kind: "accepted",
        action: state.snapshotWrite.action,
        taskId: event.taskId,
      },
      lastNotice: "已交给后台执行",
    }
  },

  SNAPSHOT_WRITE_ERR: (
    state: TrafficState,
    event: Extract<TrafficEvent, { readonly type: "SNAPSHOT_WRITE_ERR" }>
  ): TrafficState => {
    if (state.snapshotWrite.kind !== "submitting") return state
    const nextConfirmFlow =
      state.confirmFlow.kind === "submitting" &&
      state.confirmFlow.action.kind !== "kill_processes"
        ? ({
            kind: "confirming",
            action: state.confirmFlow.action,
          } as const)
        : state.confirmFlow
    return {
      ...state,
      confirmFlow: nextConfirmFlow,
      snapshotWrite: { kind: "idle" },
      lastWriteError: event.message,
    }
  },

  SNAPSHOT_TASK_UNKNOWN: (
    state: TrafficState,
    event: Extract<TrafficEvent, { readonly type: "SNAPSHOT_TASK_UNKNOWN" }>
  ): TrafficState => {
    if (
      state.snapshotWrite.kind !== "accepted" ||
      state.snapshotWrite.taskId !== event.taskId
    ) {
      return state
    }
    return {
      ...state,
      snapshotWrite: {
        kind: "unknown",
        action: state.snapshotWrite.action,
        taskId: event.taskId,
        message: event.message,
      },
      lastWriteError: event.message,
    }
  },

  SNAPSHOT_TASK_FAILED: (
    state: TrafficState,
    event: Extract<TrafficEvent, { readonly type: "SNAPSHOT_TASK_FAILED" }>
  ): TrafficState => {
    if (
      (state.snapshotWrite.kind !== "accepted" &&
        state.snapshotWrite.kind !== "unknown") ||
      state.snapshotWrite.taskId !== event.taskId
    ) {
      return state
    }
    return {
      ...state,
      snapshotWrite: { kind: "idle" },
      lastWriteError: event.message,
    }
  },
}

const openDeleteSnapshotConfirm = (
  state: TrafficState,
  event: Extract<TrafficEvent, { readonly type: "REQUEST_DELETE_SNAPSHOT" }>
): TrafficState => {
  if (isSnapshotWriteBusy(state.snapshotWrite)) return state
  return {
    ...state,
    confirmFlow: {
      kind: "confirming",
      action: {
        kind: "delete_snapshot",
        snapshotId: event.snapshotId,
        rangeText: event.rangeText,
      },
    },
  }
}

const openDeleteSelectedConfirm = (state: TrafficState): TrafficState => {
  if (isSnapshotWriteBusy(state.snapshotWrite)) return state
  const ids = selectedSnapshotIdsOnly(state.selectedIds)
  if (ids.length === 0) return state
  return {
    ...state,
    confirmFlow: {
      kind: "confirming",
      action: { kind: "delete_selected", snapshotIds: ids },
    },
  }
}

const openMergeSelectedConfirm = (state: TrafficState): TrafficState => {
  if (isSnapshotWriteBusy(state.snapshotWrite)) return state
  const ids = selectedSnapshotIdsOnly(state.selectedIds)
  if (ids.length < 2) return state
  return {
    ...state,
    confirmFlow: {
      kind: "confirming",
      action: { kind: "merge_selected", snapshotIds: ids },
    },
  }
}

const openKillConfirm = (
  state: TrafficState,
  event: Extract<TrafficEvent, { readonly type: "REQUEST_KILL_PROCESSES" }>
): TrafficState => {
  if (event.pids.length === 0) return state
  return {
    ...state,
    confirmFlow: {
      kind: "confirming",
      action: {
        kind: "kill_processes",
        label: event.label,
        pids: event.pids,
      },
    },
  }
}

export const transitionTraffic = createStateTable<
  TrafficState,
  TrafficEvent,
  TrafficConfirmMode
>({
  getMode: (state) => state.confirmFlow.kind,
  onAny: commonHandlers,
  states: {
    idle: {
      CLOSE_TOP_OVERLAY: (state) =>
        state.snapshotDrawerOpen
          ? { ...state, snapshotDrawerOpen: false }
          : state,
      REQUEST_DELETE_SNAPSHOT: openDeleteSnapshotConfirm,
      REQUEST_DELETE_SELECTED: openDeleteSelectedConfirm,
      REQUEST_MERGE_SELECTED: openMergeSelectedConfirm,
      REQUEST_KILL_PROCESSES: openKillConfirm,
    },
    confirming: {
      CLOSE_TOP_OVERLAY: (state) => ({
        ...state,
        confirmFlow: { kind: "idle" },
      }),
      CANCEL_CONFIRM: (state) => ({
        ...state,
        confirmFlow: { kind: "idle" },
      }),
      REQUEST_DELETE_SNAPSHOT: openDeleteSnapshotConfirm,
      REQUEST_DELETE_SELECTED: openDeleteSelectedConfirm,
      REQUEST_MERGE_SELECTED: openMergeSelectedConfirm,
      REQUEST_KILL_PROCESSES: openKillConfirm,
      CONFIRM_ACTION: (state) => {
        if (state.confirmFlow.kind !== "confirming") return state
        const { action } = state.confirmFlow
        if (action.kind === "kill_processes") {
          return {
            ...state,
            confirmFlow: { kind: "submitting", action },
            lastKillError: null,
          }
        }
        if (isSnapshotWriteBusy(state.snapshotWrite)) return state
        if (action.kind === "delete_snapshot") {
          return {
            ...state,
            selectedIds: [action.snapshotId],
            confirmFlow: { kind: "submitting", action },
            snapshotWrite: { kind: "submitting", action: "delete" },
            lastWriteError: null,
          }
        }
        if (action.kind === "delete_selected") {
          return {
            ...state,
            confirmFlow: { kind: "submitting", action },
            snapshotWrite: { kind: "submitting", action: "delete" },
            lastWriteError: null,
          }
        }
        return {
          ...state,
          confirmFlow: { kind: "submitting", action },
          snapshotWrite: { kind: "submitting", action: "merge" },
          lastWriteError: null,
        }
      },
    },
    submitting: {
      // 提交态禁止取消、关闭浮层与重复打开确认窗，等待后台回执或终止结果。
      KILL_OK: (state, event) => {
        if (
          state.confirmFlow.kind !== "submitting" ||
          state.confirmFlow.action.kind !== "kill_processes"
        ) {
          return state
        }
        const outcome = classifyKillOutcome(event.results)
        return {
          ...state,
          confirmFlow: { kind: "idle" },
          lastKillOutcome: outcome,
          lastKillError: null,
          refreshRequestSeq: state.refreshRequestSeq + 1,
        }
      },
      KILL_ERR: (state, event) => {
        if (
          state.confirmFlow.kind !== "submitting" ||
          state.confirmFlow.action.kind !== "kill_processes"
        ) {
          return state
        }
        return {
          ...state,
          confirmFlow: { kind: "confirming", action: state.confirmFlow.action },
          lastKillError: event.message,
        }
      },
    },
  },
})

export const createTrafficStore = (patch?: Partial<TrafficState>) =>
  createStore(createInitialTrafficState(patch), transitionTraffic)
