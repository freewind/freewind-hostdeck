/**
 * Caddy 网关页面纯函数状态机（SSOT）。
 *
 * 核心规则：
 * - 互斥弹窗：overlay.kind 同一时刻只有一个激活值（表单 / 停用确认 / 删除确认 / 应用确认 / 恢复确认）。
 * - 离线全局禁写：online === false 时拒绝新增、编辑、启停、删除、导入、应用与恢复。
 * - 四道闸门禁应用：data.writable === false 或 hasUnappliedChanges === false 时拒绝打开或提交应用。
 * - 202 受理不等于已生效：APPLY_TASK_ACCEPTED 进入 running_task；只有 APPLY_TASK_OK / RECONCILE_APPLY_OK 才回到空闲并刷新真实数据。
 * - 结果未知不可误报成功：APPLY_TASK_UNKNOWN 保留 unknown 任务态并持续显示 actionFailure，等待核实。
 * - 无意义事件原样返回上一状态引用（nextState === prevState）。
 */

import {
  createStateTable,
  createStore,
  type StateStore,
} from "../../_shared/machine"
import { validateCaddyRuleInput } from "./protocol"
import type { CaddyEvent, CaddyOverlay, CaddyState } from "./types"

export const createInitialCaddyState = (
  initial?: Partial<CaddyState>
): CaddyState => ({
  online: true,
  tab: "rules",
  loadStatus: "idle",
  loadError: null,
  fetching: false,
  data: null,
  versionsLoadStatus: "idle",
  versionsError: null,
  versions: [],
  ruleSearch: "",
  externalExpanded: false,
  actionFailure: null,
  ruleMutation: { kind: "idle" },
  applyTask: { kind: "idle" },
  overlay: { kind: "none" },
  ...initial,
})

export const isCaddyRuleBusy = (state: CaddyState): boolean =>
  state.ruleMutation.kind !== "idle"

export const isCaddyApplyBusy = (state: CaddyState): boolean =>
  state.applyTask.kind === "submitting" ||
  state.applyTask.kind === "running_task"

export const canOpenCaddyApply = (state: CaddyState): boolean => {
  if (!state.online || state.data === null) return false
  return (
    state.data.writable &&
    state.data.hasUnappliedChanges &&
    !isCaddyApplyBusy(state)
  )
}

const canDismissOverlay = (state: CaddyState): boolean => {
  switch (state.overlay.kind) {
    case "none":
      return false
    case "ruleForm":
    case "disableRule":
    case "deleteRule":
      return !isCaddyRuleBusy(state)
    case "applyConfirm":
    case "restoreConfirm":
      return !isCaddyApplyBusy(state)
  }
}

const isOverlayApplyTask = (overlay: CaddyOverlay): boolean =>
  overlay.kind === "applyConfirm" || overlay.kind === "restoreConfirm"

const isOverlayRuleConfirm = (overlay: CaddyOverlay): boolean =>
  overlay.kind === "disableRule" || overlay.kind === "deleteRule"

export const transitionCaddy = createStateTable<
  CaddyState,
  CaddyEvent,
  CaddyOverlay["kind"]
