/**
 * Database 视图与布局派生纯函数（SSOT）。
 *
 * 严格无副作用：所有组件的显隐、禁用、互斥弹窗与结果未知横幅均由此派生。
 */

import { DATABASE_OFFLINE_NOTICE } from "./databaseMachine"
import type {
  DatabaseBackupDeleteOutcome,
  DatabaseCapability,
  DatabaseOperation,
  DatabaseRestoreStatus,
} from "./protocol"
import type { DatabaseScope } from "./storage"
import type { BackupSourceFilter, DatabaseState, DatabaseTab } from "./types"

const capabilityHint = (
  capabilities: readonly DatabaseCapability[],
  operation: DatabaseOperation
): string | null => {
  const cap = capabilities.find((item) => item.operation === operation)
  if (!cap || cap.allowed) return null
  return cap.message
}

export type DatabaseView = {
  readonly DatabaseTabNav: {
    readonly activeTab: DatabaseTab
  }
  readonly ScopeSelectorControl: {
    readonly visible: boolean
    readonly value: DatabaseScope
    readonly disabled: boolean
  }
  readonly TableComboboxControl: {
    readonly visible: boolean
    readonly activeTable: string | null
    readonly disabled: boolean
  }
  readonly InsertRecordButton: {
    readonly visible: boolean
    readonly disabled: boolean
    readonly hint: string | null
  }
  readonly PageNoticeBanner: {
    readonly visible: boolean
    readonly message: string | null
  }
  readonly ActionFailureBanner: {
    readonly visible: boolean
    readonly message: string | null
  }
  readonly DataUnknownResultBanner: {
    readonly visible: boolean
  }
  readonly TableStructureCollapsible: {
    readonly visible: boolean
    readonly open: boolean
  }
  readonly RecordListCard: {
    readonly visible: boolean
    readonly page: number
    readonly pageSize: number
    readonly checkedCount: number
    readonly canDeleteChecked: boolean
  }
  readonly RecordDetailsPanel: {
    readonly visible: boolean
    readonly hasSelection: boolean
    readonly canEdit: boolean
    readonly canDelete: boolean
  }
  readonly RecordDetailsSheet: {
    readonly open: boolean
    readonly recordFingerprint: string | null
  }
  readonly RecordFormDialog: {
    readonly open: boolean
    readonly mode: "insert" | "edit" | null
    readonly dirty: boolean
    readonly submitting: boolean
    readonly canDismiss: boolean
    readonly preventOutsideDismiss: boolean
    readonly schemaStale: boolean
    readonly unknownVisible: boolean
    readonly errorMessage: string | null
  }
  readonly DeleteRecordsDialog: {
    readonly open: boolean
    readonly targetCount: number
    readonly submitting: boolean
    readonly canDismiss: boolean
    readonly schemaStale: boolean
    readonly unknownVisible: boolean
    readonly errorMessage: string | null
  }
  readonly BackupsPanelRegion: {
    readonly visible: boolean
  }
  readonly RestoreStatusCard: {
    readonly visible: boolean
    readonly status: DatabaseRestoreStatus | null
    readonly verified: boolean
  }
  readonly CancelRestoreButton: {
    readonly visible: boolean
    readonly disabled: boolean
    readonly loading: boolean
  }
  readonly BackupCancelUnknownBanner: {
    readonly visible: boolean
  }
  readonly BackupDeleteResultAlert: {
    readonly visible: boolean
    readonly outcome: DatabaseBackupDeleteOutcome | null
  }
  readonly CreateBackupButton: {
    readonly visible: boolean
    readonly disabled: boolean
  }
  readonly ImportBackupButton: {
    readonly visible: boolean
    readonly disabled: boolean
  }
  readonly BackupSourceFilterControl: {
    readonly visible: boolean
    readonly value: BackupSourceFilter
  }
  readonly DeleteSelectedBackupsButton: {
    readonly visible: boolean
    readonly count: number
    readonly disabled: boolean
  }
  readonly BackupImportDialog: {
    readonly open: boolean
    readonly importing: boolean
    readonly canDismiss: boolean
  }
  readonly DeleteBackupsDialog: {
    readonly open: boolean
    readonly targetCount: number
    readonly submitting: boolean
    readonly canDismiss: boolean
    readonly unknownVisible: boolean
    readonly errorMessage: string | null
  }
  readonly RestorePlanDialog: {
    readonly open: boolean
    readonly backupId: string | null
    readonly backupFileName: string | null
    readonly backupCurrent: boolean
    readonly submitting: boolean
    readonly canDismiss: boolean
    readonly unknownVisible: boolean
    readonly errorMessage: string | null
  }
}

