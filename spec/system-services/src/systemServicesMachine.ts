/**
 * 系统服务页面纯函数状态机（SSOT）。
 *
 * 核心规则：
 * - `requiresRoot === true` 的服务禁止发起任何修改操作（start/stop/restart/load/unload/enable/disable），
 *   只能查看概览/日志/plist 与执行只读 `reveal`（Finder 定位）。
 * - 危险/状态变更操作（stop/restart/unload/disable）必须经过 `confirmAction` 二次确认。
 * - `confirmAction` 提交期间（submitting === true）不可关闭确认框。
 * - `unload` 成功后若当前右侧抽屉正在查看同一 `filePath`，必须关闭抽屉。
 * - 无意义或非法转移原样返回上一状态引用（`nextState === prevState`）。
 */

import {
  createStateTable,
  createStore,
  type StateStore,
} from "../../_shared/machine"
import { isConfirmRequired, type SystemService } from "./protocol"
import type {
  ServiceLogsPaneState,
  SystemServicesEvent,
  SystemServicesOverlay,
  SystemServicesState,
} from "./types"

const initialLogsState = (
  service?: Pick<SystemService, "stderrPath"> | null
): ServiceLogsPaneState => ({
  stream: service && !service.stderrPath ? "stdout" : "stderr",
  filter: "",
  status: "idle",
  data: null,
  error: null,
})

export const createInitialSystemServicesState = (
  initial?: Partial<SystemServicesState>
): SystemServicesState => ({
  loadStatus: "idle",
  fetching: false,
  loadError: null,
  services: [],
  skipped: [],
  keyword: "",
  stateFilter: "all",
  scopeFilter: "all",
  sortBy: "smart",
  inspected: null,
  logs: initialLogsState(),
  actionStatus: { kind: "idle" },
  lastActionError: null,
  lastActionMessage: null,
  overlay: { kind: "none" },
  ...initial,
})

export const isServiceActionBusy = (state: SystemServicesState): boolean =>
  state.actionStatus.kind === "submitting" ||
  state.actionStatus.kind === "running_task"

const findByFilePath = (
  services: readonly SystemService[],
  filePath: string
): SystemService | null =>
  services.find((item) => item.filePath === filePath) ?? null

const shouldCloseInspectorAfterUnload = (
  state: SystemServicesState
): boolean => {
  if (state.inspected === null) return false
  if (state.actionStatus.kind === "idle") return false
  return (
    state.actionStatus.action === "unload" &&
    state.actionStatus.filePath === state.inspected.filePath
  )
}

