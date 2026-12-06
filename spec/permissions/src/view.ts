/**
 * Permissions 模块无副作用视图派生函数（SSOT）。
 */

import { overrideKey } from "./permissionsMachine"
import { collectBatchOutdatedTargets, filterPermissionRows } from "./protocol"
import type { PermId, PermissionAppRow } from "./storage"
import type { PermissionsState } from "./types"

export type PermissionsView = {
  readonly PermissionsToolbar: {
    readonly scanning: boolean
    readonly showPath: boolean
    readonly totalApps: number
    readonly visibleApps: number
  }
  readonly TccDeniedAlert: {
    readonly visible: boolean
  }
  readonly PermissionsMatrixTable: {
    readonly visible: boolean
    readonly visibleRowIds: readonly string[]
  }
  readonly AppDetailDialog: {
    readonly open: boolean
    readonly row: PermissionAppRow | null
  }
  readonly ResetSingleConfirmDialog: {
    readonly open: boolean
    readonly appName: string | null
    readonly perm: PermId | null
    readonly submitting: boolean
  }
  readonly ResetAllConfirmDialog: {
    readonly open: boolean
    readonly appName: string | null
    readonly warningMessage: string | null
    readonly submitting: boolean
  }
  readonly BatchClearOutdatedConfirmDialog: {
    readonly open: boolean
    readonly targetCount: number
    readonly submitting: boolean
  }
  readonly PermissionsStatusBar: {
    readonly visible: boolean
    readonly tccRecordCount: number
    readonly outdatedCount: number
    readonly canBatchClearOutdated: boolean
    readonly statusNote: string | null
  }
  readonly meta: {
    readonly pendingCellKeys: readonly string[]
  }
}

export const derivePermissionsView = (
  state: PermissionsState
): PermissionsView => {
  const visibleRows = filterPermissionRows(state.rows, state.query)
  const batchTargets = collectBatchOutdatedTargets(state.rows)
  const detailRowId =
    state.overlay.kind === "app_detail" ? state.overlay.rowId : null
  const detailRow =
    detailRowId !== null
      ? (state.rows.find((item) => item.id === detailRowId) ?? null)
      : null

  return {
    PermissionsToolbar: {
      scanning: state.scanning,
      showPath: state.showPath,
      totalApps: state.rows.length,
      visibleApps: visibleRows.length,
    },
    TccDeniedAlert: {
      visible: state.phase === "ready" && state.tccAccess === "denied",
    },
    PermissionsMatrixTable: {
      visible: state.phase === "ready",
      visibleRowIds: visibleRows.map((item) => item.id),
    },
    AppDetailDialog: {
      open: state.overlay.kind === "app_detail" && detailRow !== null,
      row: detailRow,
    },
    ResetSingleConfirmDialog: {
      open: state.overlay.kind === "confirm_reset_single",
      appName:
        state.overlay.kind === "confirm_reset_single"
          ? state.overlay.appName
          : null,
      perm:
        state.overlay.kind === "confirm_reset_single"
          ? state.overlay.perm
          : null,
      submitting:
        state.overlay.kind === "confirm_reset_single"
          ? state.overlay.submitting
          : false,
    },
    ResetAllConfirmDialog: {
      open: state.overlay.kind === "confirm_reset_all",
      appName:
        state.overlay.kind === "confirm_reset_all"
          ? state.overlay.appName
          : null,
      warningMessage:
        state.overlay.kind === "confirm_reset_all"
          ? state.overlay.warningMessage
          : null,
      submitting:
        state.overlay.kind === "confirm_reset_all"
          ? state.overlay.submitting
          : false,
    },
    BatchClearOutdatedConfirmDialog: {
      open: state.overlay.kind === "confirm_batch_outdated",
      targetCount:
        state.overlay.kind === "confirm_batch_outdated"
          ? state.overlay.targets.length
          : 0,
      submitting:
        state.overlay.kind === "confirm_batch_outdated"
          ? state.overlay.submitting
          : false,
    },
    PermissionsStatusBar: {
      visible: state.phase === "ready",
      tccRecordCount: state.tccRecordCount,
      outdatedCount: state.outdatedCount,
      canBatchClearOutdated: batchTargets.length > 0 && !state.scanning,
      statusNote: state.statusNote,
    },
    meta: {
      pendingCellKeys: Object.keys(state.pendingOverrides).sort(),
    },
  }
}

export { overrideKey }
