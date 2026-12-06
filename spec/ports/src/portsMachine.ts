/**
 * 端口管理页（Ports）纯函数状态机（SSOT）。
 *
 * 按 `killFlow.kind`（idle / confirming / submitting）分表管理结束进程二次确认与防重入：
 * 1. `idle` 下允许打开二次确认弹窗（`pids` 为空时忽略并返回原引用）；
 * 2. `confirming` 下可取消/返回键关闭回 `idle`，或确认进入 `submitting`（锁住取消与重入）；
 * 3. `submitting` 下禁止取消、关闭遮罩、重复打开或重复确认；
 *    - `KILL_OK` 关闭弹窗、汇总已结束与跳过数量、并递增 `refreshRequestSeq` 触发刷新；
 *    - `KILL_ERR` 退回 `confirming` 保留上下文并记录错误（对应 `useDialogSubmit`）；
 * 4. 无意义事件（如重复设置相同筛选/搜索/视图/自动刷新）原样返回上一状态引用。
 */

import { createStateTable, createStore } from "../../_shared/machine"
import {
  defaultDescendingForPortSortKey,
  PORTS_LIMITS,
  summarizePortKillResults,
} from "./protocol"
import type { PortKillFlowMode, PortsEvent, PortsState } from "./types"

export const createInitialPortsState = (
  patch?: Partial<PortsState>
): PortsState => ({
  isDesktop: false,
  mobileFilterOpen: false,
  bindingsLoading: true,
  bindings: [],
  bindingsError: null,
  updatedAtMs: null,
  view: "all",
  search: "",
  protocol: "all",
  scope: "all",
  exposure: "all",
  expandedPorts: [...PORTS_LIMITS.defaultExpandedPorts],
  selectedPort: null,
  autoRefresh: true,
  sortKey: "port",
  sortDescending: false,
  killFlow: { kind: "idle" },
  refreshRequestSeq: 0,
  lastNotice: null,
  lastKillOutcome: null,
  lastKillError: null,
  ...patch,
})

const commonHandlers = {
  SET_DESKTOP: (
    state: PortsState,
    event: Extract<PortsEvent, { readonly type: "SET_DESKTOP" }>
  ): PortsState =>
    state.isDesktop === event.isDesktop
      ? state
      : {
          ...state,
          isDesktop: event.isDesktop,
          mobileFilterOpen: event.isDesktop ? false : state.mobileFilterOpen,
        },

  SET_MOBILE_FILTER_OPEN: (
    state: PortsState,
    event: Extract<PortsEvent, { readonly type: "SET_MOBILE_FILTER_OPEN" }>
  ): PortsState => {
    if (state.isDesktop) return state
    if (state.mobileFilterOpen === event.open) return state
    return { ...state, mobileFilterOpen: event.open }
  },

  BINDINGS_OK: (
    state: PortsState,
    event: Extract<PortsEvent, { readonly type: "BINDINGS_OK" }>
  ): PortsState => ({
    ...state,
    bindingsLoading: false,
    bindings: event.bindings,
    bindingsError: null,
    updatedAtMs: event.updatedAtMs,
  }),

  BINDINGS_ERR: (
    state: PortsState,
    event: Extract<PortsEvent, { readonly type: "BINDINGS_ERR" }>
  ): PortsState =>
    !state.bindingsLoading && state.bindingsError === event.message
      ? state
      : {
          ...state,
          bindingsLoading: false,
          bindingsError: event.message,
        },

  REQUEST_REFRESH: (state: PortsState): PortsState => ({
    ...state,
    refreshRequestSeq: state.refreshRequestSeq + 1,
    lastNotice: "端口列表已更新",
  }),

  SET_VIEW: (
    state: PortsState,
    event: Extract<PortsEvent, { readonly type: "SET_VIEW" }>
  ): PortsState =>
    state.view === event.view ? state : { ...state, view: event.view },

  SET_SEARCH: (
    state: PortsState,
    event: Extract<PortsEvent, { readonly type: "SET_SEARCH" }>
  ): PortsState =>
    state.search === event.search ? state : { ...state, search: event.search },

  SET_PROTOCOL: (
    state: PortsState,
    event: Extract<PortsEvent, { readonly type: "SET_PROTOCOL" }>
  ): PortsState =>
    state.protocol === event.protocol
      ? state
      : { ...state, protocol: event.protocol },

  SET_SCOPE: (
    state: PortsState,
    event: Extract<PortsEvent, { readonly type: "SET_SCOPE" }>
  ): PortsState =>
    state.scope === event.scope ? state : { ...state, scope: event.scope },

  SET_EXPOSURE: (
    state: PortsState,
    event: Extract<PortsEvent, { readonly type: "SET_EXPOSURE" }>
  ): PortsState =>
    state.exposure === event.exposure
      ? state
      : { ...state, exposure: event.exposure },

  TOGGLE_EXPANDED: (
    state: PortsState,
    event: Extract<PortsEvent, { readonly type: "TOGGLE_EXPANDED" }>
  ): PortsState => ({
    ...state,
    expandedPorts: state.expandedPorts.includes(event.port)
      ? state.expandedPorts.filter((item) => item !== event.port)
      : [...state.expandedPorts, event.port],
  }),

  SELECT_PORT: (
    state: PortsState,
    event: Extract<PortsEvent, { readonly type: "SELECT_PORT" }>
  ): PortsState =>
    state.selectedPort === event.port
      ? state
      : { ...state, selectedPort: event.port },

  SET_AUTO_REFRESH: (
    state: PortsState,
    event: Extract<PortsEvent, { readonly type: "SET_AUTO_REFRESH" }>
  ): PortsState =>
    state.autoRefresh === event.enabled
      ? state
      : { ...state, autoRefresh: event.enabled },

  SET_SORT: (
    state: PortsState,
    event: Extract<PortsEvent, { readonly type: "SET_SORT" }>
  ): PortsState =>
    state.sortKey === event.key
      ? { ...state, sortDescending: !state.sortDescending }
      : {
          ...state,
          sortKey: event.key,
          sortDescending: defaultDescendingForPortSortKey(event.key),
        },
}

