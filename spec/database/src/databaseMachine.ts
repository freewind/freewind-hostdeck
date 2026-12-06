/**
 * Database 页面纯函数状态机（SSOT）。
 *
 * 事实依据：
 * - `src/web/features/database/DatabasePage.tsx`
 * - `src/web/features/database/useDatabase.ts`
 * - `src/web/features/database/use-database-editing.ts`
 * - `src/web/features/database/backups/useBackups.ts`
 * - `src/web/features/database/backups/useBackupActions.ts`
 */

import {
  createStateTable,
  createStore,
  type StateStore,
} from "../../_shared/machine"
import {
  type DatabaseCapability,
  type DatabaseOperation,
  isBackupRestorable,
} from "./protocol"
import { DATABASE_LIMITS } from "./storage"
import type { DatabaseEvent, DatabaseOverlay, DatabaseState } from "./types"

export const DATABASE_OFFLINE_NOTICE = "当前离线，操作未发送"
export const BACKUP_OFFLINE_NOTICE =
  "当前离线：写操作不会排队，也不会自动补发；联网后请重新确认目标再操作。"
export const SCHEMA_DRIFT_NOTICE = "表结构已变化，请重新读取后再提交"
export const DRAFT_SWITCH_TABLE_NOTICE =
  "有未保存的草稿：请先保存或取消，再切换表"
export const DRAFT_SWITCH_DATABASE_NOTICE =
  "有未保存的草稿：请先保存或取消，再切换库"

export const createInitialDatabaseState = (
  overrides?: Partial<DatabaseState>
): DatabaseState => ({
  tab: "data",
  online: true,
  isDesktop: true,
  database: "settings",
  tableNames: [],
  activeTable: null,
  tableSchemaSignature: null,
  tableCapabilities: [],
  structureOpen: false,
  page: 1,
  pageSize: DATABASE_LIMITS.pageSizeDefault,
  filters: [],
  sorts: [],
  visibleRecordFingerprints: [],
  selectedRecordFingerprint: null,
  checkedRecordFingerprints: [],
  dataPageNotice: null,
  dataActionFailure: null,
  dataUnknownResult: false,
  backupSourceFilter: "all",
  backupPage: 1,
  backups: [],
  selectedBackupIds: [],
  createBackupBusy: false,
  downloadingBackupId: null,
  restoreState: { plan: null, verified: false },
  cancelRestoreBlocked: false,
  backupBusyAction: null,
  backupFailureAction: null,
  backupFailureMessage: null,
  backupUnknownAction: null,
  backupDeleteOutcome: null,
  overlay: { kind: "none" },
  ...overrides,
})

const hasUnsavedRecordDraft = (overlay: DatabaseOverlay): boolean =>
  (overlay.kind === "insertRecord" || overlay.kind === "editRecord") &&
  overlay.draftDirty

const isOverlayBusy = (overlay: DatabaseOverlay): boolean => {
  switch (overlay.kind) {
    case "none":
      return false
    case "importBackup":
      return overlay.importing
    default:
      return overlay.submitting
  }
}

const capabilityMessageOf = (
  capabilities: readonly DatabaseCapability[],
  operation: DatabaseOperation
): string | null => {
  const cap = capabilities.find((item) => item.operation === operation)
  if (!cap || cap.allowed) return null
  return cap.message
}

const isDataMutationInFlight = (overlay: DatabaseOverlay): boolean =>
  (overlay.kind === "insertRecord" ||
    overlay.kind === "editRecord" ||
    overlay.kind === "deleteRecords") &&
  overlay.submitting

export const transitionDatabase = createStateTable<
  DatabaseState,
  DatabaseEvent,
  DatabaseOverlay["kind"]