>({
  getMode: (state) => state.overlay.kind,
  states: {
    none: {
      OPEN_CREATE_RULE: (state) => {
        if (!state.online || isCaddyRuleBusy(state) || state.data === null) {
          return state
        }
        return {
          ...state,
          overlay: {
            kind: "ruleForm",
            mode: "create",
            editing: null,
            formFailure: null,
          },
        }
      },
      OPEN_EDIT_RULE: (state, event) => {
        if (!state.online || isCaddyRuleBusy(state) || state.data === null) {
          return state
        }
        const target = state.data.rules.find((item) => item.id === event.ruleId)
        if (!target) return state
        return {
          ...state,
          overlay: {
            kind: "ruleForm",
            mode: "edit",
            editing: target,
            formFailure: null,
          },
        }
      },
      ENABLE_RULE_START: (state, event) => {
        if (!state.online || isCaddyRuleBusy(state) || state.data === null) {
          return state
        }
        const target = state.data.rules.find((item) => item.id === event.ruleId)
        if (!target || target.enabled) return state
        return {
          ...state,
          actionFailure: null,
          ruleMutation: {
            kind: "toggling",
            ruleId: target.id,
            targetEnabled: true,
          },
        }
      },
      OPEN_DISABLE_RULE: (state, event) => {
        if (!state.online || isCaddyRuleBusy(state) || state.data === null) {
          return state
        }
        const target = state.data.rules.find((item) => item.id === event.ruleId)
        if (!target?.enabled) return state
        return {
          ...state,
          overlay: {
            kind: "disableRule",
            target,
          },
        }
      },
      OPEN_DELETE_RULE: (state, event) => {
        if (!state.online || isCaddyRuleBusy(state) || state.data === null) {
          return state
        }
        const target = state.data.rules.find((item) => item.id === event.ruleId)
        if (!target) return state
        return {
          ...state,
          overlay: {
            kind: "deleteRule",
            target,
          },
        }
      },
      IMPORT_RULES_START: (state) => {
        if (
          !state.online ||
          isCaddyRuleBusy(state) ||
          state.data === null ||
          state.data.externalRules.length === 0
        ) {
          return state
        }
        return {
          ...state,
          actionFailure: null,
          ruleMutation: { kind: "importing" },
        }
      },
      OPEN_APPLY_CONFIRM: (state) => {
        if (!canOpenCaddyApply(state)) return state
        return {
          ...state,
          overlay: { kind: "applyConfirm" },
        }
      },
      OPEN_RESTORE_CONFIRM: (state, event) => {
        if (!state.online || isCaddyApplyBusy(state)) return state
        const target = state.versions.find(
          (item) => item.id === event.versionId
        )
        if (!target) return state
        return {
          ...state,
          overlay: {
            kind: "restoreConfirm",
            target,
          },
        }
      },
    },
    ruleForm: {
      SUBMIT_RULE_FORM: (state, event) => {
        if (state.overlay.kind !== "ruleForm") return state
        if (!state.online || isCaddyRuleBusy(state) || state.data === null) {
          return state
        }
        const excludeId = state.overlay.editing?.id ?? null
        const validation = validateCaddyRuleInput(
          event.input,
          state.data.rules,
          excludeId
        )
        if (!validation.ok) {
          if (state.overlay.formFailure === validation.error) return state
          return {
            ...state,
            overlay: {
              ...state.overlay,
              formFailure: validation.error,
            },
          }
        }
        return {
          ...state,
          overlay: {
            ...state.overlay,
            formFailure: null,
          },
          ruleMutation:
            excludeId === null
              ? { kind: "creating" }
              : { kind: "updating", ruleId: excludeId },
        }
      },
      RULE_FORM_OK: (state, event) => {
        if (
          state.ruleMutation.kind !== "creating" &&
          state.ruleMutation.kind !== "updating"
        ) {
          return state
        }
        return {
          ...state,
          loadStatus: "ready",
          loadError: null,
          data: event.data,
          actionFailure: null,
          ruleMutation: { kind: "idle" },
          overlay: { kind: "none" },
        }
      },
      RULE_FORM_ERR: (state, event) => {
        if (state.overlay.kind !== "ruleForm") return state
        if (
          state.ruleMutation.kind !== "creating" &&
          state.ruleMutation.kind !== "updating"
        ) {
          return state
        }
        return {
          ...state,
          ruleMutation: { kind: "idle" },
          overlay: {
            ...state.overlay,
            formFailure: event.message,
          },
        }
      },
      CLOSE_OVERLAY: (state) => {
        if (!canDismissOverlay(state)) return state
        return {
          ...state,
          overlay: { kind: "none" },
        }
      },
    },
    disableRule: {
      CONFIRM_DISABLE_RULE: (state) => {
        if (state.overlay.kind !== "disableRule") return state
        if (!state.online || isCaddyRuleBusy(state)) return state
        return {
          ...state,
          actionFailure: null,
          ruleMutation: {
            kind: "toggling",
            ruleId: state.overlay.target.id,
            targetEnabled: false,
          },
        }
      },
      CLOSE_OVERLAY: (state) => {
        if (!canDismissOverlay(state)) return state
        return {
          ...state,
          overlay: { kind: "none" },
        }
      },
    },
    deleteRule: {
      CONFIRM_DELETE_RULE: (state) => {
        if (state.overlay.kind !== "deleteRule") return state
        if (!state.online || isCaddyRuleBusy(state)) return state
        return {
          ...state,
          actionFailure: null,
          ruleMutation: {
            kind: "deleting",
            ruleId: state.overlay.target.id,
          },
        }
      },
      CLOSE_OVERLAY: (state) => {
        if (!canDismissOverlay(state)) return state
        return {
          ...state,
          overlay: { kind: "none" },
        }
      },
    },
    applyConfirm: {
      CONFIRM_APPLY: (state, event) => {
        if (!canOpenCaddyApply(state) || event.requestId.trim() === "") {
          return state
        }
        return {
          ...state,
          actionFailure: null,
          applyTask: {
            kind: "submitting",
            mode: "apply",
            requestId: event.requestId.trim(),
            versionId: null,
          },
        }
      },
      CLOSE_OVERLAY: (state) => {
        if (!canDismissOverlay(state)) return state
        return {
          ...state,
          overlay: { kind: "none" },
        }
      },
    },
    restoreConfirm: {
      CONFIRM_RESTORE: (state, event) => {
        if (state.overlay.kind !== "restoreConfirm") return state
        if (
          !state.online ||
          isCaddyApplyBusy(state) ||
          event.requestId.trim() === ""
        ) {
          return state
        }
        return {
          ...state,
          actionFailure: null,
          applyTask: {
            kind: "submitting",
            mode: "restore",
            requestId: event.requestId.trim(),
            versionId: state.overlay.target.id,
          },
        }
      },
      CLOSE_OVERLAY: (state) => {
        if (!canDismissOverlay(state)) return state
        return {
          ...state,
          overlay: { kind: "none" },
        }
      },
    },
  },
  onAny: {
    SET_ONLINE: (state, event) => {
      if (state.online === event.online) return state
      return { ...state, online: event.online }
    },
    SELECT_TAB: (state, event) => {
      if (state.tab === event.tab) return state
      return { ...state, tab: event.tab }
    },
    FETCH_RULES_START: (state) => {
      if (state.fetching && state.loadStatus === "loading") return state
      return {
        ...state,
        loadStatus: state.data === null ? "loading" : state.loadStatus,
        loadError: null,
        fetching: true,
      }
    },
    FETCH_RULES_OK: (state, event) => {
      const shouldCloseApply =
        state.overlay.kind === "applyConfirm" &&
        !isCaddyApplyBusy(state) &&
        (!event.data.writable || !event.data.hasUnappliedChanges)
      return {
        ...state,
        loadStatus: "ready",
        loadError: null,
        fetching: false,
        data: event.data,
        overlay: shouldCloseApply ? { kind: "none" } : state.overlay,
      }
    },
    FETCH_RULES_ERR: (state, event) => ({
      ...state,
      loadStatus: state.data === null ? "error" : state.loadStatus,
      loadError: event.message,
      fetching: false,
    }),
    FETCH_VERSIONS_START: (state) => {
      if (state.versionsLoadStatus === "loading" && state.fetching) return state
      return {
        ...state,
        versionsLoadStatus:
          state.versions.length === 0 ? "loading" : state.versionsLoadStatus,
        versionsError: null,
        fetching: true,
      }
    },
    FETCH_VERSIONS_OK: (state, event) => ({
      ...state,
      versionsLoadStatus: "ready",
      versionsError: null,
      fetching: false,
      versions: event.versions,
    }),
    FETCH_VERSIONS_ERR: (state, event) => ({
      ...state,
      versionsLoadStatus: "error",
      versionsError: event.message,
      fetching: false,
    }),
    SET_RULE_SEARCH: (state, event) => {
      if (state.ruleSearch === event.search) return state
      return { ...state, ruleSearch: event.search }
    },
    TOGGLE_EXTERNAL_RULES: (state, event) => {
      const next = event.expanded ?? !state.externalExpanded
      if (next === state.externalExpanded) return state
      return { ...state, externalExpanded: next }
    },
    CLEAR_ACTION_FAILURE: (state) => {
      if (state.actionFailure === null) return state
      return { ...state, actionFailure: null }
    },
    RULE_MUTATION_OK: (state, event) => {
      if (
        state.ruleMutation.kind !== "toggling" &&
        state.ruleMutation.kind !== "deleting" &&
        state.ruleMutation.kind !== "importing"
      ) {
        return state
      }
      return {
        ...state,
        loadStatus: "ready",
        loadError: null,
        data: event.data,
        actionFailure: null,
        ruleMutation: { kind: "idle" },
        overlay: isOverlayRuleConfirm(state.overlay)
          ? { kind: "none" }
          : state.overlay,
      }
    },
    RULE_MUTATION_ERR: (state, event) => {
      if (
        state.ruleMutation.kind !== "toggling" &&
        state.ruleMutation.kind !== "deleting" &&
        state.ruleMutation.kind !== "importing"
      ) {
        return state
      }
      return {
        ...state,
        actionFailure: event.message,
        ruleMutation: { kind: "idle" },
        overlay: isOverlayRuleConfirm(state.overlay)
          ? { kind: "none" }
          : state.overlay,
      }
    },
    APPLY_TASK_ACCEPTED: (state, event) => {
      if (state.applyTask.kind !== "submitting") return state
      return {
        ...state,
        applyTask: {
          kind: "running_task",
          mode: state.applyTask.mode,
          requestId: state.applyTask.requestId,
          taskId: event.taskId,
          versionId: state.applyTask.versionId,
        },
      }
    },
    APPLY_TASK_OK: (state, event) => {
      if (state.applyTask.kind === "idle") return state
      return {
        ...state,
        loadStatus: "ready",
        loadError: null,
        data: event.data,
        versionsLoadStatus: "ready",
        versionsError: null,
        versions: event.versions,
        actionFailure: null,
        applyTask: { kind: "idle" },
        overlay: isOverlayApplyTask(state.overlay)
          ? { kind: "none" }
          : state.overlay,
      }
    },
    APPLY_TASK_ERR: (state, event) => {
      if (!isCaddyApplyBusy(state)) return state
      return {
        ...state,
        actionFailure: event.message,
        applyTask: { kind: "idle" },
        overlay: isOverlayApplyTask(state.overlay)
          ? { kind: "none" }
          : state.overlay,
      }
    },
    APPLY_TASK_UNKNOWN: (state, event) => {
      if (
        state.applyTask.kind !== "submitting" &&
        state.applyTask.kind !== "running_task"
      ) {
        return state
      }
      return {
        ...state,
        actionFailure: event.message,
        applyTask: {
          kind: "unknown",
          mode: state.applyTask.mode,
          requestId: state.applyTask.requestId,
          versionId: state.applyTask.versionId,
          message: event.message,
        },
        overlay: isOverlayApplyTask(state.overlay)
          ? { kind: "none" }
          : state.overlay,
      }
    },
    RECONCILE_APPLY_OK: (state, event) => {
      if (
        state.applyTask.kind !== "running_task" &&
        state.applyTask.kind !== "unknown"
      ) {
        return state
      }
      return {
        ...state,
        loadStatus: "ready",
        loadError: null,
        data: event.data,
        versionsLoadStatus: "ready",
        versionsError: null,
        versions: event.versions,
        actionFailure: null,
        applyTask: { kind: "idle" },
        overlay: isOverlayApplyTask(state.overlay)
          ? { kind: "none" }
          : state.overlay,
      }
    },
  },
})

export const createCaddyStore = (
  initial?: Partial<CaddyState>
): StateStore<CaddyState, CaddyEvent> =>
  createStore(createInitialCaddyState(initial), transitionCaddy)