const openKillConfirm = (
  state: PortsState,
  event: Extract<PortsEvent, { readonly type: "REQUEST_KILL" }>
): PortsState => {
  if (event.pids.length === 0) return state
  return {
    ...state,
    killFlow: {
      kind: "confirming",
      port: event.port,
      pids: event.pids,
      processNames: event.processNames,
    },
  }
}

export const transitionPorts = createStateTable<
  PortsState,
  PortsEvent,
  PortKillFlowMode
>({
  getMode: (state) => state.killFlow.kind,
  onAny: commonHandlers,
  states: {
    idle: {
      REQUEST_KILL: openKillConfirm,
    },
    confirming: {
      REQUEST_KILL: openKillConfirm,
      CANCEL_KILL: (state) => ({
        ...state,
        killFlow: { kind: "idle" },
      }),
      CLOSE_TOP_OVERLAY: (state) => ({
        ...state,
        killFlow: { kind: "idle" },
      }),
      CONFIRM_KILL: (state) => {
        if (state.killFlow.kind !== "confirming") return state
        return {
          ...state,
          killFlow: {
            kind: "submitting",
            port: state.killFlow.port,
            pids: state.killFlow.pids,
            processNames: state.killFlow.processNames,
          },
          lastKillError: null,
        }
      },
    },
    submitting: {
      // 提交期防重入：忽略重复请求、取消、关闭浮层与重复确认。
      KILL_OK: (state, event) => {
        if (state.killFlow.kind !== "submitting") return state
        const outcome = summarizePortKillResults(
          state.killFlow.port,
          state.killFlow.pids,
          event.results
        )
        return {
          ...state,
          killFlow: { kind: "idle" },
          lastKillOutcome: outcome,
          lastKillError: null,
          refreshRequestSeq: state.refreshRequestSeq + 1,
        }
      },
      KILL_ERR: (state, event) => {
        if (state.killFlow.kind !== "submitting") return state
        return {
          ...state,
          killFlow: {
            kind: "confirming",
            port: state.killFlow.port,
            pids: state.killFlow.pids,
            processNames: state.killFlow.processNames,
          },
          lastKillError: event.message,
        }
      },
    },
  },
})

export const createPortsStore = (patch?: Partial<PortsState>) =>
  createStore(createInitialPortsState(patch), transitionPorts)
