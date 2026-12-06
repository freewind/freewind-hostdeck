/**
 * 硬件页（Hardware）纯函数状态机（SSOT）。
 *
 * 按 `mode`（loading / ready / error）分表：
 * 1. `isFetching === true` 时重复点击刷新为无意义事件，原样返回上一状态引用；
 * 2. 尚未拿到 `data` 时，复制、导出与切换敏感字段均原样返回上一状态引用；
 * 3. `ready` 状态下刷新失败时保留已展示的历史 `data` 同时展示错误横幅，不抹除已有视野；
 * 4. 敏感字段显隐仅记录在 `revealedKeys`，导出/复制文本始终保持全脱敏。
 */

import { createStateTable, createStore } from "../../_shared/machine"
import type { HardwareEvent, HardwareLoadMode, HardwareState } from "./types"

export const createInitialHardwareState = (
  patch?: Partial<HardwareState>
): HardwareState => ({
  mode: "loading",
  isFetching: true,
  data: null,
  error: null,
  collapsedGroups: [],
  revealedKeys: [],
  clipboardStatus: "idle",
  exportCount: 0,
  ...patch,
})

const toggleItem = <T extends string>(
  items: readonly T[],
  target: T
): readonly T[] =>
  items.includes(target)
    ? items.filter((item) => item !== target)
    : [...items, target]

const commonHandlers = {
  LOAD_OK: (
    state: HardwareState,
    event: Extract<HardwareEvent, { readonly type: "LOAD_OK" }>
  ): HardwareState => ({
    ...state,
    mode: "ready",
    isFetching: false,
    data: event.data,
    error: null,
  }),

  LOAD_ERR: (
    state: HardwareState,
    event: Extract<HardwareEvent, { readonly type: "LOAD_ERR" }>
  ): HardwareState => ({
    ...state,
    mode: state.data !== null ? "ready" : "error",
    isFetching: false,
    error: event.message,
  }),

  REQUEST_REFRESH: (state: HardwareState): HardwareState => {
    if (state.isFetching) return state
    return {
      ...state,
      mode: state.data !== null ? "ready" : "loading",
      isFetching: true,
    }
  },
}

const readyDataHandlers = {
  TOGGLE_GROUP: (
    state: HardwareState,
    event: Extract<HardwareEvent, { readonly type: "TOGGLE_GROUP" }>
  ): HardwareState => ({
    ...state,
    collapsedGroups: toggleItem(state.collapsedGroups, event.group),
  }),

  TOGGLE_SENSITIVE: (
    state: HardwareState,
    event: Extract<HardwareEvent, { readonly type: "TOGGLE_SENSITIVE" }>
  ): HardwareState => {
    const key = event.key.trim()
    if (key.length === 0) return state
    return {
      ...state,
      revealedKeys: toggleItem(state.revealedKeys, key),
    }
  },

  HIDE_ALL_SENSITIVE: (state: HardwareState): HardwareState =>
    state.revealedKeys.length === 0 ? state : { ...state, revealedKeys: [] },

  COPY_OK: (state: HardwareState): HardwareState =>
    state.data === null ? state : { ...state, clipboardStatus: "copied" },

  COPY_ERR: (state: HardwareState): HardwareState =>
    state.data === null ? state : { ...state, clipboardStatus: "failed" },

  REQUEST_EXPORT: (state: HardwareState): HardwareState =>
    state.data === null
      ? state
      : { ...state, exportCount: state.exportCount + 1 },
}

export const transitionHardware = createStateTable<
  HardwareState,
  HardwareEvent,
  HardwareLoadMode
>({
  getMode: (state) => state.mode,
  onAny: commonHandlers,
  states: {
    loading: {},
    ready: readyDataHandlers,
    error: {},
  },
})

export const createHardwareStore = (patch?: Partial<HardwareState>) =>
  createStore(createInitialHardwareState(patch), transitionHardware)
