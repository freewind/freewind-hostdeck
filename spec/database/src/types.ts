/**
 * Database 页面状态、互斥浮层与事件定义（SSOT）。
 */

import type {
  DatabaseBackupDeleteOutcome,
  DatabaseBackupErrorCode,
  DatabaseBackupSummary,
  DatabaseCapability,
  DatabaseDeleteTarget,
  DatabaseFilter,
  DatabaseRestoreStateSnapshot,
  DatabaseSort,
} from "./protocol"
import type { DatabaseBackupSource, DatabaseScope } from "./storage"

export type DatabaseTab = "data" | "backups"
export type BackupSourceFilter = DatabaseBackupSource | "all"
export type BackupWriteAction = "delete" | "restore" | "cancel"

/** 互斥浮层：同一时刻最多打开一个数据弹窗或备份弹窗。 */
export type DatabaseOverlay =
  | { readonly kind: "none" }
  | {
      readonly kind: "insertRecord"
      readonly openedSchemaSignature: string
      readonly draftDirty: boolean
      readonly submitting: boolean
    }
  | {
      readonly kind: "editRecord"
      readonly recordFingerprint: string
      readonly openedSchemaSignature: string
      readonly draftDirty: boolean
      readonly submitting: boolean
    }
  | {
      readonly kind: "deleteRecords"
      readonly targets: readonly DatabaseDeleteTarget[]
      readonly openedSchemaSignature: string
      readonly submitting: boolean
    }
  | {
      readonly kind: "importBackup"
      readonly importing: boolean
    }
  | {
      readonly kind: "deleteBackups"
      readonly targetIds: readonly string[]
      readonly submitting: boolean
    }
  | {
      readonly kind: "restorePlan"
      readonly backupId: string
      readonly backupFileName: string
      readonly expectedSignature: string
      readonly backupCurrent: boolean
      readonly submitting: boolean
    }

export type DatabaseState = {
  readonly tab: DatabaseTab
  readonly online: boolean
  readonly isDesktop: boolean
  /** 数据视图导航与远程快照 */
  readonly database: DatabaseScope
  readonly tableNames: readonly string[]
  readonly activeTable: string | null
  readonly tableSchemaSignature: string | null
  readonly tableCapabilities: readonly DatabaseCapability[]
  readonly structureOpen: boolean
  readonly page: number
  readonly pageSize: number
  readonly filters: readonly DatabaseFilter[]
  readonly sorts: readonly DatabaseSort[]
  readonly visibleRecordFingerprints: readonly string[]
  readonly selectedRecordFingerprint: string | null
  readonly checkedRecordFingerprints: readonly string[]
  readonly dataPageNotice: string | null
  readonly dataActionFailure: string | null
  readonly dataUnknownResult: boolean
  /** 备份视图状态 */
  readonly backupSourceFilter: BackupSourceFilter
  readonly backupPage: number
  readonly backups: readonly DatabaseBackupSummary[]
  readonly selectedBackupIds: readonly string[]
  readonly createBackupBusy: boolean
  readonly downloadingBackupId: string | null
  readonly restoreState: DatabaseRestoreStateSnapshot
  readonly cancelRestoreBlocked: boolean
  readonly backupBusyAction: BackupWriteAction | null
  readonly backupFailureAction: BackupWriteAction | null
  readonly backupFailureMessage: string | null
  readonly backupUnknownAction: BackupWriteAction | null
  readonly backupDeleteOutcome: DatabaseBackupDeleteOutcome | null
  readonly overlay: DatabaseOverlay
}

