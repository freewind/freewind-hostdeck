/**
 * FlClash 页面纯函数状态机（SSOT）。
 *
 * 按 overlay.kind 分表管理互斥弹窗，防止：
 * 1. 同时打开两个确认框/弹窗；
 * 2. 破坏性动作（断连接/删规则集/导入）提交中被 Esc 或遮罩关闭，或被重复点击；
 * 3. 规则集删除后 activeRuleSetSlug 悬空指向已不存在的 slug。
 */

import { createStateTable, createStore } from "./machine"
import type { FlClashEvent, FlClashOverlay, FlClashState } from "./types"

export const createInitialFlClashState = (
  patch?: Partial<FlClashState>
): FlClashState => ({
  tab: "status",
  statusSubTab: "proxies",
  resourcesSubTab: "geo",
  geoDbSubTab: "geosite",
  controllerAvailability: { state: "unavailable", message: null },
  currentMode: null,
  modePending: false,
  pendingProxyGroup: null,
  testingTargets: [],
  connectionSearch: "",
  connectionTotal: 0,
  ruleSetSlugs: [],
  activeRuleSetSlug: null,
  ruleSetDraftDirty: false,
  ruleSetSaving: false,
  routingSearch: "",
  routingTargetFilter: "ALL",
  overlay: { kind: "none" },
  lastError: null,
  ...patch,
})

const isOverlaySubmitting = (overlay: FlClashOverlay): boolean =>
  (overlay.kind === "confirmCloseConnection" ||
    overlay.kind === "confirmCloseAllConnections" ||
    overlay.kind === "confirmDeleteRuleSet" ||
    overlay.kind === "importRules") &&
  overlay.submitting

const syncActiveSlug = (
  slugs: readonly string[],
  current: string | null
): string | null => {
  if (current !== null && slugs.includes(current)) return current
  return slugs[0] ?? null
}

const commonHandlers = {
  SYNC_RUNTIME: (
    state: FlClashState,
    event: Extract<FlClashEvent, { readonly type: "SYNC_RUNTIME" }>
  ): FlClashState => ({
    ...state,
    controllerAvailability: event.availability,
    currentMode: event.mode,
    connectionTotal: Math.max(0, Math.trunc(event.connectionTotal)),
  }),
  SYNC_RULE_SETS: (
    state: FlClashState,
    event: Extract<FlClashEvent, { readonly type: "SYNC_RULE_SETS" }>
  ): FlClashState => ({
    ...state,
    ruleSetSlugs: event.slugs,
    activeRuleSetSlug: syncActiveSlug(event.slugs, state.activeRuleSetSlug),
  }),
  SET_MODE_OK: (
    state: FlClashState,
    event: Extract<FlClashEvent, { readonly type: "SET_MODE_OK" }>
  ): FlClashState => ({
    ...state,
    currentMode: event.mode,
    modePending: false,
    lastError: null,
  }),
  SET_MODE_ERR: (
    state: FlClashState,
    event: Extract<FlClashEvent, { readonly type: "SET_MODE_ERR" }>
  ): FlClashState => ({
    ...state,
    modePending: false,
    lastError: event.message,
  }),
  SELECT_PROXY_DONE: (
    state: FlClashState,
    event: Extract<FlClashEvent, { readonly type: "SELECT_PROXY_DONE" }>
  ): FlClashState => ({
    ...state,
    pendingProxyGroup: null,
    lastError: event.error ?? null,
  }),
  TEST_DELAY_DONE: (
    state: FlClashState,
    event: Extract<FlClashEvent, { readonly type: "TEST_DELAY_DONE" }>
  ): FlClashState => {
    if (!state.testingTargets.includes(event.target)) return state
    return {
      ...state,
      testingTargets: state.testingTargets.filter(
        (item) => item !== event.target
      ),
    }
  },
  SAVE_RULE_SET_OK: (
    state: FlClashState,
    event: Extract<FlClashEvent, { readonly type: "SAVE_RULE_SET_OK" }>
  ): FlClashState => {
    const slugs = state.ruleSetSlugs.includes(event.slug)
      ? state.ruleSetSlugs
      : [...state.ruleSetSlugs, event.slug]
    return {
      ...state,
      ruleSetSlugs: slugs,
      activeRuleSetSlug: event.slug,
      ruleSetDraftDirty: false,
      ruleSetSaving: false,
      lastError: null,
    }
  },
  SAVE_RULE_SET_ERR: (
    state: FlClashState,
    event: Extract<FlClashEvent, { readonly type: "SAVE_RULE_SET_ERR" }>
  ): FlClashState => ({
    ...state,
    ruleSetSaving: false,
    lastError: event.message,
  }),
}

export const transitionFlClash = createStateTable<
  FlClashState,
  FlClashEvent,
  FlClashOverlay["kind"]
