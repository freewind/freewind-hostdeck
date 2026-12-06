/**
 * FRP 页面纯函数状态机（SSOT）。
 *
 * 核心规则：
 * - 互斥弹窗：overlay.kind 同一时刻只有一个激活值。
 * - 保存进行中（submitting / running_task）：禁止新增、编辑、删除、放弃草稿、重新读取与重复提交保存。
 * - 受理 202 不代表已保存：只有 SAVE_OK 或 RECONCILE_SAVED_OK 才更新 savedSignature。
 * - 放弃草稿读取磁盘失败时，必须保留当前草稿与脏状态。
 * - 无意义事件原样返回上一状态引用（nextState === prevState）。
 */

import {
  createStateTable,
  createStore,
  type StateStore,
} from "../../_shared/machine"
import {
  configSignature,
  type FrpConfig,
  type FrpProxy,
  validateFrpProxyForm,
} from "./protocol"
import type { FrpEvent, FrpOverlay, FrpState } from "./types"

export const createInitialFrpState = (
  initial?: Partial<FrpState>
): FrpState => ({
  loadStatus: "idle",
  loadError: null,
  persisted: null,
  draft: null,
  savedSignature: null,
  saveStatus: { kind: "idle" },
  lastSaveError: null,
  search: "",
  typeFilter: "all",
  selectedName: null,
  serverExpanded: false,
  previewExpanded: false,
  probes: {},
  probingNames: [],
  probingAll: false,
  overlay: { kind: "none" },
  ...initial,
})

const getActiveConfig = (state: FrpState): FrpConfig | null =>
  state.draft ?? state.persisted

export const isFrpSaving = (state: FrpState): boolean =>
  state.saveStatus.kind === "submitting" ||
  state.saveStatus.kind === "running_task"

export const isFrpDirty = (state: FrpState): boolean => {
  const active = getActiveConfig(state)
  if (!active) return false
  const baseline = state.savedSignature ?? active.savedSignature
  return configSignature(active) !== baseline
}

const isFrpProbing = (state: FrpState): boolean =>
  state.probingAll || state.probingNames.length > 0

const updateDraftProxies = (
  state: FrpState,
  updater: (proxies: readonly FrpProxy[]) => readonly FrpProxy[]
): FrpConfig | null => {
  const base = getActiveConfig(state)
  if (!base) return null
  return {
    ...base,
    proxies: [...updater(base.proxies)],
  }
}

const removeProbeKey = (
  probes: Readonly<Record<string, FrpState["probes"][string]>>,
  name: string
): Readonly<Record<string, FrpState["probes"][string]>> => {
  if (!(name in probes)) return probes
  const next = { ...probes }
  delete next[name]
  return next
}

const handleSaveEvents = {
  REQUEST_SAVE: (
    state: FrpState,
    event: Extract<FrpEvent, { readonly type: "REQUEST_SAVE" }>
  ): FrpState => {
    if (isFrpSaving(state)) return state
    if (state.overlay.kind !== "none") return state
    if (!isFrpDirty(state)) return state
    if (!event.requestId.trim()) return state
    return {
      ...state,
      saveStatus: { kind: "submitting", requestId: event.requestId },
      lastSaveError: null,
    }
  },
  SAVE_OK: (
    state: FrpState,
    event: Extract<FrpEvent, { readonly type: "SAVE_OK" }>
  ): FrpState => {
    if (
      state.saveStatus.kind !== "submitting" &&
      state.saveStatus.kind !== "running_task" &&
      state.saveStatus.kind !== "unknown"
    ) {
      return state
    }
    return {
      ...state,
      savedSignature: event.savedSignature,
      saveStatus: { kind: "idle" },
      lastSaveError: null,
    }
  },
  SAVE_ACCEPTED: (
    state: FrpState,
    event: Extract<FrpEvent, { readonly type: "SAVE_ACCEPTED" }>
  ): FrpState => {
    if (state.saveStatus.kind !== "submitting") return state
    return {
      ...state,
      saveStatus: {
        kind: "running_task",
        requestId: state.saveStatus.requestId,
        taskId: event.taskId,
      },
      lastSaveError: null,
    }
  },
  SAVE_ERR: (
    state: FrpState,
    event: Extract<FrpEvent, { readonly type: "SAVE_ERR" }>
  ): FrpState => {
    if (
      state.saveStatus.kind !== "submitting" &&
      state.saveStatus.kind !== "running_task"
    ) {
      return state
    }
    return {
      ...state,
      saveStatus: { kind: "idle" },
      lastSaveError: event.message,
    }
  },
  SAVE_UNKNOWN: (
    state: FrpState,
    event: Extract<FrpEvent, { readonly type: "SAVE_UNKNOWN" }>
  ): FrpState => {
    if (
      state.saveStatus.kind !== "submitting" &&
      state.saveStatus.kind !== "running_task"
    ) {
      return state
    }
    return {
      ...state,
      saveStatus: {
        kind: "unknown",
        requestId: state.saveStatus.requestId,
        message: event.message,
      },
      lastSaveError: event.message,
    }
  },
  RECONCILE_SAVED_OK: (
    state: FrpState,
    event: Extract<FrpEvent, { readonly type: "RECONCILE_SAVED_OK" }>
  ): FrpState => ({
    ...state,
    loadStatus: "ready",
    loadError: null,
    persisted: event.config,
    savedSignature: event.config.savedSignature,
    saveStatus: { kind: "idle" },
    lastSaveError: null,
  }),
  RECONCILE_SAVED_ERR: (
    state: FrpState,
    event: Extract<FrpEvent, { readonly type: "RECONCILE_SAVED_ERR" }>
  ): FrpState => {
    if (
      state.saveStatus.kind !== "running_task" &&
      state.saveStatus.kind !== "unknown"
    ) {
      return state
    }
    return {
      ...state,
      saveStatus: {
        kind: "unknown",
        requestId: state.saveStatus.requestId,
        message: event.message,
      },
      lastSaveError: event.message,
    }
  },
} as const

