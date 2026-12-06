/**
 * 磁盘增长页面纯函数状态机（SSOT）。
 *
 * 按 `overlay.kind` 分表管理互斥危险确认（单删快照、合并快照、移入废纸篓），
 * 同时保证：
 * 1. 多选快照区间始终连续，合并只删 `range.slice(1)` 保留区间最新快照；
 * 2. 收起目录时一并移除其已展开的后代路径；
 * 3. 手动/定时扫描完成或删除快照完成后重置选择与展开状态，避免旧基线残留；
 * 4. 扫描或删除进行中阻止重复触发或关闭正在提交的确认弹窗。
 */

import { createStateTable, createStore } from "../../_shared/machine"
import {
  computeMergePlan,
  DEFAULT_SORT_BY_VIEW,
  describeManualScanResult,
} from "./protocol"
import type {
  DiskGrowthEvent,
  DiskGrowthOverlay,
  DiskGrowthState,
} from "./types"

export const createInitialDiskGrowthState = (
  patch?: Partial<DiskGrowthState>
): DiskGrowthState => ({
  isDesktop: true,
  snapshots: [],
  snapshotsLoading: false,
  view: "growth",
  sortKey: "delta",
  descending: true,
  expanded: [""],
  selection: [],
  multiSelect: false,
  checked: [],
  anchorIndex: null,
  focusPath: "",
  focusStack: [],
  keyword: "",
  mobileSnapshotDrawerOpen: false,
  scanBusy: false,
  activeScanTask: null,
  deleteScansBusy: false,
  revealBusy: false,
  trashBusy: false,
  overlay: { kind: "none" },
  lastNotice: null,
  ...patch,
})

const isOverlaySubmitting = (overlay: DiskGrowthOverlay): boolean =>
  overlay.kind !== "none" && overlay.submitting

const resetSnapshotLocalState = (
  state: DiskGrowthState
): Partial<DiskGrowthState> => ({
  expanded: [""],
  selection: [],
  checked: [],
  multiSelect: false,
  anchorIndex: null,
  focusPath: "",
  focusStack: [],
  mobileSnapshotDrawerOpen: state.isDesktop
    ? false
    : state.mobileSnapshotDrawerOpen,
})

