/**
 * Hosts 模块纯函数状态机（SSOT）。
 *
 * 严格约束：
 * - 复用 spec/_shared/machine.ts 的 createStateTable 与 createStore；
 * - 无意义事件原样返回上一状态引用（nextState === prevState）；
 * - 远程主机功能失败/401 只记录到对应 hostId，不触发 globalLoggedOutCount。
 */

import {
  createStateTable,
  createStore,
  type StateStore,
} from "../../_shared/machine"
import {
  resolveActiveHostId,
  shouldDispatchGlobalUnauthorized,
  validateHostAddress,
  validateHostName,
  validateHostPort,
} from "./protocol"
import { HOST_FEATURE_KEY, LOCAL_HOST_ID } from "./storage"
import type {
  HostOverlayState,
  HostsEvent,
  HostsState,
  HostWorkspacePhase,
} from "./types"

export const createInitialHostsState = (
  overrides?: Partial<HostsState>
): HostsState => ({
  phase: "loading",
  loadError: null,
  activeHostId: LOCAL_HOST_ID,
  activeFeature: "overview",
  local: null,
  remoteHosts: [],
  discovered: [],
  discovering: false,
  discoverError: null,
  savingLocal: false,
  localSaveError: null,
  featureErrorByHost: {},
  globalLoggedOutCount: 0,
  overlay: { kind: "none" },
  ...overrides,
})

const ensureActiveHostValid = (
  preferredId: string,
  remoteHosts: readonly { readonly id: string; readonly enabled: boolean }[]
): string => {
  const enabledIds = remoteHosts
    .filter((item) => item.enabled)
    .map((item) => item.id)
  return resolveActiveHostId(preferredId, enabledIds)
}

const validateFormOverlay = (
  overlay: Extract<HostOverlayState, { readonly kind: "host_form" }>
): string | null => {
  const nameCheck = validateHostName(overlay.name)
  if (!nameCheck.ok) return nameCheck.message
  const hostCheck = validateHostAddress(overlay.host)
  if (!hostCheck.ok) return hostCheck.message
  const portCheck = validateHostPort(overlay.port)
  if (!portCheck.ok) return portCheck.message
  return null
}

const handleReadyOrErrorShared = {
  SELECT_HOST_TAB: (
    state: HostsState,
    event: Extract<HostsEvent, { readonly type: "SELECT_HOST_TAB" }>
  ): HostsState => {
    const resolved = ensureActiveHostValid(event.hostId, state.remoteHosts)
    const nextFeature =
      state.activeFeature === HOST_FEATURE_KEY
        ? "overview"
        : state.activeFeature
    if (
      state.activeHostId === resolved &&
      state.activeFeature === nextFeature
    ) {
      return state
    }
    return {
      ...state,
      activeHostId: resolved,
      activeFeature: nextFeature,
    }
  },
  SELECT_FEATURE: (
    state: HostsState,
    event: Extract<HostsEvent, { readonly type: "SELECT_FEATURE" }>
  ): HostsState => {
    if (state.activeFeature === event.feature) return state
    return {
      ...state,
      activeFeature: event.feature,
      featureErrorByHost: {
        ...state.featureErrorByHost,
        [state.activeHostId]: null,
      },
    }
  },
  OPEN_HOST_SETTINGS: (state: HostsState): HostsState => {
    if (state.activeFeature === HOST_FEATURE_KEY) return state
    return { ...state, activeFeature: HOST_FEATURE_KEY }
  },
  FEATURE_HTTP_ERROR: (
    state: HostsState,
    event: Extract<HostsEvent, { readonly type: "FEATURE_HTTP_ERROR" }>
  ): HostsState => {
    const isGlobalLogout = shouldDispatchGlobalUnauthorized({
      status: event.status,
      path: "/api/dashboard/overview",
      hasUpstreamProxyHeader: event.hasUpstreamProxyHeader,
    })
    if (isGlobalLogout) {
      return {
        ...state,
        globalLoggedOutCount: state.globalLoggedOutCount + 1,
      }
    }
    return {
      ...state,
      featureErrorByHost: {
        ...state.featureErrorByHost,
        [event.hostId]: event.message,
      },
    }
  },
  CLEAR_FEATURE_ERROR: (
    state: HostsState,
    event: Extract<HostsEvent, { readonly type: "CLEAR_FEATURE_ERROR" }>
  ): HostsState => {
    if (!state.featureErrorByHost[event.hostId]) return state
    return {
      ...state,
      featureErrorByHost: {
        ...state.featureErrorByHost,
        [event.hostId]: null,
      },
    }
  },
} as const