export const transitionFrp = createStateTable<
  FrpState,
  FrpEvent,
  FrpOverlay["kind"]
>({
  getMode: (state) => state.overlay.kind,
  states: {
    none: {
      OPEN_CREATE_PROXY: (state) => {
        if (isFrpSaving(state) || !getActiveConfig(state)) return state
        return {
          ...state,
          overlay: {
            kind: "proxyForm",
            mode: "create",
            editing: null,
            formError: null,
          },
        }
      },
      OPEN_EDIT_PROXY: (state, event) => {
        const active = getActiveConfig(state)
        if (isFrpSaving(state) || !active) return state
        const target = active.proxies.find((item) => item.name === event.name)
        if (!target) return state
        return {
          ...state,
          overlay: {
            kind: "proxyForm",
            mode: "edit",
            editing: target,
            formError: null,
          },
        }
      },
      OPEN_DELETE_PROXY: (state, event) => {
        const active = getActiveConfig(state)
        if (isFrpSaving(state) || !active) return state
        const target = active.proxies.find((item) => item.name === event.name)
        if (!target) return state
        return {
          ...state,
          overlay: {
            kind: "deleteProxy",
            target,
          },
        }
      },
      OPEN_DISCARD_DRAFT: (state) => {
        if (isFrpSaving(state) || !isFrpDirty(state)) return state
        return {
          ...state,
          overlay: {
            kind: "discardDraft",
            reloading: false,
          },
        }
      },
    },
    proxyForm: {
      SUBMIT_PROXY_FORM: (state, event) => {
        if (state.overlay.kind !== "proxyForm") return state
        const active = getActiveConfig(state)
        if (!active) return state
        const existingNames = active.proxies.map((item) => item.name)
        const editingOriginalName = state.overlay.editing?.name ?? null
        const validation = validateFrpProxyForm(
          event.form,
          existingNames,
          editingOriginalName
        )
        if (!validation.ok) {
          if (state.overlay.formError === validation.error) return state
          return {
            ...state,
            overlay: {
              ...state.overlay,
              formError: validation.error,
            },
          }
        }
        const nextProxy = validation.value
        const nextDraft = updateDraftProxies(state, (proxies) =>
          editingOriginalName === null
            ? [...proxies, nextProxy]
            : proxies.map((item) =>
                item.name === editingOriginalName ? nextProxy : item
              )
        )
        if (!nextDraft) return state

        const nextSelectedName =
          editingOriginalName !== null &&
          state.selectedName === editingOriginalName
            ? nextProxy.name
            : state.selectedName

        return {
          ...state,
          draft: nextDraft,
          selectedName: nextSelectedName,
          overlay: { kind: "none" },
        }
      },
      CLOSE_OVERLAY: (state) => ({
        ...state,
        overlay: { kind: "none" },
      }),
    },
    deleteProxy: {
      CONFIRM_DELETE_PROXY: (state) => {
        if (state.overlay.kind !== "deleteProxy") return state
        const targetName = state.overlay.target.name
        const nextDraft = updateDraftProxies(state, (proxies) =>
          proxies.filter((item) => item.name !== targetName)
        )
        if (!nextDraft) return state
        return {
          ...state,
          draft: nextDraft,
          probes: removeProbeKey(state.probes, targetName),
          selectedName:
            state.selectedName === targetName ? null : state.selectedName,
          overlay: { kind: "none" },
        }
      },
      CLOSE_OVERLAY: (state) => ({
        ...state,
        overlay: { kind: "none" },
      }),
    },
    discardDraft: {
      CONFIRM_DISCARD_DRAFT: (state) => {
        if (state.overlay.kind !== "discardDraft" || state.overlay.reloading) {
          return state
        }
        return {
          ...state,
          overlay: {
            kind: "discardDraft",
            reloading: true,
          },
        }
      },
      DISCARD_DRAFT_OK: (state, event) => {
        if (state.overlay.kind !== "discardDraft" || !state.overlay.reloading) {
          return state
        }
        const validNames = new Set(
          event.config.proxies.map((proxy) => proxy.name)
        )
        return {
          ...state,
          loadStatus: "ready",
          loadError: null,
          persisted: event.config,
          draft: null,
          savedSignature: event.config.savedSignature,
          selectedName:
            state.selectedName !== null && validNames.has(state.selectedName)
              ? state.selectedName
              : null,
          overlay: { kind: "none" },
        }
      },
      DISCARD_DRAFT_ERR: (state, event) => {
        if (state.overlay.kind !== "discardDraft" || !state.overlay.reloading) {
          return state
        }
        // 读取磁盘失败时必须保留草稿，不能清空 draft。
        return {
          ...state,
          loadError: event.message,
          overlay: { kind: "none" },
        }
      },
      CLOSE_OVERLAY: (state) => {
        if (state.overlay.kind === "discardDraft" && state.overlay.reloading) {
          return state
        }
        return {
          ...state,
          overlay: { kind: "none" },
        }
      },
    },
  },
  onAny: {
    FETCH_CONFIG_START: (state) => {
      if (isFrpSaving(state) || state.loadStatus === "loading") return state
      return {
        ...state,
        loadStatus: "loading",
        loadError: null,
      }
    },
    FETCH_CONFIG_OK: (state, event) => ({
      ...state,
      loadStatus: "ready",
      loadError: null,
      persisted: event.config,
      savedSignature: event.config.savedSignature,
    }),
    FETCH_CONFIG_ERR: (state, event) => ({
      ...state,
      loadStatus: "error",
      loadError: event.message,
    }),
    SET_SEARCH: (state, event) => {
      if (state.search === event.search) return state
      return { ...state, search: event.search }
    },
    SET_TYPE_FILTER: (state, event) => {
      if (state.typeFilter === event.filter) return state
      return { ...state, typeFilter: event.filter }
    },
    SELECT_PROXY: (state, event) => {
      if (event.name === null) {
        if (state.selectedName === null) return state
        return { ...state, selectedName: null }
      }
      const active = getActiveConfig(state)
      if (!active?.proxies.some((item) => item.name === event.name)) {
        return state
      }
      if (state.selectedName === event.name) return state
      return { ...state, selectedName: event.name }
    },
    TOGGLE_SERVER_DETAILS: (state, event) => {
      const next = event.expanded ?? !state.serverExpanded
      if (next === state.serverExpanded) return state
      return { ...state, serverExpanded: next }
    },
    TOGGLE_TOML_PREVIEW: (state, event) => {
      const next = event.expanded ?? !state.previewExpanded
      if (next === state.previewExpanded) return state
      return { ...state, previewExpanded: next }
    },
    ...handleSaveEvents,
    START_PROBE: (state, event) => {
      const active = getActiveConfig(state)
      if (!active) return state
      if (state.probingAll || state.probingNames.includes(event.name)) {
        return state
      }
      if (!active.proxies.some((item) => item.name === event.name)) return state
      return {
        ...state,
        probingNames: [...state.probingNames, event.name],
      }
    },
    START_PROBE_ALL: (state) => {
      const active = getActiveConfig(state)
      if (!active || active.proxies.length === 0) return state
      if (isFrpProbing(state)) return state
      return {
        ...state,
        probingAll: true,
        probingNames: active.proxies.map((proxy) => proxy.name),
      }
    },
    PROBE_RESULT: (state, event) => {
      if (!state.probingNames.includes(event.name)) return state
      const remaining = state.probingNames.filter((item) => item !== event.name)
      const active = getActiveConfig(state)
      const stillExists =
        active?.proxies.some((proxy) => proxy.name === event.name) ?? false
      return {
        ...state,
        probes: stillExists
          ? { ...state.probes, [event.name]: event.probe }
          : state.probes,
        probingNames: remaining,
        probingAll: state.probingAll && remaining.length > 0,
      }
    },
    PROBE_ERR: (state, event) => {
      if (!state.probingNames.includes(event.name)) return state
      const remaining = state.probingNames.filter((item) => item !== event.name)
      return {
        ...state,
        probingNames: remaining,
        probingAll: state.probingAll && remaining.length > 0,
      }
    },
    FINISH_PROBE_ALL: (state) => {
      if (!state.probingAll && state.probingNames.length === 0) return state
      return {
        ...state,
        probingAll: false,
        probingNames: [],
      }
    },
  },
})

export const createFrpStore = (
  initial?: Partial<FrpState>
): StateStore<FrpState, FrpEvent> =>
  createStore(createInitialFrpState(initial), transitionFrp)