const commonHandlers = {
  SET_VIEWPORT: (
    state: DiskGrowthState,
    event: Extract<DiskGrowthEvent, { readonly type: "SET_VIEWPORT" }>
  ): DiskGrowthState => {
    if (state.isDesktop === event.isDesktop) return state
    return {
      ...state,
      isDesktop: event.isDesktop,
      mobileSnapshotDrawerOpen: event.isDesktop
        ? false
        : state.mobileSnapshotDrawerOpen,
    }
  },

  SYNC_SNAPSHOTS: (
    state: DiskGrowthState,
    event: Extract<DiskGrowthEvent, { readonly type: "SYNC_SNAPSHOTS" }>
  ): DiskGrowthState => ({
    ...state,
    snapshots: event.snapshots,
    snapshotsLoading: event.loading ?? false,
  }),

  SET_VIEW: (
    state: DiskGrowthState,
    event: Extract<DiskGrowthEvent, { readonly type: "SET_VIEW" }>
  ): DiskGrowthState => {
    const nextSort = DEFAULT_SORT_BY_VIEW[event.view]
    if (
      state.view === event.view &&
      state.sortKey === nextSort &&
      state.descending
    ) {
      return state
    }
    return {
      ...state,
      view: event.view,
      sortKey: nextSort,
      descending: true,
    }
  },

  SET_SORT: (
    state: DiskGrowthState,
    event: Extract<DiskGrowthEvent, { readonly type: "SET_SORT" }>
  ): DiskGrowthState =>
    state.sortKey === event.key
      ? { ...state, descending: !state.descending }
      : { ...state, sortKey: event.key, descending: true },

  TOGGLE_EXPANDED: (
    state: DiskGrowthState,
    event: Extract<DiskGrowthEvent, { readonly type: "TOGGLE_EXPANDED" }>
  ): DiskGrowthState => {
    if (event.path === "") return state
    if (state.expanded.includes(event.path)) {
      return {
        ...state,
        expanded: state.expanded.filter(
          (item) => item !== event.path && !item.startsWith(`${event.path}/`)
        ),
      }
    }
    return {
      ...state,
      expanded: [...state.expanded, event.path],
    }
  },

  COLLAPSE_ALL: (state: DiskGrowthState): DiskGrowthState =>
    state.expanded.length === 1 && state.expanded[0] === ""
      ? state
      : { ...state, expanded: [""] },

  SET_KEYWORD: (
    state: DiskGrowthState,
    event: Extract<DiskGrowthEvent, { readonly type: "SET_KEYWORD" }>
  ): DiskGrowthState =>
    state.keyword === event.keyword
      ? state
      : { ...state, keyword: event.keyword },

  OPEN_MOBILE_DRAWER: (state: DiskGrowthState): DiskGrowthState => {
    if (
      state.isDesktop ||
      state.mobileSnapshotDrawerOpen ||
      state.overlay.kind !== "none"
    ) {
      return state
    }
    return { ...state, mobileSnapshotDrawerOpen: true }
  },

  CLOSE_MOBILE_DRAWER: (state: DiskGrowthState): DiskGrowthState =>
    state.mobileSnapshotDrawerOpen
      ? { ...state, mobileSnapshotDrawerOpen: false }
      : state,

  SELECT_SNAPSHOT: (
    state: DiskGrowthState,
    event: Extract<DiskGrowthEvent, { readonly type: "SELECT_SNAPSHOT" }>
  ): DiskGrowthState => {
    const index = state.snapshots.findIndex((item) => item.id === event.id)
    if (index < 0) return state
    if (state.multiSelect) {
      const anchor = state.anchorIndex ?? index
      const from = Math.min(anchor, index)
      const to = Math.max(anchor, index)
      const ids = state.snapshots
        .slice(from, to + 1)
        .map((snapshot) => snapshot.id)
      return {
        ...state,
        anchorIndex: anchor,
        checked: ids,
        selection: ids,
      }
    }
    if (
      state.selection.length === 1 &&
      state.selection[0] === event.id &&
      state.checked.length === 1 &&
      state.checked[0] === event.id
    ) {
      return state
    }
    return {
      ...state,
      selection: [event.id],
      checked: [event.id],
    }
  },

  ENTER_MULTI_SELECT: (
    state: DiskGrowthState,
    event: Extract<DiskGrowthEvent, { readonly type: "ENTER_MULTI_SELECT" }>
  ): DiskGrowthState => {
    const target = state.snapshots[event.index]
    if (!target) return state
    return {
      ...state,
      multiSelect: true,
      anchorIndex: event.index,
      checked: [target.id],
      selection: [target.id],
    }
  },

  SELECT_MULTI_RANGE: (
    state: DiskGrowthState,
    event: Extract<DiskGrowthEvent, { readonly type: "SELECT_MULTI_RANGE" }>
  ): DiskGrowthState => {
    if (!state.multiSelect) return state
    if (event.index < 0 || event.index >= state.snapshots.length) return state
    const anchor = state.anchorIndex ?? event.index
    const from = Math.min(anchor, event.index)
    const to = Math.max(anchor, event.index)
    const ids = state.snapshots
      .slice(from, to + 1)
      .map((snapshot) => snapshot.id)
    return {
      ...state,
      anchorIndex: anchor,
      checked: ids,
      selection: ids,
    }
  },

  EXIT_MULTI_SELECT: (state: DiskGrowthState): DiskGrowthState => {
    if (
      !state.multiSelect &&
      state.checked.length === 0 &&
      state.anchorIndex === null &&
      state.selection.length === 0
    ) {
      return state
    }
    return {
      ...state,
      multiSelect: false,
      checked: [],
      anchorIndex: null,
      selection: [],
    }
  },

  ENTER_FOCUS: (
    state: DiskGrowthState,
    event: Extract<DiskGrowthEvent, { readonly type: "ENTER_FOCUS" }>
  ): DiskGrowthState => {
    if (event.path === "" || event.path === state.focusPath) return state
    return {
      ...state,
      focusStack: [...state.focusStack, state.focusPath],
      focusPath: event.path,
    }
  },

  LEAVE_FOCUS: (state: DiskGrowthState): DiskGrowthState => {
    if (state.focusStack.length === 0) return state
    const nextStack = state.focusStack.slice(0, -1)
    const previous = state.focusStack[state.focusStack.length - 1] ?? ""
    return {
      ...state,
      focusPath: previous,
      focusStack: nextStack,
    }
  },

  START_MANUAL_SCAN: (state: DiskGrowthState): DiskGrowthState => {
    if (state.scanBusy) return state
    return {
      ...state,
      scanBusy: true,
    }
  },

  SCAN_ACCEPTED: (
    state: DiskGrowthState,
    event: Extract<DiskGrowthEvent, { readonly type: "SCAN_ACCEPTED" }>
  ): DiskGrowthState => ({
    ...state,
    scanBusy: true,
    activeScanTask: {
      taskId: event.taskId,
      status: "running",
      stage: event.stage,
      bytesDone: 0,
    },
  }),

  SCAN_PROGRESS: (
    state: DiskGrowthState,
    event: Extract<DiskGrowthEvent, { readonly type: "SCAN_PROGRESS" }>
  ): DiskGrowthState => {
    if (!state.activeScanTask) return state
    return {
      ...state,
      activeScanTask: {
        ...state.activeScanTask,
        stage: event.stage,
        bytesDone: event.bytesDone,
      },
    }
  },

  SCAN_COMPLETED: (
    state: DiskGrowthState,
    event: Extract<DiskGrowthEvent, { readonly type: "SCAN_COMPLETED" }>
  ): DiskGrowthState => ({
    ...state,
    ...resetSnapshotLocalState(state),
    scanBusy: false,
    activeScanTask: null,
    lastNotice: event.result.saved
      ? `已生成快照 #${event.result.snapshotId}`
      : describeManualScanResult(event.result),
  }),

  SCAN_FAILED: (
    state: DiskGrowthState,
    event: Extract<DiskGrowthEvent, { readonly type: "SCAN_FAILED" }>
  ): DiskGrowthState => {
    if (!state.scanBusy && state.activeScanTask === null) return state
    return {
      ...state,
      scanBusy: false,
      activeScanTask: null,
      lastNotice: event.message,
    }
  },

  REQUEST_REVEAL_ENTRY: (state: DiskGrowthState): DiskGrowthState => {
    if (state.revealBusy) return state
    return { ...state, revealBusy: true }
  },

  REVEAL_ENTRY_DONE: (
    state: DiskGrowthState,
    event: Extract<DiskGrowthEvent, { readonly type: "REVEAL_ENTRY_DONE" }>
  ): DiskGrowthState => {
    if (!state.revealBusy) return state
    return {
      ...state,
      revealBusy: false,
      lastNotice: event.message,
    }
  },

  DELETE_SCANS_OK: (
    state: DiskGrowthState,
    event: Extract<DiskGrowthEvent, { readonly type: "DELETE_SCANS_OK" }>
  ): DiskGrowthState => {
    const isDeleteOverlay =
      state.overlay.kind === "confirmDeleteSnapshot" ||
      state.overlay.kind === "confirmMergeSnapshots"
    if (!state.deleteScansBusy && !isDeleteOverlay) return state
    return {
      ...state,
      ...resetSnapshotLocalState(state),
      snapshots: event.remainingSnapshots ?? state.snapshots,
      deleteScansBusy: false,
      overlay: isDeleteOverlay ? { kind: "none" } : state.overlay,
      lastNotice:
        event.removed === 0
          ? "指定的快照已不存在"
          : `已删除 ${event.removed} 份快照，相邻快照的差值已自动跨过被删区间`,
    }
  },

  DELETE_SCANS_ERR: (
    state: DiskGrowthState,
    event: Extract<DiskGrowthEvent, { readonly type: "DELETE_SCANS_ERR" }>
  ): DiskGrowthState => {
    const isDeleteOverlay =
      state.overlay.kind === "confirmDeleteSnapshot" ||
      state.overlay.kind === "confirmMergeSnapshots"
    if (!state.deleteScansBusy && !isDeleteOverlay) return state
    return {
      ...state,
      deleteScansBusy: false,
      overlay:
        isDeleteOverlay && state.overlay.submitting
          ? { ...state.overlay, submitting: false }
          : state.overlay,
      lastNotice: event.message,
    }
  },

  TRASH_ENTRY_OK: (
    state: DiskGrowthState,
    event: Extract<DiskGrowthEvent, { readonly type: "TRASH_ENTRY_OK" }>
  ): DiskGrowthState => {
    const isTrashOverlay = state.overlay.kind === "confirmTrashEntry"
    if (!state.trashBusy && !isTrashOverlay) return state
    return {
      ...state,
      trashBusy: false,
      overlay: isTrashOverlay ? { kind: "none" } : state.overlay,
      lastNotice: event.message,
    }
  },

  TRASH_ENTRY_ERR: (
    state: DiskGrowthState,
    event: Extract<DiskGrowthEvent, { readonly type: "TRASH_ENTRY_ERR" }>
  ): DiskGrowthState => {
    const isTrashOverlay = state.overlay.kind === "confirmTrashEntry"
    if (!state.trashBusy && !isTrashOverlay) return state
    return {
      ...state,
      trashBusy: false,
      overlay:
        isTrashOverlay && state.overlay.submitting
          ? { ...state.overlay, submitting: false }
          : state.overlay,
      lastNotice: event.message,
    }
  },
}

