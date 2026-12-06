/**
 * 概览页（Dashboard）纯函数状态机（SSOT）。
 *
 * 按 `refreshMode`（polling / paused）分表管理轮询状态：
 * 1. 暂停状态下，三路查询轮询间隔全部派生为 null，但手动刷新、排序切换、查看跳转仍可用；
 * 2. 点击同列排序键切换升降序，切换到新列时固定重置为降序（与 store.ts 保持一致）；
 * 3. 无意义事件（如在已暂停状态下再发 `SET_PAUSED(true)`）原样返回上一状态引用。
 */

import { createStateTable, createStore } from "../../_shared/machine"
import type {
  DashboardEvent,
  DashboardRefreshMode,
  DashboardState,
} from "./types"

export const createInitialDashboardState = (
  patch?: Partial<DashboardState>
): DashboardState => ({
  refreshMode: "polling",
  overviewPending: true,
  overview: null,
  overviewError: null,
  processes: [],
  processesError: null,
  ports: [],
  portsError: null,
  processSortKey: "cpu",
  processDescending: true,
  refreshRequestSeq: 0,
  lastNavigatedFeature: null,
  ...patch,
})

const commonHandlers = {
  SET_PROCESS_SORT: (
    state: DashboardState,
    event: Extract<DashboardEvent, { readonly type: "SET_PROCESS_SORT" }>
  ): DashboardState =>
    state.processSortKey === event.key
      ? { ...state, processDescending: !state.processDescending }
      : { ...state, processSortKey: event.key, processDescending: true },

  REQUEST_REFRESH: (state: DashboardState): DashboardState => ({
    ...state,
    refreshRequestSeq: state.refreshRequestSeq + 1,
  }),

  OVERVIEW_OK: (
    state: DashboardState,
    event: Extract<DashboardEvent, { readonly type: "OVERVIEW_OK" }>
  ): DashboardState => ({
    ...state,
    overviewPending: false,
    overview: event.overview,
    overviewError: null,
  }),

  OVERVIEW_ERR: (
    state: DashboardState,
    event: Extract<DashboardEvent, { readonly type: "OVERVIEW_ERR" }>
  ): DashboardState =>
    !state.overviewPending && state.overviewError === event.message
      ? state
      : {
          ...state,
          overviewPending: false,
          overviewError: event.message,
        },

  PROCESSES_OK: (
    state: DashboardState,
    event: Extract<DashboardEvent, { readonly type: "PROCESSES_OK" }>
  ): DashboardState => ({
    ...state,
    processes: event.processes,
    processesError: null,
  }),

  PROCESSES_ERR: (
    state: DashboardState,
    event: Extract<DashboardEvent, { readonly type: "PROCESSES_ERR" }>
  ): DashboardState =>
    state.processesError === event.message
      ? state
      : { ...state, processesError: event.message },

  PORTS_OK: (
    state: DashboardState,
    event: Extract<DashboardEvent, { readonly type: "PORTS_OK" }>
  ): DashboardState => ({
    ...state,
    ports: event.ports,
    portsError: null,
  }),

  PORTS_ERR: (
    state: DashboardState,
    event: Extract<DashboardEvent, { readonly type: "PORTS_ERR" }>
  ): DashboardState =>
    state.portsError === event.message
      ? state
      : { ...state, portsError: event.message },

  NAVIGATE_FEATURE: (
    state: DashboardState,
    event: Extract<DashboardEvent, { readonly type: "NAVIGATE_FEATURE" }>
  ): DashboardState =>
    state.lastNavigatedFeature === event.feature
      ? state
      : { ...state, lastNavigatedFeature: event.feature },
}

export const transitionDashboard = createStateTable<
  DashboardState,
  DashboardEvent,
  DashboardRefreshMode
>({
  getMode: (state) => state.refreshMode,
  onAny: commonHandlers,
  states: {
    polling: {
      TOGGLE_PAUSED: (state) => ({ ...state, refreshMode: "paused" }),
      SET_PAUSED: (state, event) =>
        event.paused ? { ...state, refreshMode: "paused" } : state,
    },
    paused: {
      TOGGLE_PAUSED: (state) => ({ ...state, refreshMode: "polling" }),
      SET_PAUSED: (state, event) =>
        event.paused ? state : { ...state, refreshMode: "polling" },
    },
  },
})

export const createDashboardStore = (patch?: Partial<DashboardState>) =>
  createStore(createInitialDashboardState(patch), transitionDashboard)