export const transitionHosts = createStateTable<
  HostsState,
  HostsEvent,
  HostWorkspacePhase
>({
  getMode: (state) => state.phase,
  states: {
    loading: {
      LOAD_OK: (state, event) => {
        const nextActive = ensureActiveHostValid(
          event.urlHostParam ?? state.activeHostId,
          event.remoteHosts
        )
        return {
          ...state,
          phase: "ready",
          loadError: null,
          local: event.local,
          remoteHosts: event.remoteHosts,
          discovered: event.discovered,
          activeHostId: nextActive,
        }
      },
      LOAD_ERR: (state, event) => ({
        ...state,
        phase: "error",
        loadError: event.message,
      }),
    },
    error: {
      LOAD_OK: (state, event) => ({
        ...state,
        phase: "ready",
        loadError: null,
        local: event.local,
        remoteHosts: event.remoteHosts,
        discovered: event.discovered,
        activeHostId: ensureActiveHostValid(
          event.urlHostParam ?? state.activeHostId,
          event.remoteHosts
        ),
      }),
    },
    ready: {
      ...handleReadyOrErrorShared,
      LOAD_OK: (state, event) => ({
        ...state,
        local: event.local,
        remoteHosts: event.remoteHosts,
        discovered: event.discovered,
        activeHostId: ensureActiveHostValid(
          event.urlHostParam ?? state.activeHostId,
          event.remoteHosts
        ),
      }),
      START_DISCOVER: (state) => {
        if (state.discovering) return state
        return { ...state, discovering: true, discoverError: null }
      },
      DISCOVER_OK: (state, event) => ({
        ...state,
        discovering: false,
        discoverError: null,
        discovered: event.discovered,
      }),
      DISCOVER_ERR: (state, event) => ({
        ...state,
        discovering: false,
        discoverError: event.message,
      }),
      SAVE_LOCAL_START: (state) => {
        if (state.savingLocal) return state
        return { ...state, savingLocal: true, localSaveError: null }
      },
      SAVE_LOCAL_OK: (state, event) => ({
        ...state,
        savingLocal: false,
        localSaveError: null,
        local: event.local,
      }),
      SAVE_LOCAL_ERR: (state, event) => ({
        ...state,
        savingLocal: false,
        localSaveError: event.message,
      }),
      OPEN_MANUAL_ADD_DIALOG: (state) => ({
        ...state,
        overlay: {
          kind: "host_form",
          mode: "create",
          editingHostId: null,
          name: "",
          host: "",
          port: state.local?.port ?? 51510,
          password: "",
          source: "manual",
          mdnsId: null,
          enabled: true,
          testing: false,
          testResult: null,
          submitting: false,
          error: null,
        },
      }),
      SELECT_DISCOVERED_HOST: (state, event) => {
        const found = state.discovered.find(
          (item) => item.instanceId === event.instanceId
        )
        if (!found || found.isSelf) return state
        return {
          ...state,
          overlay: {
            kind: "host_form",
            mode: "create",
            editingHostId: null,
            name: found.name,
            host: found.ip,
            port: found.port,
            password: "",
            source: "mdns",
            mdnsId: found.instanceId,
            enabled: true,
            testing: false,
            testResult: null,
            submitting: false,
            error: null,
          },
        }
      },
      OPEN_EDIT_HOST_DIALOG: (state, event) => {
        const existing = state.remoteHosts.find(
          (item) => item.id === event.hostId
        )
        if (!existing) return state
        return {
          ...state,
          overlay: {
            kind: "host_form",
            mode: "edit",
            editingHostId: existing.id,
            name: existing.name,
            host: existing.host,
            port: existing.port,
            password: "",
            source: existing.source,
            mdnsId: existing.mdnsId,
            enabled: existing.enabled,
            testing: false,
            testResult: null,
            submitting: false,
            error: null,
          },
        }
      },
      UPDATE_HOST_FORM: (state, event) => {
        if (state.overlay.kind !== "host_form" || state.overlay.submitting) {
          return state
        }
        return {
          ...state,
          overlay: {
            ...state.overlay,
            ...event.patch,
            testResult: null,
            error: null,
          },
        }
      },
      TEST_HOST_START: (state) => {
        if (
          state.overlay.kind !== "host_form" ||
          state.overlay.testing ||
          state.overlay.submitting
        ) {
          return state
        }
        const hostCheck = validateHostAddress(state.overlay.host)
        if (!hostCheck.ok) {
          return {
            ...state,
            overlay: { ...state.overlay, error: hostCheck.message },
          }
        }
        const portCheck = validateHostPort(state.overlay.port)
        if (!portCheck.ok) {
          return {
            ...state,
            overlay: { ...state.overlay, error: portCheck.message },
          }
        }
        return {
          ...state,
          overlay: {
            ...state.overlay,
            testing: true,
            testResult: null,
            error: null,
          },
        }
      },
      TEST_HOST_DONE: (state, event) => {
        if (state.overlay.kind !== "host_form" || !state.overlay.testing) {
          return state
        }
        return {
          ...state,
          overlay: {
            ...state.overlay,
            testing: false,
            testResult: event.result,
          },
        }
      },
      SUBMIT_HOST_FORM: (state) => {
        if (state.overlay.kind !== "host_form" || state.overlay.submitting) {
          return state
        }
        const validationError = validateFormOverlay(state.overlay)
        if (validationError) {
          return {
            ...state,
            overlay: { ...state.overlay, error: validationError },
          }
        }
        return {
          ...state,
          overlay: { ...state.overlay, submitting: true, error: null },
        }
      },
      SUBMIT_HOST_OK: (state, event) => ({
        ...state,
        remoteHosts: event.remoteHosts,
        activeHostId: ensureActiveHostValid(
          state.activeHostId,
          event.remoteHosts
        ),
        overlay: { kind: "none" },
      }),
      SUBMIT_HOST_ERR: (state, event) => {
        if (state.overlay.kind !== "host_form" || !state.overlay.submitting) {
          return state
        }
        return {
          ...state,
          overlay: {
            ...state.overlay,
            submitting: false,
            error: event.message,
          },
        }
      },
      OPEN_DELETE_CONFIRM: (state, event) => {
        const existing = state.remoteHosts.find(
          (item) => item.id === event.hostId
        )
        if (!existing) return state
        return {
          ...state,
          overlay: {
            kind: "delete_confirm",
            hostId: existing.id,
            hostName: existing.name,
            hostAddress: `${existing.host}:${existing.port}`,
            submitting: false,
            error: null,
          },
        }
      },
      CONFIRM_DELETE_HOST: (state) => {
        if (
          state.overlay.kind !== "delete_confirm" ||
          state.overlay.submitting
        ) {
          return state
        }
        return {
          ...state,
          overlay: { ...state.overlay, submitting: true, error: null },
        }
      },
      DELETE_HOST_OK: (state, event) => ({
        ...state,
        remoteHosts: event.remoteHosts,
        activeHostId: ensureActiveHostValid(
          state.activeHostId,
          event.remoteHosts
        ),
        overlay: { kind: "none" },
      }),
      DELETE_HOST_ERR: (state, event) => {
        if (
          state.overlay.kind !== "delete_confirm" ||
          !state.overlay.submitting
        ) {
          return state
        }
        return {
          ...state,
          overlay: {
            ...state.overlay,
            submitting: false,
            error: event.message,
          },
        }
      },
      CLOSE_OVERLAY: (state) => {
        if (state.overlay.kind === "none") return state
        if (
          (state.overlay.kind === "host_form" ||
            state.overlay.kind === "delete_confirm") &&
          state.overlay.submitting
        ) {
          return state
        }
        return { ...state, overlay: { kind: "none" } }
      },
    },
  },
})

export const createHostsStore = (
  initial?: Partial<HostsState>
): StateStore<HostsState, HostsEvent> =>
  createStore(createInitialHostsState(initial), transitionHosts)