const handleActionResultEvents = {
  ACTION_OK: (
    state: SystemServicesState,
    event: Extract<SystemServicesEvent, { readonly type: "ACTION_OK" }>
  ): SystemServicesState => {
    if (
      state.actionStatus.kind !== "submitting" &&
      state.actionStatus.kind !== "running_task" &&
      state.actionStatus.kind !== "unknown"
    ) {
      return state
    }
    const closeInspector = shouldCloseInspectorAfterUnload(state)
    return {
      ...state,
      actionStatus: { kind: "idle" },
      lastActionError: null,
      lastActionMessage: event.message,
      overlay: { kind: "none" },
      inspected: closeInspector ? null : state.inspected,
      logs: closeInspector ? initialLogsState() : state.logs,
    }
  },
  ACTION_ACCEPTED: (
    state: SystemServicesState,
    event: Extract<SystemServicesEvent, { readonly type: "ACTION_ACCEPTED" }>
  ): SystemServicesState => {
    if (state.actionStatus.kind !== "submitting") return state
    return {
      ...state,
      actionStatus: {
        kind: "running_task",
        requestId: state.actionStatus.requestId,
        taskId: event.taskId,
        action: state.actionStatus.action,
        label: state.actionStatus.label,
        domain: state.actionStatus.domain,
        filePath: state.actionStatus.filePath,
      },
      lastActionError: null,
      // 受理后关闭确认弹窗（useDialogSubmit 对 202 返回 true 关闭弹窗），busy 由 running_task 持续接管。
      overlay: { kind: "none" },
    }
  },
  ACTION_ERR: (
    state: SystemServicesState,
    event: Extract<SystemServicesEvent, { readonly type: "ACTION_ERR" }>
  ): SystemServicesState => {
    if (
      state.actionStatus.kind !== "submitting" &&
      state.actionStatus.kind !== "running_task"
    ) {
      return state
    }
    return {
      ...state,
      actionStatus: { kind: "idle" },
      lastActionError: event.message,
      // 失败保留确认弹窗上下文但解除 submitting 锁，便于用户取消或重审目标。
      overlay:
        state.overlay.kind === "confirmAction"
          ? { ...state.overlay, submitting: false }
          : state.overlay,
    }
  },
  ACTION_UNKNOWN: (
    state: SystemServicesState,
    event: Extract<SystemServicesEvent, { readonly type: "ACTION_UNKNOWN" }>
  ): SystemServicesState => {
    if (
      state.actionStatus.kind !== "submitting" &&
      state.actionStatus.kind !== "running_task"
    ) {
      return state
    }
    return {
      ...state,
      actionStatus: {
        kind: "unknown",
        requestId: state.actionStatus.requestId,
        action: state.actionStatus.action,
        label: state.actionStatus.label,
        domain: state.actionStatus.domain,
        filePath: state.actionStatus.filePath,
        message: event.message,
      },
      lastActionError: event.message,
      overlay:
        state.overlay.kind === "confirmAction"
          ? { ...state.overlay, submitting: false }
          : state.overlay,
    }
  },
  RECONCILE_TASK_OK: (
    state: SystemServicesState,
    event: Extract<SystemServicesEvent, { readonly type: "RECONCILE_TASK_OK" }>
  ): SystemServicesState => {
    if (
      state.actionStatus.kind !== "running_task" &&
      state.actionStatus.kind !== "unknown"
    ) {
      return state
    }
    const closeInspector = shouldCloseInspectorAfterUnload(state)
    return {
      ...state,
      actionStatus: { kind: "idle" },
      lastActionError: null,
      lastActionMessage: event.message,
      inspected: closeInspector ? null : state.inspected,
      logs: closeInspector ? initialLogsState() : state.logs,
    }
  },
  RECONCILE_TASK_ERR: (
    state: SystemServicesState,
    event: Extract<SystemServicesEvent, { readonly type: "RECONCILE_TASK_ERR" }>
  ): SystemServicesState => {
    if (
      state.actionStatus.kind !== "running_task" &&
      state.actionStatus.kind !== "unknown"
    ) {
      return state
    }
    return {
      ...state,
      actionStatus: { kind: "idle" },
      lastActionError: event.message,
    }
  },
} as const

export const transitionSystemServices = createStateTable<
  SystemServicesState,
  SystemServicesEvent,
  SystemServicesOverlay["kind"]
