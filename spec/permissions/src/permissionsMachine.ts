/**
 * Permissions 模块纯函数状态机（SSOT）。
 */

import {
  createStateTable,
  createStore,
  type StateStore,
} from "../../_shared/machine"
import { collectBatchOutdatedTargets, formatResetAllWarning } from "./protocol"
import { getPermDefinition, hasTccRecord, type PermId } from "./storage"
import type {
  PermissionsEvent,
  PermissionsPhase,
  PermissionsState,
} from "./types"

export const overrideKey = (rowId: string, perm: PermId): string =>
  `${rowId}|${perm}`

export const createInitialPermissionsState = (
  overrides?: Partial<PermissionsState>
): PermissionsState => ({
  phase: "loading",
  loadError: null,
  scanning: true,
  tccAccess: null,
  tccRecordCount: 0,
  outdatedCount: 0,
  helperAvailable: false,
  rows: [],
  query: "",
  showPath: false,
  pendingOverrides: {},
  statusNote: null,
  overlay: { kind: "none" },
  ...overrides,
})

const applyLoadOk = (
  state: PermissionsState,
  event: Extract<PermissionsEvent, { readonly type: "LOAD_OK" }>
): PermissionsState => ({
  ...state,
  phase: "ready",
  loadError: null,
  scanning: false,
  tccAccess: event.response.tccAccess,
  tccRecordCount: event.response.tccRecordCount,
  outdatedCount: event.response.outdatedCount,
  helperAvailable: event.response.helperAvailable,
  rows: event.response.rows,
  pendingOverrides: {},
})

export const transitionPermissions = createStateTable<
  PermissionsState,
  PermissionsEvent,
  PermissionsPhase
>({
  getMode: (state) => state.phase,
  states: {
    loading: {
      LOAD_OK: applyLoadOk,
      LOAD_ERR: (state, event) => ({
        ...state,
        phase: "error",
        scanning: false,
        loadError: event.message,
      }),
    },
    error: {
      LOAD_START: (state) => ({
        ...state,
        phase: "loading",
        scanning: true,
        loadError: null,
      }),
      LOAD_OK: applyLoadOk,
    },
    ready: {
      LOAD_START: (state) => {
        if (state.scanning) return state
        return { ...state, scanning: true }
      },
      LOAD_OK: applyLoadOk,
      LOAD_ERR: (state, event) => ({
        ...state,
        scanning: false,
        statusNote: event.message,
      }),
      SET_QUERY: (state, event) => {
        if (state.query === event.query) return state
        return { ...state, query: event.query }
      },
      TOGGLE_SHOW_PATH: (state) => ({
        ...state,
        showPath: !state.showPath,
      }),
      OPEN_APP_DETAIL: (state, event) => {
        const row = state.rows.find((item) => item.id === event.rowId)
        if (!row) return state
        return {
          ...state,
          overlay: { kind: "app_detail", rowId: row.id },
        }
      },
      OPEN_RESET_SINGLE: (state, event) => {
        const row = state.rows.find((item) => item.id === event.rowId)
        if (!row?.bundleId) return state
        const def = getPermDefinition(event.perm)
        if (!def.canSelfRequest) return state
        const current =
          state.pendingOverrides[overrideKey(row.id, event.perm)] ??
          row.states[event.perm]
        if (!hasTccRecord(current)) return state
        return {
          ...state,
          overlay: {
            kind: "confirm_reset_single",
            rowId: row.id,
            appName: row.name,
            bundleId: row.bundleId,
            perm: event.perm,
            submitting: false,
          },
        }
      },
      OPEN_RESET_ALL: (state, event) => {
        const row = state.rows.find((item) => item.id === event.rowId)
        if (!row?.bundleId) return state
        return {
          ...state,
          overlay: {
            kind: "confirm_reset_all",
            rowId: row.id,
            appName: row.name,
            bundleId: row.bundleId,
            warningMessage: formatResetAllWarning(row),
            submitting: false,
          },
        }
      },
      OPEN_BATCH_OUTDATED: (state) => {
        const targets = collectBatchOutdatedTargets(state.rows)
        if (targets.length === 0) return state
        return {
          ...state,
          overlay: {
            kind: "confirm_batch_outdated",
            targets,
            submitting: false,
          },
        }
      },
      CONFIRM_ACTION: (state) => {
        if (
          state.overlay.kind !== "confirm_reset_single" &&
          state.overlay.kind !== "confirm_reset_all" &&
          state.overlay.kind !== "confirm_batch_outdated"
        ) {
          return state
        }
        if (state.overlay.submitting) return state
        return {
          ...state,
          overlay: { ...state.overlay, submitting: true },
        }
      },
      RESET_SINGLE_OK: (state, event) => ({
        ...state,
        pendingOverrides: {
          ...state.pendingOverrides,
          [overrideKey(event.rowId, event.perm)]: "none",
        },
        statusNote: event.message,
        overlay: { kind: "none" },
      }),
      RESET_ALL_OK: (state, event) => {
        const nextOverrides = { ...state.pendingOverrides }
        for (const perm of event.clearedPerms) {
          nextOverrides[overrideKey(event.rowId, perm)] = "none"
        }
        return {
          ...state,
          pendingOverrides: nextOverrides,
          statusNote: event.message,
          overlay: { kind: "none" },
        }
      },
      BATCH_OUTDATED_OK: (state, event) => {
        const nextOverrides = { ...state.pendingOverrides }
        for (const item of event.cleared) {
          for (const row of state.rows) {
            if (row.bundleId === item.bundleId) {
              nextOverrides[overrideKey(row.id, item.perm)] = "none"
            }
          }
        }
        return {
          ...state,
          pendingOverrides: nextOverrides,
          outdatedCount: Math.max(
            0,
            state.outdatedCount - event.cleared.length
          ),
          statusNote: event.message,
          overlay: { kind: "none" },
        }
      },
      ACTION_ERR: (state, event) => ({
        ...state,
        statusNote: event.message,
        overlay:
          state.overlay.kind === "confirm_reset_single" ||
          state.overlay.kind === "confirm_reset_all" ||
          state.overlay.kind === "confirm_batch_outdated"
            ? { ...state.overlay, submitting: false }
            : state.overlay,
      }),
      PANEL_OPENED: (state, event) => ({
        ...state,
        statusNote: event.message,
      }),
      CLOSE_OVERLAY: (state) => {
        if (state.overlay.kind === "none") return state
        if (
          (state.overlay.kind === "confirm_reset_single" ||
            state.overlay.kind === "confirm_reset_all" ||
            state.overlay.kind === "confirm_batch_outdated") &&
          state.overlay.submitting
        ) {
          return state
        }
        return { ...state, overlay: { kind: "none" } }
      },
    },
  },
})

export const createPermissionsStore = (
  initial?: Partial<PermissionsState>
): StateStore<PermissionsState, PermissionsEvent> =>
  createStore(createInitialPermissionsState(initial), transitionPermissions)
