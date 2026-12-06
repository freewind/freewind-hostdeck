/**
 * 进程管理页（Processes）纯函数状态机（SSOT）。
 *
 * 按 `terminateFlow.kind`（idle / confirming / submitting）分表管理危险操作：
 * 1. `idle` 下允许打开终止确认弹窗（空目标或全不存在的目标直接忽略，返回原引用）；
 * 2. `confirming` 下可取消回 `idle` 或确认进入 `submitting`（关闭弹窗并激活 `killBusy` 防重入锁）；
 * 3. `submitting` 下禁止再次打开终止弹窗或重复确认提交；仅 `KILL_OK` / `KILL_ERR` 可结束本轮；
 * 4. `KILL_OK` 立即将成功结束的 PID 从 `processes` 摘除，若有成功项则递增 `refreshRequestSeq` 触发同步重采样；
 * 5. 无意义事件（如重复设置相同 scope/search/autoRefresh）原样返回上一状态引用。
 */

import { createStateTable, createStore } from "../../_shared/machine"
import {
  defaultDescendingForSortKey,
  filterProcesses,
  type ProcessEntry,
  sortProcesses,
  summarizeKillResults,
} from "./protocol"
import type { ProcessesEvent, ProcessesState, TerminateFlowMode } from "./types"

export const createInitialProcessesState = (
  patch?: Partial<ProcessesState>
): ProcessesState => ({
  listLoading: true,
  listFetching: false,
  processes: [],
  overview: null,
  currentUser: "",
  listError: null,
  updatedAtMs: 0,
  nowMs: 0,
  scope: "all",
  search: "",
  autoRefresh: true,
  resourcesOpen: false,
  sortKey: "cpu",
  sortDescending: true,
  checkedPids: [],
  selectedPid: null,
  terminateFlow: { kind: "idle" },
  lastKillFeedback: null,
  lastKillError: null,
  refreshRequestSeq: 0,
  ...patch,
})

const sameNumberArray = (
  left: readonly number[],
  right: readonly number[]
): boolean =>
  left.length === right.length &&
  left.every((value, index) => value === right[index])

const resolveTargetEntries = (
  processes: readonly ProcessEntry[],
  pids: readonly number[]
): readonly ProcessEntry[] => {
  const seen = new Set<number>()
  const targets: ProcessEntry[] = []
  for (const pid of pids) {
    if (seen.has(pid)) continue
    seen.add(pid)
    const found = processes.find((item) => item.pid === pid)
    if (found !== undefined) targets.push(found)
  }
  return targets
}

const commonHandlers = {
  LIST_FETCH_START: (state: ProcessesState): ProcessesState =>
    state.listFetching ? state : { ...state, listFetching: true },

  LIST_OK: (
    state: ProcessesState,
    event: Extract<ProcessesEvent, { readonly type: "LIST_OK" }>
  ): ProcessesState => ({
    ...state,
    listLoading: false,
    listFetching: false,
    processes: event.processes,
    overview: event.overview,
    currentUser: event.currentUser,
    listError: null,
    updatedAtMs: event.updatedAtMs,
    nowMs: Math.max(state.nowMs, event.updatedAtMs),
  }),

  LIST_ERR: (
    state: ProcessesState,
    event: Extract<ProcessesEvent, { readonly type: "LIST_ERR" }>
  ): ProcessesState =>
    !state.listLoading &&
    !state.listFetching &&
    state.listError === event.message
      ? state
      : {
          ...state,
          listLoading: false,
          listFetching: false,
          listError: event.message,
        },

  TICK_CLOCK: (
    state: ProcessesState,
    event: Extract<ProcessesEvent, { readonly type: "TICK_CLOCK" }>
  ): ProcessesState =>
    event.nowMs === state.nowMs ? state : { ...state, nowMs: event.nowMs },

  SET_SCOPE: (
    state: ProcessesState,
    event: Extract<ProcessesEvent, { readonly type: "SET_SCOPE" }>
  ): ProcessesState =>
    state.scope === event.scope ? state : { ...state, scope: event.scope },

  SET_SEARCH: (
    state: ProcessesState,
    event: Extract<ProcessesEvent, { readonly type: "SET_SEARCH" }>
  ): ProcessesState =>
    state.search === event.search ? state : { ...state, search: event.search },

  SET_AUTO_REFRESH: (
    state: ProcessesState,
    event: Extract<ProcessesEvent, { readonly type: "SET_AUTO_REFRESH" }>
  ): ProcessesState =>
    state.autoRefresh === event.enabled
      ? state
      : { ...state, autoRefresh: event.enabled },

  TOGGLE_AUTO_REFRESH: (state: ProcessesState): ProcessesState => ({
    ...state,
    autoRefresh: !state.autoRefresh,
  }),

  REQUEST_REFRESH: (state: ProcessesState): ProcessesState => ({
    ...state,
    refreshRequestSeq: state.refreshRequestSeq + 1,
  }),

  SET_RESOURCES_OPEN: (
    state: ProcessesState,
    event: Extract<ProcessesEvent, { readonly type: "SET_RESOURCES_OPEN" }>
  ): ProcessesState =>
    state.resourcesOpen === event.open
      ? state
      : { ...state, resourcesOpen: event.open },

  TOGGLE_RESOURCES_OPEN: (state: ProcessesState): ProcessesState => ({
    ...state,
    resourcesOpen: !state.resourcesOpen,
  }),

  SET_SORT: (
    state: ProcessesState,
    event: Extract<ProcessesEvent, { readonly type: "SET_SORT" }>
  ): ProcessesState =>
    state.sortKey === event.key
      ? { ...state, sortDescending: !state.sortDescending }
      : {
          ...state,
          sortKey: event.key,
          sortDescending: defaultDescendingForSortKey(event.key),
        },

  TOGGLE_CHECKED: (
    state: ProcessesState,
    event: Extract<ProcessesEvent, { readonly type: "TOGGLE_CHECKED" }>
  ): ProcessesState => {
    const exists = state.checkedPids.includes(event.pid)
    if (event.checked && exists) return state
    if (!event.checked && !exists) return state
    return {
      ...state,
      checkedPids: event.checked
        ? [...state.checkedPids, event.pid]
        : state.checkedPids.filter((item) => item !== event.pid),
    }
  },

  SET_CHECKED_ALL_VISIBLE: (
    state: ProcessesState,
    event: Extract<ProcessesEvent, { readonly type: "SET_CHECKED_ALL_VISIBLE" }>
  ): ProcessesState => {
    if (!event.checked) {
      return state.checkedPids.length === 0
        ? state
        : { ...state, checkedPids: [] }
    }
    const visibleRows = sortProcesses(
      filterProcesses(
        state.processes,
        state.scope,
        state.search,
        state.currentUser
      ),
      state.sortKey,
      state.sortDescending
    )
    const nextPids = visibleRows.map((item) => item.pid)
    return sameNumberArray(state.checkedPids, nextPids)
      ? state
      : { ...state, checkedPids: nextPids }
  },

  CLEAR_CHECKED: (state: ProcessesState): ProcessesState =>
    state.checkedPids.length === 0 ? state : { ...state, checkedPids: [] },

  SELECT_PROCESS: (
    state: ProcessesState,
    event: Extract<ProcessesEvent, { readonly type: "SELECT_PROCESS" }>
  ): ProcessesState =>
    state.selectedPid === event.pid
      ? state
      : { ...state, selectedPid: event.pid },
}