>({
  getMode: (state) => state.overlay.kind,
  states: {
    none: {
      OPEN_INSERT_RECORD: (state) => {
        if (
          state.activeTable === null ||
          state.tableSchemaSignature === null ||
          !state.online ||
          capabilityMessageOf(state.tableCapabilities, "insert") !== null
        ) {
          return state
        }
        return {
          ...state,
          dataPageNotice: null,
          dataActionFailure: null,
          overlay: {
            kind: "insertRecord",
            openedSchemaSignature: state.tableSchemaSignature,
            draftDirty: false,
            submitting: false,
          },
        }
      },
      OPEN_EDIT_RECORD: (state, event) => {
        if (
          state.activeTable === null ||
          state.tableSchemaSignature === null ||
          !state.online ||
          capabilityMessageOf(state.tableCapabilities, "update") !== null
        ) {
          return state
        }
        return {
          ...state,
          dataPageNotice: null,
          dataActionFailure: null,
          overlay: {
            kind: "editRecord",
            recordFingerprint: event.recordFingerprint,
            openedSchemaSignature: state.tableSchemaSignature,
            draftDirty: false,
            submitting: false,
          },
        }
      },
      OPEN_DELETE_RECORDS: (state, event) => {
        if (
          state.activeTable === null ||
          state.tableSchemaSignature === null ||
          event.targets.length === 0 ||
          !state.online ||
          capabilityMessageOf(state.tableCapabilities, "delete") !== null
        ) {
          return state
        }
        return {
          ...state,
          dataPageNotice: null,
          dataActionFailure: null,
          overlay: {
            kind: "deleteRecords",
            targets: event.targets,
            openedSchemaSignature: state.tableSchemaSignature,
            submitting: false,
          },
        }
      },
      OPEN_IMPORT_BACKUP: (state) => ({
        ...state,
        overlay: { kind: "importBackup", importing: false },
      }),
      OPEN_DELETE_BACKUPS: (state) => {
        if (
          state.selectedBackupIds.length === 0 ||
          state.backupBusyAction !== null
        ) {
          return state
        }
        return {
          ...state,
          backupFailureAction:
            state.backupFailureAction === "delete"
              ? null
              : state.backupFailureAction,
          backupFailureMessage:
            state.backupFailureAction === "delete"
              ? null
              : state.backupFailureMessage,
          backupUnknownAction: null,
          overlay: {
            kind: "deleteBackups",
            targetIds: state.selectedBackupIds,
            submitting: false,
          },
        }
      },
      OPEN_RESTORE_PLAN: (state, event) => {
        const target = state.backups.find((b) => b.id === event.backupId)
        if (!target || !isBackupRestorable(target)) return state
        return {
          ...state,
          backupFailureAction:
            state.backupFailureAction === "restore"
              ? null
              : state.backupFailureAction,
          backupFailureMessage:
            state.backupFailureAction === "restore"
              ? null
              : state.backupFailureMessage,
          backupUnknownAction: null,
          overlay: {
            kind: "restorePlan",
            backupId: target.id,
            backupFileName: target.fileName,
            expectedSignature: target.contentSignature,
            backupCurrent: true,
            submitting: false,
          },
        }
      },
    },
    insertRecord: {
      SET_RECORD_DRAFT_DIRTY: (state, event) => {
        if (state.overlay.kind !== "insertRecord") return state
        if (state.overlay.draftDirty === event.dirty) return state
        return {
          ...state,
          overlay: { ...state.overlay, draftDirty: event.dirty },
        }
      },
      SUBMIT_DATA_MUTATION: (state) => {
        if (state.overlay.kind !== "insertRecord" || state.overlay.submitting) {
          return state
        }
        if (!state.online) {
          return { ...state, dataPageNotice: DATABASE_OFFLINE_NOTICE }
        }
        if (
          state.tableSchemaSignature !== state.overlay.openedSchemaSignature
        ) {
          return { ...state, dataPageNotice: SCHEMA_DRIFT_NOTICE }
        }
        const capError = capabilityMessageOf(state.tableCapabilities, "insert")
        if (capError !== null) {
          return { ...state, dataPageNotice: capError }
        }
        return {
          ...state,
          dataPageNotice: null,
          dataActionFailure: null,
          overlay: { ...state.overlay, submitting: true },
        }
      },
      DATA_MUTATION_OK: (state) => {
        if (!isDataMutationInFlight(state.overlay)) return state
        return {
          ...state,
          dataPageNotice: null,
          dataActionFailure: null,
          dataUnknownResult: false,
          checkedRecordFingerprints: [],
          overlay: { kind: "none" },
        }
      },
      DATA_MUTATION_ERR: (state, event) => {
        if (!isDataMutationInFlight(state.overlay)) return state
        if (state.overlay.kind !== "insertRecord") return state
        // 失败保留弹窗与草稿
        return {
          ...state,
          dataActionFailure: event.message,
          overlay: { ...state.overlay, submitting: false },
        }
      },
      DATA_MUTATION_UNKNOWN: (state) => {
        if (!isDataMutationInFlight(state.overlay)) return state
        if (state.overlay.kind !== "insertRecord") return state
        return {
          ...state,
          dataUnknownResult: true,
          overlay: { ...state.overlay, submitting: false },
        }
      },
    },
    editRecord: {
      SET_RECORD_DRAFT_DIRTY: (state, event) => {
        if (state.overlay.kind !== "editRecord") return state
        if (state.overlay.draftDirty === event.dirty) return state
        return {
          ...state,
          overlay: { ...state.overlay, draftDirty: event.dirty },
        }
      },
      SUBMIT_DATA_MUTATION: (state) => {
        if (state.overlay.kind !== "editRecord" || state.overlay.submitting) {
          return state
        }
        if (!state.online) {
          return { ...state, dataPageNotice: DATABASE_OFFLINE_NOTICE }
        }
        if (
          state.tableSchemaSignature !== state.overlay.openedSchemaSignature
        ) {
          return { ...state, dataPageNotice: SCHEMA_DRIFT_NOTICE }
        }
        const capError = capabilityMessageOf(state.tableCapabilities, "update")
        if (capError !== null) {
          return { ...state, dataPageNotice: capError }
        }
        return {
          ...state,
          dataPageNotice: null,
          dataActionFailure: null,
          overlay: { ...state.overlay, submitting: true },
        }
      },
      DATA_MUTATION_OK: (state) => {
        if (!isDataMutationInFlight(state.overlay)) return state
        return {
          ...state,
          dataPageNotice: null,
          dataActionFailure: null,
          dataUnknownResult: false,
          checkedRecordFingerprints: [],
          overlay: { kind: "none" },
        }
      },
      DATA_MUTATION_ERR: (state, event) => {
        if (!isDataMutationInFlight(state.overlay)) return state
        if (state.overlay.kind !== "editRecord") return state
        return {
          ...state,
          dataActionFailure: event.message,
          overlay: { ...state.overlay, submitting: false },
        }
      },
      DATA_MUTATION_UNKNOWN: (state) => {
        if (!isDataMutationInFlight(state.overlay)) return state
        if (state.overlay.kind !== "editRecord") return state
        return {
          ...state,
          dataUnknownResult: true,
          overlay: { ...state.overlay, submitting: false },
        }
      },
    },
    deleteRecords: {
      SUBMIT_DATA_MUTATION: (state) => {
        if (
          state.overlay.kind !== "deleteRecords" ||
          state.overlay.submitting
        ) {
          return state
        }
        if (!state.online) {
          return { ...state, dataPageNotice: DATABASE_OFFLINE_NOTICE }
        }
        if (
          state.tableSchemaSignature !== state.overlay.openedSchemaSignature
        ) {
          return { ...state, dataPageNotice: SCHEMA_DRIFT_NOTICE }
        }
        const capError = capabilityMessageOf(state.tableCapabilities, "delete")
        if (capError !== null) {
          return { ...state, dataPageNotice: capError }
        }
        return {
          ...state,
          dataPageNotice: null,
          dataActionFailure: null,
          overlay: { ...state.overlay, submitting: true },
        }
      },
      DATA_MUTATION_OK: (state, event) => {
        if (!isDataMutationInFlight(state.overlay)) return state
        return {
          ...state,
          dataPageNotice: null,
          dataActionFailure: null,
          dataUnknownResult: false,
          checkedRecordFingerprints: [],
          selectedRecordFingerprint:
            event.closeDetails === true
              ? null
              : state.selectedRecordFingerprint,
          overlay: { kind: "none" },
        }
      },
      DATA_MUTATION_ERR: (state, event) => {
        if (!isDataMutationInFlight(state.overlay)) return state
        if (state.overlay.kind !== "deleteRecords") return state
        return {
          ...state,
          dataActionFailure: event.message,
          overlay: { ...state.overlay, submitting: false },
        }
      },
      DATA_MUTATION_UNKNOWN: (state) => {
        if (!isDataMutationInFlight(state.overlay)) return state
        if (state.overlay.kind !== "deleteRecords") return state
        return {
          ...state,
          dataUnknownResult: true,
          overlay: { ...state.overlay, submitting: false },
        }
      },
    },
    importBackup: {
      START_IMPORT_BACKUP: (state) => {
        if (state.overlay.kind !== "importBackup" || state.overlay.importing) {
          return state
        }
        return {
          ...state,
          overlay: { kind: "importBackup", importing: true },
        }
      },
      FINISH_IMPORT_BACKUP: (state, event) => {
        if (state.overlay.kind !== "importBackup" || !state.overlay.importing) {
          return state
        }
        return {
          ...state,
          overlay: event.ok
            ? { kind: "none" }
            : { kind: "importBackup", importing: false },
        }
      },
    },
    deleteBackups: {
      CONFIRM_DELETE_BACKUPS: (state) => {
        if (
          state.overlay.kind !== "deleteBackups" ||
          state.overlay.submitting ||
          state.backupBusyAction !== null
        ) {
          return state
        }
        if (!state.online) {
          return {
            ...state,
            backupFailureAction: "delete",
            backupFailureMessage: BACKUP_OFFLINE_NOTICE,
          }
        }
        return {
          ...state,
          backupBusyAction: "delete",
          backupFailureAction: null,
          backupFailureMessage: null,
          overlay: { ...state.overlay, submitting: true },
        }
      },
      DELETE_BACKUPS_OK: (state, event) => {
        if (
          state.overlay.kind !== "deleteBackups" ||
          !state.overlay.submitting
        ) {
          return state
        }
        const deletedIds = new Set(event.outcome.deleted.map((item) => item.id))
        const remainingBackups = state.backups.filter(
          (item) => !deletedIds.has(item.id)
        )
        // 失败条目保持选中，成功的移出选中
        const failedIds = event.outcome.failed.map((item) => item.id)
        return {
          ...state,
          backups: remainingBackups,
          selectedBackupIds: failedIds.filter((id) =>
            remainingBackups.some((b) => b.id === id)
          ),
          backupBusyAction: null,
          backupUnknownAction: null,
          backupDeleteOutcome: event.outcome,
          overlay: { kind: "none" },
        }
      },
      DELETE_BACKUPS_ERR: (state, event) => {
        if (
          state.overlay.kind !== "deleteBackups" ||
          !state.overlay.submitting
        ) {
          return state
        }
        return {
          ...state,
          backupBusyAction: null,
          backupFailureAction: "delete",
          backupFailureMessage: event.message,
          overlay: { ...state.overlay, submitting: false },
        }
      },
      DELETE_BACKUPS_UNKNOWN: (state) => {
        if (
          state.overlay.kind !== "deleteBackups" ||
          !state.overlay.submitting
        ) {
          return state
        }
        return {
          ...state,
          backupBusyAction: null,
          backupUnknownAction: "delete",
          overlay: { ...state.overlay, submitting: false },
        }
      },
    },
    restorePlan: {
      SET_BACKUP_CURRENT: (state, event) => {
        if (state.overlay.kind !== "restorePlan" || state.overlay.submitting) {
          return state
        }
        if (state.overlay.backupCurrent === event.backupCurrent) return state
        return {
          ...state,
          overlay: { ...state.overlay, backupCurrent: event.backupCurrent },
        }
      },
      CONFIRM_RESTORE_PLAN: (state) => {
        if (
          state.overlay.kind !== "restorePlan" ||
          state.overlay.submitting ||
          state.backupBusyAction !== null
        ) {
          return state
        }
        if (!state.online) {
          return {
            ...state,
            backupFailureAction: "restore",
            backupFailureMessage: BACKUP_OFFLINE_NOTICE,
          }
        }
        return {
          ...state,
          backupBusyAction: "restore",
          backupFailureAction: null,
          backupFailureMessage: null,
          overlay: { ...state.overlay, submitting: true },
        }
      },
      RESTORE_PLAN_OK: (state) => {
        if (state.overlay.kind !== "restorePlan" || !state.overlay.submitting) {
          return state
        }
        return {
          ...state,
          backupBusyAction: null,
          backupUnknownAction: null,
          cancelRestoreBlocked: false,
          overlay: { kind: "none" },
        }
      },
      RESTORE_PLAN_ERR: (state, event) => {
        if (state.overlay.kind !== "restorePlan" || !state.overlay.submitting) {
          return state
        }
        return {
          ...state,
          backupBusyAction: null,
          backupFailureAction: "restore",
          backupFailureMessage: event.message,
          overlay: { ...state.overlay, submitting: false },
        }
      },
      RESTORE_PLAN_UNKNOWN: (state) => {
        if (state.overlay.kind !== "restorePlan" || !state.overlay.submitting) {
          return state
        }
        return {
          ...state,
          backupBusyAction: null,
          backupUnknownAction: "restore",
          overlay: { ...state.overlay, submitting: false },
        }
      },
    },
  },
  onAny: {
    SELECT_TAB: (state, event) => {
      if (state.tab === event.tab) return state
      return { ...state, tab: event.tab }
    },
    SET_ONLINE: (state, event) => {
      if (state.online === event.online) return state
      return { ...state, online: event.online }
    },
    SET_DESKTOP: (state, event) => {
      if (state.isDesktop === event.isDesktop) return state
      return { ...state, isDesktop: event.isDesktop }
    },
    SELECT_DATABASE: (state, event) => {
      if (state.database === event.database) return state
      if (hasUnsavedRecordDraft(state.overlay)) {
        return { ...state, dataPageNotice: DRAFT_SWITCH_DATABASE_NOTICE }
      }
      if (isOverlayBusy(state.overlay)) return state
      return {
        ...state,
        database: event.database,
        tableNames: [],
        activeTable: null,
        tableSchemaSignature: null,
        tableCapabilities: [],
        page: 1,
        filters: [],
        sorts: [],
        visibleRecordFingerprints: [],
        selectedRecordFingerprint: null,
        checkedRecordFingerprints: [],
        dataPageNotice: null,
        dataActionFailure: null,
        dataUnknownResult: false,
        overlay: { kind: "none" },
      }
    },
    SYNC_TABLES: (state, event) => {
      const stillValid =
        state.activeTable !== null &&
        event.tableNames.includes(state.activeTable)
      return {
        ...state,
        tableNames: event.tableNames,
        activeTable: stillValid ? state.activeTable : null,
        tableSchemaSignature: stillValid ? state.tableSchemaSignature : null,
        tableCapabilities: stillValid ? state.tableCapabilities : [],
      }
    },
    SELECT_TABLE: (state, event) => {
      if (state.activeTable === event.table) return state
      if (hasUnsavedRecordDraft(state.overlay)) {
        return { ...state, dataPageNotice: DRAFT_SWITCH_TABLE_NOTICE }
      }
      if (isOverlayBusy(state.overlay)) return state
      if (event.table !== null && !state.tableNames.includes(event.table)) {
        return state
      }
      return {
        ...state,
        activeTable: event.table,
        tableSchemaSignature: null,
        tableCapabilities: [],
        page: 1,
        filters: [],
        sorts: [],
        visibleRecordFingerprints: [],
        selectedRecordFingerprint: null,
        checkedRecordFingerprints: [],
        dataPageNotice: null,
        dataActionFailure: null,
        dataUnknownResult: false,
        overlay: { kind: "none" },
      }
    },
    SYNC_TABLE_DETAIL: (state, event) => {
      if (state.activeTable !== event.table) return state
      return {
        ...state,
        tableSchemaSignature: event.signature,
        tableCapabilities: event.capabilities,
      }
    },
    TOGGLE_STRUCTURE: (state, event) => {
      if (state.structureOpen === event.open) return state
      return { ...state, structureOpen: event.open }
    },
    SET_FILTERS: (state, event) => {
      if (event.filters.length > DATABASE_LIMITS.filterMax) return state
      return { ...state, filters: event.filters, page: 1 }
    },
    SET_SORTS: (state, event) => {
      if (event.sorts.length > DATABASE_LIMITS.sortMax) return state
      return { ...state, sorts: event.sorts, page: 1 }
    },
    SET_PAGE: (state, event) => {
      if (
        !Number.isInteger(event.page) ||
        event.page < 1 ||
        event.page > DATABASE_LIMITS.pageMax ||
        event.page === state.page
      ) {
        return state
      }
      return { ...state, page: event.page }
    },
    SET_PAGE_SIZE: (state, event) => {
      if (
        !Number.isInteger(event.pageSize) ||
        event.pageSize < 1 ||
        event.pageSize > DATABASE_LIMITS.pageSizeMax ||
        event.pageSize === state.pageSize
      ) {
        return state
      }
      return { ...state, pageSize: event.pageSize, page: 1 }
    },
    SYNC_VISIBLE_RECORDS: (state, event) => {
      const visible = new Set(event.fingerprints)
      // 当前页勾选只保留仍在当前页中的记录（不跨页累积）
      const nextChecked = state.checkedRecordFingerprints.filter((fp) =>
        visible.has(fp)
      )
      return {
        ...state,
        visibleRecordFingerprints: event.fingerprints,
        checkedRecordFingerprints: nextChecked,
      }
    },
    SELECT_RECORD: (state, event) => {
      if (state.activeTable === null && event.fingerprint !== null) return state
      if (state.selectedRecordFingerprint === event.fingerprint) return state
      return { ...state, selectedRecordFingerprint: event.fingerprint }
    },
    TOGGLE_RECORD_CHECKED: (state, event) => {
      if (!state.visibleRecordFingerprints.includes(event.fingerprint)) {
        return state
      }
      const exists = state.checkedRecordFingerprints.includes(event.fingerprint)
      if (event.checked && exists) return state
      if (!event.checked && !exists) return state
      return {
        ...state,
        checkedRecordFingerprints: event.checked
          ? [...state.checkedRecordFingerprints, event.fingerprint]
          : state.checkedRecordFingerprints.filter(
              (fp) => fp !== event.fingerprint
            ),
      }
    },
    CLEAR_CHECKED_RECORDS: (state) => {
      if (state.checkedRecordFingerprints.length === 0) return state
      return { ...state, checkedRecordFingerprints: [] }
    },
    VERIFY_DATA_AFTER_UNKNOWN: (state) => {
      // 核实只读重查，绝不自动清除 dataUnknownResult（需用户显式点击已核对）
      return state
    },
    DISMISS_DATA_UNKNOWN: (state) => {
      if (!state.dataUnknownResult) return state
      return { ...state, dataUnknownResult: false }
    },
    SET_BACKUP_SOURCE_FILTER: (state, event) => {
      if (state.backupSourceFilter === event.source) return state
      return { ...state, backupSourceFilter: event.source, backupPage: 1 }
    },
    SET_BACKUP_PAGE: (state, event) => {
      if (
        !Number.isInteger(event.page) ||
        event.page < 1 ||
        event.page === state.backupPage
      ) {
        return state
      }
      return { ...state, backupPage: event.page }
    },
    SYNC_BACKUPS: (state, event) => {
      const validIds = new Set(event.backups.map((b) => b.id))
      return {
        ...state,
        backups: event.backups,
        selectedBackupIds: state.selectedBackupIds.filter((id) =>
          validIds.has(id)
        ),
      }
    },
    SYNC_RESTORE_STATE: (state, event) => ({
      ...state,
      restoreState: event.restoreState,
      cancelRestoreBlocked:
        event.restoreState.plan?.status === "planned"
          ? state.cancelRestoreBlocked
          : false,
    }),
    START_CREATE_BACKUP: (state) => {
      if (state.createBackupBusy) return state
      return { ...state, createBackupBusy: true }
    },
    FINISH_CREATE_BACKUP: (state) => {
      if (!state.createBackupBusy) return state
      return { ...state, createBackupBusy: false }
    },
    START_DOWNLOAD_BACKUP: (state, event) => {
      if (state.downloadingBackupId !== null) return state
      if (!state.backups.some((b) => b.id === event.backupId)) return state
      return { ...state, downloadingBackupId: event.backupId }
    },
    FINISH_DOWNLOAD_BACKUP: (state) => {
      if (state.downloadingBackupId === null) return state
      return { ...state, downloadingBackupId: null }
    },
    TOGGLE_BACKUP_SELECTED: (state, event) => {
      if (!state.backups.some((b) => b.id === event.backupId)) return state
      const exists = state.selectedBackupIds.includes(event.backupId)
      if (event.selected && exists) return state
      if (!event.selected && !exists) return state
      return {
        ...state,
        selectedBackupIds: event.selected
          ? [...state.selectedBackupIds, event.backupId]
          : state.selectedBackupIds.filter((id) => id !== event.backupId),
      }
    },
    SELECT_ALL_BACKUPS: (state) => {
      const allIds = state.backups.map((b) => b.id)
      if (allIds.length === state.selectedBackupIds.length) return state
      return { ...state, selectedBackupIds: allIds }
    },
    CLEAR_BACKUP_SELECTION: (state) => {
      if (state.selectedBackupIds.length === 0) return state
      return { ...state, selectedBackupIds: [] }
    },
    DISMISS_BACKUP_DELETE_OUTCOME: (state) => {
      if (state.backupDeleteOutcome === null) return state
      return { ...state, backupDeleteOutcome: null }
    },
    REQUEST_CANCEL_RESTORE: (state) => {
      if (
        state.restoreState.plan?.status !== "planned" ||
        state.cancelRestoreBlocked ||
        state.backupBusyAction !== null
      ) {
        return state
      }
      if (!state.online) {
        return {
          ...state,
          backupFailureAction: "cancel",
          backupFailureMessage: BACKUP_OFFLINE_NOTICE,
        }
      }
      return {
        ...state,
        backupBusyAction: "cancel",
        backupFailureAction: null,
        backupFailureMessage: null,
      }
    },
    CANCEL_RESTORE_OK: (state) => {
      if (state.backupBusyAction !== "cancel") return state
      return {
        ...state,
        backupBusyAction: null,
        backupUnknownAction: null,
        cancelRestoreBlocked: true,
        restoreState:
          state.restoreState.plan === null
            ? state.restoreState
            : {
                plan: { ...state.restoreState.plan, status: "cancelled" },
                verified: false,
              },
      }
    },
    CANCEL_RESTORE_ERR: (state, event) => {
      if (state.backupBusyAction !== "cancel") return state
      return {
        ...state,
        backupBusyAction: null,
        backupFailureAction: "cancel",
        backupFailureMessage: event.message,
        cancelRestoreBlocked:
          event.code === "restore_not_cancellable"
            ? true
            : state.cancelRestoreBlocked,
      }
    },
    CANCEL_RESTORE_UNKNOWN: (state) => {
      if (state.backupBusyAction !== "cancel") return state
      return {
        ...state,
        backupBusyAction: null,
        backupUnknownAction: "cancel",
      }
    },
    DISMISS_BACKUP_UNKNOWN: (state) => {
      if (state.backupUnknownAction === null) return state
      return { ...state, backupUnknownAction: null }
    },
    CLOSE_OVERLAY: (state) => {
      if (state.overlay.kind === "none") return state
      if (isOverlayBusy(state.overlay)) return state
      return { ...state, overlay: { kind: "none" } }
    },
  },
})

export const createDatabaseStore = (
  initial?: Partial<DatabaseState>
): StateStore<DatabaseState, DatabaseEvent> =>
  createStore(createInitialDatabaseState(initial), transitionDatabase)