>({
  getMode: (state) => state.overlay.kind,
  onAny: commonHandlers,
  states: {
    none: {
      SELECT_TAB: (state, event) =>
        state.tab === event.tab ? state : { ...state, tab: event.tab },
      SELECT_STATUS_SUBTAB: (state, event) =>
        state.statusSubTab === event.subTab
          ? state
          : { ...state, statusSubTab: event.subTab },
      SELECT_RESOURCES_SUBTAB: (state, event) =>
        state.resourcesSubTab === event.subTab
          ? state
          : { ...state, resourcesSubTab: event.subTab },
      SELECT_GEO_SUBTAB: (state, event) =>
        state.geoDbSubTab === event.subTab
          ? state
          : { ...state, geoDbSubTab: event.subTab },
      SET_CONNECTION_SEARCH: (state, event) =>
        state.connectionSearch === event.query
          ? state
          : { ...state, connectionSearch: event.query },
      SET_ROUTING_SEARCH: (state, event) =>
        state.routingSearch === event.query
          ? state
          : { ...state, routingSearch: event.query },
      SET_ROUTING_TARGET_FILTER: (state, event) =>
        state.routingTargetFilter === event.target
          ? state
          : { ...state, routingTargetFilter: event.target },
      REQUEST_SET_MODE: (state, event) => {
        if (
          state.controllerAvailability.state !== "available" ||
          state.modePending ||
          state.currentMode === event.mode
        ) {
          return state
        }
        return { ...state, modePending: true, lastError: null }
      },
      REQUEST_SELECT_PROXY: (state, event) => {
        if (
          state.controllerAvailability.state !== "available" ||
          state.pendingProxyGroup !== null
        ) {
          return state
        }
        return { ...state, pendingProxyGroup: event.group, lastError: null }
      },
      REQUEST_TEST_DELAY: (state, event) => {
        if (
          state.controllerAvailability.state !== "available" ||
          state.testingTargets.includes(event.target)
        ) {
          return state
        }
        return {
          ...state,
          testingTargets: [...state.testingTargets, event.target],
        }
      },
      OPEN_CLOSE_CONNECTION: (state, event) => {
        if (state.controllerAvailability.state !== "available") return state
        return {
          ...state,
          lastError: null,
          overlay: {
            kind: "confirmCloseConnection",
            connectionId: event.connectionId,
            destination: event.destination,
            process: event.process,
            submitting: false,
          },
        }
      },
      OPEN_CLOSE_ALL_CONNECTIONS: (state) => {
        if (
          state.controllerAvailability.state !== "available" ||
          state.connectionTotal === 0
        ) {
          return state
        }
        return {
          ...state,
          lastError: null,
          overlay: {
            kind: "confirmCloseAllConnections",
            totalCount: state.connectionTotal,
            submitting: false,
          },
        }
      },
      OPEN_PROFILE_FILE: (state, event) => ({
        ...state,
        overlay: {
          kind: "viewProfileFile",
          profileId: event.profileId,
          profileName: event.profileName,
        },
      }),
      SELECT_RULE_SET: (state, event) => {
        if (event.slug !== null && !state.ruleSetSlugs.includes(event.slug)) {
          return state
        }
        if (state.activeRuleSetSlug === event.slug) return state
        return {
          ...state,
          activeRuleSetSlug: event.slug,
          ruleSetDraftDirty: false,
        }
      },
      MARK_RULE_SET_DIRTY: (state, event) =>
        state.ruleSetDraftDirty === event.dirty
          ? state
          : { ...state, ruleSetDraftDirty: event.dirty },
      REQUEST_SAVE_RULE_SET: (state) => {
        if (state.ruleSetSaving) return state
        return { ...state, ruleSetSaving: true, lastError: null }
      },
      OPEN_DELETE_RULE_SET: (state, event) => {
        if (state.ruleSetSaving || !state.ruleSetSlugs.includes(event.slug)) {
          return state
        }
        return {
          ...state,
          lastError: null,
          overlay: {
            kind: "confirmDeleteRuleSet",
            slug: event.slug,
            name: event.name,
            ruleCount: event.ruleCount,
            submitting: false,
          },
        }
      },
      OPEN_EXPORT_REUSE: (state, event) => ({
        ...state,
        overlay: {
          kind: "exportReuse",
          format: "script",
          source: "file",
          mounts: event.mounts,
        },
      }),
      OPEN_IMPORT_RULES: (state, event) => ({
        ...state,
        lastError: null,
        overlay: {
          kind: "importRules",
          source: event.source,
          targetSlug: state.activeRuleSetSlug,
          submitting: false,
        },
      }),
    },
    confirmCloseConnection: {
      CONFIRM_CLOSE_CONNECTIONS: (state) => {
        if (
          state.overlay.kind !== "confirmCloseConnection" ||
          state.overlay.submitting
        ) {
          return state
        }
        return {
          ...state,
          lastError: null,
          overlay: { ...state.overlay, submitting: true },
        }
      },
      CLOSE_CONNECTIONS_OK: (state) => ({
        ...state,
        connectionTotal: Math.max(0, state.connectionTotal - 1),
        overlay: { kind: "none" },
        lastError: null,
      }),
      CLOSE_CONNECTIONS_ERR: (state, event) =>
        state.overlay.kind === "confirmCloseConnection"
          ? {
              ...state,
              lastError: event.message,
              overlay: { ...state.overlay, submitting: false },
            }
          : state,
      CLOSE_OVERLAY: (state) =>
        isOverlaySubmitting(state.overlay)
          ? state
          : { ...state, overlay: { kind: "none" } },
    },
    confirmCloseAllConnections: {
      CONFIRM_CLOSE_CONNECTIONS: (state) => {
        if (
          state.overlay.kind !== "confirmCloseAllConnections" ||
          state.overlay.submitting
        ) {
          return state
        }
        return {
          ...state,
          lastError: null,
          overlay: { ...state.overlay, submitting: true },
        }
      },
      CLOSE_CONNECTIONS_OK: (state) => ({
        ...state,
        connectionTotal: 0,
        overlay: { kind: "none" },
        lastError: null,
      }),
      CLOSE_CONNECTIONS_ERR: (state, event) =>
        state.overlay.kind === "confirmCloseAllConnections"
          ? {
              ...state,
              lastError: event.message,
              overlay: { ...state.overlay, submitting: false },
            }
          : state,
      CLOSE_OVERLAY: (state) =>
        isOverlaySubmitting(state.overlay)
          ? state
          : { ...state, overlay: { kind: "none" } },
    },
    confirmDeleteRuleSet: {
      CONFIRM_DELETE_RULE_SET: (state) => {
        if (
          state.overlay.kind !== "confirmDeleteRuleSet" ||
          state.overlay.submitting
        ) {
          return state
        }
        return {
          ...state,
          lastError: null,
          overlay: { ...state.overlay, submitting: true },
        }
      },
      DELETE_RULE_SET_OK: (state, event) => {
        const nextSlugs = state.ruleSetSlugs.filter(
          (slug) => slug !== event.slug
        )
        return {
          ...state,
          ruleSetSlugs: nextSlugs,
          activeRuleSetSlug: syncActiveSlug(nextSlugs, state.activeRuleSetSlug),
          ruleSetDraftDirty: false,
          overlay: { kind: "none" },
          lastError: null,
        }
      },
      DELETE_RULE_SET_ERR: (state, event) =>
        state.overlay.kind === "confirmDeleteRuleSet"
          ? {
              ...state,
              lastError: event.message,
              overlay: { ...state.overlay, submitting: false },
            }
          : state,
      CLOSE_OVERLAY: (state) =>
        isOverlaySubmitting(state.overlay)
          ? state
          : { ...state, overlay: { kind: "none" } },
    },
    viewProfileFile: {
      CLOSE_OVERLAY: (state) => ({ ...state, overlay: { kind: "none" } }),
    },
    exportReuse: {
      SET_EXPORT_FORMAT: (state, event) =>
        state.overlay.kind === "exportReuse"
          ? { ...state, overlay: { ...state.overlay, format: event.format } }
          : state,
      SET_EXPORT_SOURCE: (state, event) =>
        state.overlay.kind === "exportReuse"
          ? { ...state, overlay: { ...state.overlay, source: event.source } }
          : state,
      SET_EXPORT_MOUNTS: (state, event) =>
        state.overlay.kind === "exportReuse"
          ? { ...state, overlay: { ...state.overlay, mounts: event.mounts } }
          : state,
      CLOSE_OVERLAY: (state) => ({ ...state, overlay: { kind: "none" } }),
    },
    importRules: {
      CONFIRM_IMPORT_RULES: (state) => {
        if (state.overlay.kind !== "importRules" || state.overlay.submitting) {
          return state
        }
        return {
          ...state,
          lastError: null,
          overlay: { ...state.overlay, submitting: true },
        }
      },
      IMPORT_RULES_OK: (state, event) => {
        const nextSlugs = state.ruleSetSlugs.includes(event.targetSlug)
          ? state.ruleSetSlugs
          : [...state.ruleSetSlugs, event.targetSlug]
        return {
          ...state,
          ruleSetSlugs: nextSlugs,
          activeRuleSetSlug: event.targetSlug,
          ruleSetDraftDirty: false,
          overlay: { kind: "none" },
          lastError: null,
        }
      },
      IMPORT_RULES_ERR: (state, event) =>
        state.overlay.kind === "importRules"
          ? {
              ...state,
              lastError: event.message,
              overlay: { ...state.overlay, submitting: false },
            }
          : state,
      CLOSE_OVERLAY: (state) =>
        isOverlaySubmitting(state.overlay)
          ? state
          : { ...state, overlay: { kind: "none" } },
    },
  },
})

export const createFlClashStore = (patch?: Partial<FlClashState>) =>
  createStore(createInitialFlClashState(patch), transitionFlClash)