const openConfirmFlow = (
  state: ProcessesState,
  event: Extract<ProcessesEvent, { readonly type: "REQUEST_TERMINATE" }>
): ProcessesState => {
  const targets = resolveTargetEntries(state.processes, event.pids)
  if (targets.length === 0) return state
  return {
    ...state,
    terminateFlow: {
      kind: "confirming",
      items: targets,
      force: event.force,
    },
  }
}

export const transitionProcesses = createStateTable<
  ProcessesState,
  ProcessesEvent,
  TerminateFlowMode
>({
  getMode: (state) => state.terminateFlow.kind,
  onAny: commonHandlers,
  states: {
    idle: {
      REQUEST_TERMINATE: openConfirmFlow,
    },
    confirming: {
      REQUEST_TERMINATE: openConfirmFlow,
      CANCEL_TERMINATE: (state) => ({
        ...state,
        terminateFlow: { kind: "idle" },
      }),
      CONFIRM_TERMINATE: (state) => {
        if (state.terminateFlow.kind !== "confirming") return state
        return {
          ...state,
          terminateFlow: {
            kind: "submitting",
            items: state.terminateFlow.items,
            force: state.terminateFlow.force,
          },
          lastKillError: null,
        }
      },
    },
    submitting: {
      // 提交期间防重入：忽略重复请求终止、取消和再次确认，仅等待 KILL_OK / KILL_ERR。
      KILL_OK: (state, event) => {
        if (state.terminateFlow.kind !== "submitting") return state
        const namesByPid: Record<number, string> = {}
        for (const item of state.terminateFlow.items) {
          namesByPid[item.pid] = item.name
        }
        const summary = summarizeKillResults(
          event.results,
          namesByPid,
          state.terminateFlow.force
        )
        const finishedSet = new Set(summary.succeededPids)
        const nextProcesses =
          finishedSet.size === 0
            ? state.processes
            : state.processes.filter((item) => !finishedSet.has(item.pid))

        return {
          ...state,
          processes: nextProcesses,
          terminateFlow: { kind: "idle" },
          lastKillFeedback: summary,
          lastKillError: null,
          refreshRequestSeq:
            finishedSet.size > 0
              ? state.refreshRequestSeq + 1
              : state.refreshRequestSeq,
        }
      },
      KILL_ERR: (state, event) => ({
        ...state,
        terminateFlow: { kind: "idle" },
        lastKillError: event.message,
      }),
    },
  },
})

export const createProcessesStore = (patch?: Partial<ProcessesState>) =>
  createStore(createInitialProcessesState(patch), transitionProcesses)