export const deriveDatabaseView = (state: DatabaseState): DatabaseView => {
  const isDataTab = state.tab === "data"
  const isBackupsTab = state.tab === "backups"
  const hasTableDetail =
    state.activeTable !== null && state.tableSchemaSignature !== null
  const insertHint = capabilityHint(state.tableCapabilities, "insert")
  const updateHint = capabilityHint(state.tableCapabilities, "update")
  const deleteHint = capabilityHint(state.tableCapabilities, "delete")

  const dirty =
    (state.overlay.kind === "insertRecord" ||
      state.overlay.kind === "editRecord") &&
    state.overlay.draftDirty

  const isDataDialogOpen =
    state.overlay.kind === "insertRecord" ||
    state.overlay.kind === "editRecord" ||
    state.overlay.kind === "deleteRecords"

  const effectiveDataFailure = !state.online
    ? DATABASE_OFFLINE_NOTICE
    : state.dataActionFailure

  const isRecordFormOpen =
    state.overlay.kind === "insertRecord" || state.overlay.kind === "editRecord"
  const recordFormSubmitting = isRecordFormOpen && state.overlay.submitting
  const recordFormSchemaStale =
    isRecordFormOpen &&
    state.tableSchemaSignature !== state.overlay.openedSchemaSignature

  const isDeleteRecordsOpen = state.overlay.kind === "deleteRecords"
  const deleteRecordsSubmitting =
    isDeleteRecordsOpen && state.overlay.submitting
  const deleteRecordsSchemaStale =
    isDeleteRecordsOpen &&
    state.tableSchemaSignature !== state.overlay.openedSchemaSignature

  const isImportOpen = state.overlay.kind === "importBackup"
  const isDeleteBackupsOpen = state.overlay.kind === "deleteBackups"
  const isRestorePlanOpen = state.overlay.kind === "restorePlan"

  const planStatus = state.restoreState.plan?.status ?? null
  const canCancelRestore =
    isBackupsTab && planStatus === "planned" && !state.cancelRestoreBlocked

  return {
    DatabaseTabNav: {
      activeTab: state.tab,
    },
    ScopeSelectorControl: {
      visible: isDataTab,
      value: state.database,
      disabled: dirty,
    },
    TableComboboxControl: {
      visible: isDataTab,
      activeTable: state.activeTable,
      disabled: state.tableNames.length === 0 || dirty,
    },
    InsertRecordButton: {
      visible: isDataTab,
      disabled: !hasTableDetail || insertHint !== null || !state.online,
      hint: insertHint,
    },
    PageNoticeBanner: {
      visible: isDataTab && state.dataPageNotice !== null,
      message: state.dataPageNotice,
    },
    ActionFailureBanner: {
      visible: isDataTab && !isDataDialogOpen && effectiveDataFailure !== null,
      message: !isDataDialogOpen ? effectiveDataFailure : null,
    },
    DataUnknownResultBanner: {
      visible: isDataTab && !isDataDialogOpen && state.dataUnknownResult,
    },
    TableStructureCollapsible: {
      visible: isDataTab && hasTableDetail,
      open: state.structureOpen,
    },
    RecordListCard: {
      visible: isDataTab && hasTableDetail,
      page: state.page,
      pageSize: state.pageSize,
      checkedCount: state.checkedRecordFingerprints.length,
      canDeleteChecked:
        state.online &&
        deleteHint === null &&
        state.checkedRecordFingerprints.length > 0 &&
        !deleteRecordsSubmitting,
    },
    RecordDetailsPanel: {
      visible: isDataTab && hasTableDetail && state.isDesktop,
      hasSelection: state.selectedRecordFingerprint !== null,
      canEdit: state.online && updateHint === null,
      canDelete: state.online && deleteHint === null,
    },
    RecordDetailsSheet: {
      open:
        isDataTab &&
        hasTableDetail &&
        !state.isDesktop &&
        state.selectedRecordFingerprint !== null,
      recordFingerprint: state.selectedRecordFingerprint,
    },
    RecordFormDialog: {
      open: isRecordFormOpen,
      mode:
        state.overlay.kind === "insertRecord"
          ? "insert"
          : state.overlay.kind === "editRecord"
            ? "edit"
            : null,
      dirty,
      submitting: recordFormSubmitting,
      canDismiss: !recordFormSubmitting,
      preventOutsideDismiss: dirty,
      schemaStale: recordFormSchemaStale,
      unknownVisible: isRecordFormOpen && state.dataUnknownResult,
      errorMessage: isRecordFormOpen ? effectiveDataFailure : null,
    },
    DeleteRecordsDialog: {
      open: isDeleteRecordsOpen,
      targetCount:
        state.overlay.kind === "deleteRecords"
          ? state.overlay.targets.length
          : 0,
      submitting: deleteRecordsSubmitting,
      canDismiss: !deleteRecordsSubmitting,
      schemaStale: deleteRecordsSchemaStale,
      unknownVisible: isDeleteRecordsOpen && state.dataUnknownResult,
      errorMessage: isDeleteRecordsOpen ? effectiveDataFailure : null,
    },
    BackupsPanelRegion: {
      visible: isBackupsTab,
    },
    RestoreStatusCard: {
      visible: isBackupsTab,
      status: planStatus,
      verified: state.restoreState.verified,
    },
    CancelRestoreButton: {
      visible: canCancelRestore,
      disabled: state.backupBusyAction !== null,
      loading: state.backupBusyAction === "cancel",
    },
    BackupCancelUnknownBanner: {
      visible: isBackupsTab && state.backupUnknownAction === "cancel",
    },
    BackupDeleteResultAlert: {
      visible: isBackupsTab && state.backupDeleteOutcome !== null,
      outcome: state.backupDeleteOutcome,
    },
    CreateBackupButton: {
      visible: isBackupsTab,
      disabled: state.createBackupBusy,
    },
    ImportBackupButton: {
      visible: isBackupsTab,
      disabled: isImportOpen && state.overlay.importing,
    },
    BackupSourceFilterControl: {
      visible: isBackupsTab,
      value: state.backupSourceFilter,
    },
    DeleteSelectedBackupsButton: {
      visible: isBackupsTab && state.selectedBackupIds.length > 0,
      count: state.selectedBackupIds.length,
      disabled: state.backupBusyAction !== null,
    },
    BackupImportDialog: {
      open: isImportOpen,
      importing: isImportOpen && state.overlay.importing,
      canDismiss: !(isImportOpen && state.overlay.importing),
    },
    DeleteBackupsDialog: {
      open: isDeleteBackupsOpen,
      targetCount:
        state.overlay.kind === "deleteBackups"
          ? state.overlay.targetIds.length
          : 0,
      submitting: isDeleteBackupsOpen && state.overlay.submitting,
      canDismiss: !(isDeleteBackupsOpen && state.overlay.submitting),
      unknownVisible:
        isDeleteBackupsOpen && state.backupUnknownAction === "delete",
      errorMessage:
        isDeleteBackupsOpen && state.backupFailureAction === "delete"
          ? state.backupFailureMessage
          : null,
    },
    RestorePlanDialog: {
      open: isRestorePlanOpen,
      backupId:
        state.overlay.kind === "restorePlan" ? state.overlay.backupId : null,
      backupFileName:
        state.overlay.kind === "restorePlan"
          ? state.overlay.backupFileName
          : null,
      backupCurrent:
        state.overlay.kind === "restorePlan"
          ? state.overlay.backupCurrent
          : true,
      submitting: isRestorePlanOpen && state.overlay.submitting,
      canDismiss: !(isRestorePlanOpen && state.overlay.submitting),
      unknownVisible:
        isRestorePlanOpen && state.backupUnknownAction === "restore",
      errorMessage:
        isRestorePlanOpen && state.backupFailureAction === "restore"
          ? state.backupFailureMessage
          : null,
    },
  }
}