export type DatabaseEvent =
  | { readonly type: "SELECT_TAB"; readonly tab: DatabaseTab }
  | { readonly type: "SET_ONLINE"; readonly online: boolean }
  | { readonly type: "SET_DESKTOP"; readonly isDesktop: boolean }
  // 数据视图导航与快照同步
  | { readonly type: "SELECT_DATABASE"; readonly database: DatabaseScope }
  | { readonly type: "SYNC_TABLES"; readonly tableNames: readonly string[] }
  | { readonly type: "SELECT_TABLE"; readonly table: string | null }
  | {
      readonly type: "SYNC_TABLE_DETAIL"
      readonly table: string
      readonly signature: string
      readonly capabilities: readonly DatabaseCapability[]
    }
  | { readonly type: "TOGGLE_STRUCTURE"; readonly open: boolean }
  | {
      readonly type: "SET_FILTERS"
      readonly filters: readonly DatabaseFilter[]
    }
  | { readonly type: "SET_SORTS"; readonly sorts: readonly DatabaseSort[] }
  | { readonly type: "SET_PAGE"; readonly page: number }
  | { readonly type: "SET_PAGE_SIZE"; readonly pageSize: number }
  | {
      readonly type: "SYNC_VISIBLE_RECORDS"
      readonly fingerprints: readonly string[]
    }
  | { readonly type: "SELECT_RECORD"; readonly fingerprint: string | null }
  | {
      readonly type: "TOGGLE_RECORD_CHECKED"
      readonly fingerprint: string
      readonly checked: boolean
    }
  | { readonly type: "CLEAR_CHECKED_RECORDS" }
  // 数据视图写入与结果未知
  | { readonly type: "OPEN_INSERT_RECORD" }
  | { readonly type: "OPEN_EDIT_RECORD"; readonly recordFingerprint: string }
  | {
      readonly type: "OPEN_DELETE_RECORDS"
      readonly targets: readonly DatabaseDeleteTarget[]
    }
  | { readonly type: "SET_RECORD_DRAFT_DIRTY"; readonly dirty: boolean }
  | { readonly type: "SUBMIT_DATA_MUTATION" }
  | { readonly type: "DATA_MUTATION_OK"; readonly closeDetails?: boolean }
  | { readonly type: "DATA_MUTATION_ERR"; readonly message: string }
  | { readonly type: "DATA_MUTATION_UNKNOWN" }
  | { readonly type: "VERIFY_DATA_AFTER_UNKNOWN" }
  | { readonly type: "DISMISS_DATA_UNKNOWN" }
  // 备份视图查询与传输
  | {
      readonly type: "SET_BACKUP_SOURCE_FILTER"
      readonly source: BackupSourceFilter
    }
  | { readonly type: "SET_BACKUP_PAGE"; readonly page: number }
  | {
      readonly type: "SYNC_BACKUPS"
      readonly backups: readonly DatabaseBackupSummary[]
    }
  | {
      readonly type: "SYNC_RESTORE_STATE"
      readonly restoreState: DatabaseRestoreStateSnapshot
    }
  | { readonly type: "START_CREATE_BACKUP" }
  | { readonly type: "FINISH_CREATE_BACKUP" }
  | { readonly type: "START_DOWNLOAD_BACKUP"; readonly backupId: string }
  | { readonly type: "FINISH_DOWNLOAD_BACKUP" }
  | {
      readonly type: "TOGGLE_BACKUP_SELECTED"
      readonly backupId: string
      readonly selected: boolean
    }
  | { readonly type: "SELECT_ALL_BACKUPS" }
  | { readonly type: "CLEAR_BACKUP_SELECTION" }
  // 备份弹窗与危险动作
  | { readonly type: "OPEN_IMPORT_BACKUP" }
  | { readonly type: "START_IMPORT_BACKUP" }
  | { readonly type: "FINISH_IMPORT_BACKUP"; readonly ok: boolean }
  | { readonly type: "OPEN_DELETE_BACKUPS" }
  | { readonly type: "CONFIRM_DELETE_BACKUPS" }
  | {
      readonly type: "DELETE_BACKUPS_OK"
      readonly outcome: DatabaseBackupDeleteOutcome
    }
  | { readonly type: "DELETE_BACKUPS_ERR"; readonly message: string }
  | { readonly type: "DELETE_BACKUPS_UNKNOWN" }
  | { readonly type: "DISMISS_BACKUP_DELETE_OUTCOME" }
  | { readonly type: "OPEN_RESTORE_PLAN"; readonly backupId: string }
  | { readonly type: "SET_BACKUP_CURRENT"; readonly backupCurrent: boolean }
  | { readonly type: "CONFIRM_RESTORE_PLAN" }
  | { readonly type: "RESTORE_PLAN_OK" }
  | {
      readonly type: "RESTORE_PLAN_ERR"
      readonly code: DatabaseBackupErrorCode | null
      readonly message: string
    }
  | { readonly type: "RESTORE_PLAN_UNKNOWN" }
  | { readonly type: "REQUEST_CANCEL_RESTORE" }
  | { readonly type: "CANCEL_RESTORE_OK" }
  | {
      readonly type: "CANCEL_RESTORE_ERR"
      readonly code: DatabaseBackupErrorCode | null
      readonly message: string
    }
  | { readonly type: "CANCEL_RESTORE_UNKNOWN" }
  | { readonly type: "DISMISS_BACKUP_UNKNOWN" }
  | { readonly type: "CLOSE_OVERLAY" }