const closeOverlayIfIdle = (state: DiskGrowthState): DiskGrowthState => {
  if (state.overlay.kind === "none" || isOverlaySubmitting(state.overlay)) {
    return state
  }
  return { ...state, overlay: { kind: "none" } }
}

export const transitionDiskGrowth = createStateTable<
  DiskGrowthState,
  DiskGrowthEvent,
  DiskGrowthOverlay["kind"]
>({
  getMode: (state) => state.overlay.kind,
  onAny: commonHandlers,
  states: {
    none: {
      OPEN_DELETE_SNAPSHOT: (state, event) => {
        if (!state.snapshots.some((item) => item.id === event.id)) return state
        return {
          ...state,
          overlay: {
            kind: "confirmDeleteSnapshot",
            id: event.id,
            label: event.label,
            submitting: false,
          },
        }
      },
      OPEN_MERGE_SNAPSHOTS: (state) => {
        if (!state.multiSelect) return state
        const plan = computeMergePlan(state.snapshots, state.checked)
        if (!plan) return state
        return {
          ...state,
          overlay: {
            kind: "confirmMergeSnapshots",
            keepId: plan.keepId,
            deleteIds: plan.deleteIds,
            submitting: false,
          },
        }
      },
      OPEN_TRASH_ENTRY: (state, event) => {
        if (event.path.trim().length === 0) return state
        return {
          ...state,
          overlay: {
            kind: "confirmTrashEntry",
            path: event.path,
            submitting: false,
          },
        }
      },
    },

    confirmDeleteSnapshot: {
      CONFIRM_OVERLAY: (state) => {
        if (
          state.overlay.kind !== "confirmDeleteSnapshot" ||
          state.overlay.submitting ||
          state.scanBusy ||
          state.deleteScansBusy
        ) {
          return state
        }
        return {
          ...state,
          deleteScansBusy: true,
          overlay: { ...state.overlay, submitting: true },
        }
      },
      CLOSE_OVERLAY: closeOverlayIfIdle,
    },

    confirmMergeSnapshots: {
      CONFIRM_OVERLAY: (state) => {
        if (
          state.overlay.kind !== "confirmMergeSnapshots" ||
          state.overlay.submitting ||
          state.scanBusy ||
          state.deleteScansBusy
        ) {
          return state
        }
        return {
          ...state,
          deleteScansBusy: true,
          multiSelect: false,
          checked: [],
          anchorIndex: null,
          selection: [],
          overlay: { ...state.overlay, submitting: true },
        }
      },
      CLOSE_OVERLAY: closeOverlayIfIdle,
    },

    confirmTrashEntry: {
      CONFIRM_OVERLAY: (state) => {
        if (
          state.overlay.kind !== "confirmTrashEntry" ||
          state.overlay.submitting ||
          state.trashBusy
        ) {
          return state
        }
        return {
          ...state,
          trashBusy: true,
          overlay: { ...state.overlay, submitting: true },
        }
      },
      CLOSE_OVERLAY: closeOverlayIfIdle,
    },
  },
})

export const createDiskGrowthStore = (patch?: Partial<DiskGrowthState>) =>
  createStore(createInitialDiskGrowthState(patch), transitionDiskGrowth)