>({
  getMode: (state) => state.overlay.kind,
  states: {
    none: {
      REQUEST_SERVICE_ACTION: (state, event) => {
        if (isServiceActionBusy(state)) return state
        const target = findByFilePath(state.services, event.filePath)
        if (!target) return state
        if (target.requiresRoot) {
          const message = `${target.label} 位于系统目录，需要 root 权限；此处只提供查看与复制。`
          if (state.lastActionError === message) return state
          return { ...state, lastActionError: message }
        }
        if (isConfirmRequired(event.action)) {
          return {
            ...state,
            lastActionError: null,
            overlay: {
              kind: "confirmAction",
              action: event.action,
              label: target.label,
              domain: target.domain,
              filePath: target.filePath,
              submitting: false,
            },
          }
        }
        const requestId = event.requestId?.trim() ?? ""
        if (!requestId) return state
        return {
          ...state,
          lastActionError: null,
          actionStatus: {
            kind: "submitting",
            requestId,
            action: event.action,
            label: target.label,
            domain: target.domain,
            filePath: target.filePath,
          },
        }
      },
      REQUEST_REVEAL: (state, event) => {
        if (isServiceActionBusy(state)) return state
        const target = findByFilePath(state.services, event.filePath)
        if (!target) return state
        const requestId = event.requestId.trim()
        if (!requestId) return state
        return {
          ...state,
          lastActionError: null,
          actionStatus: {
            kind: "submitting",
            requestId,
            action: "reveal",
            label: target.label,
            domain: target.domain,
            filePath: target.filePath,
          },
        }
      },
    },
    confirmAction: {
      CONFIRM_ACTION: (state, event) => {
        if (
          state.overlay.kind !== "confirmAction" ||
          state.overlay.submitting
        ) {
          return state
        }
        if (isServiceActionBusy(state)) return state
        const requestId = event.requestId.trim()
        if (!requestId) return state
        const { action, label, domain, filePath } = state.overlay
        return {
          ...state,
          lastActionError: null,
          overlay: { ...state.overlay, submitting: true },
          actionStatus: {
            kind: "submitting",
            requestId,
            action,
            label,
            domain,
            filePath,
          },
        }
      },
      CANCEL_CONFIRM: (state) => {
        if (
          state.overlay.kind !== "confirmAction" ||
          state.overlay.submitting
        ) {
          return state
        }
        return { ...state, overlay: { kind: "none" } }
      },
    },
  },
  onAny: {
    FETCH_SERVICES_START: (state) => {
      if (state.fetching) return state
      return {
        ...state,
        loadStatus: state.loadStatus === "idle" ? "loading" : state.loadStatus,
        fetching: true,
        loadError: null,
      }
    },
    FETCH_SERVICES_OK: (state, event) => ({
      ...state,
      loadStatus: "ready",
      fetching: false,
      loadError: null,
      services: event.services,
      skipped: event.skipped,
    }),
    FETCH_SERVICES_ERR: (state, event) => ({
      ...state,
      loadStatus: state.services.length > 0 ? "ready" : "error",
      fetching: false,
      loadError: event.message,
    }),
    SET_KEYWORD: (state, event) => {
      if (state.keyword === event.keyword) return state
      return { ...state, keyword: event.keyword }
    },
    SET_STATE_FILTER: (state, event) => {
      if (state.stateFilter === event.filter) return state
      return { ...state, stateFilter: event.filter }
    },
    SET_SCOPE_FILTER: (state, event) => {
      if (state.scopeFilter === event.filter) return state
      return { ...state, scopeFilter: event.filter }
    },
    SET_SORT_BY: (state, event) => {
      if (state.sortBy === event.sortBy) return state
      return { ...state, sortBy: event.sortBy }
    },
    OPEN_INSPECTOR: (state, event) => {
      const target = findByFilePath(state.services, event.filePath)
      if (!target) return state
      const nextTab = event.tab ?? "overview"
      const sameTarget = state.inspected?.filePath === target.filePath
      if (sameTarget && state.inspected?.tab === nextTab) return state
      return {
        ...state,
        inspected: {
          filePath: target.filePath,
          label: target.label,
          domain: target.domain,
          tab: nextTab,
        },
        logs: sameTarget ? state.logs : initialLogsState(target),
      }
    },
    SET_INSPECTOR_TAB: (state, event) => {
      if (!state.inspected || state.inspected.tab === event.tab) return state
      return {
        ...state,
        inspected: { ...state.inspected, tab: event.tab },
      }
    },
    CLOSE_INSPECTOR: (state) => {
      if (state.inspected === null) return state
      return {
        ...state,
        inspected: null,
        logs: initialLogsState(),
      }
    },
    SET_LOGS_STREAM: (state, event) => {
      if (!state.inspected || state.logs.stream === event.stream) return state
      return {
        ...state,
        logs: {
          ...state.logs,
          stream: event.stream,
          status: "idle",
          data: null,
          error: null,
        },
      }
    },
    SET_LOGS_FILTER: (state, event) => {
      if (!state.inspected || state.logs.filter === event.filter) return state
      return {
        ...state,
        logs: { ...state.logs, filter: event.filter },
      }
    },
    FETCH_LOGS_START: (state) => {
      if (!state.inspected || state.logs.status === "loading") return state
      return {
        ...state,
        logs: { ...state.logs, status: "loading", error: null },
      }
    },
    FETCH_LOGS_OK: (state, event) => {
      if (!state.inspected) return state
      return {
        ...state,
        logs: {
          ...state.logs,
          status: "ready",
          data: event.response,
          error: null,
        },
      }
    },
    FETCH_LOGS_ERR: (state, event) => {
      if (!state.inspected) return state
      return {
        ...state,
        logs: { ...state.logs, status: "error", error: event.message },
      }
    },
    ...handleActionResultEvents,
  },
})

export const createSystemServicesStore = (
  initial?: Partial<SystemServicesState>
): StateStore<SystemServicesState, SystemServicesEvent> =>
  createStore(
    createInitialSystemServicesState(initial),
    transitionSystemServices
  )
