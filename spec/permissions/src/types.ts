/**
 * Permissions 模块纯函数状态机类型（SSOT）。
 */

import type {
  OutdatedResetTarget,
  PermissionMatrixResponse,
  TccAccessStatus,
} from "./protocol"
import type { AuthState, PermId, PermissionAppRow } from "./storage"

export type PermissionsOverlayState =
  | { readonly kind: "none" }
  | { readonly kind: "app_detail"; readonly rowId: string }
  | {
      readonly kind: "confirm_reset_single"
      readonly rowId: string
      readonly appName: string
      readonly bundleId: string
      readonly perm: PermId
      readonly submitting: boolean
    }
  | {
      readonly kind: "confirm_reset_all"
      readonly rowId: string
      readonly appName: string
      readonly bundleId: string
      readonly warningMessage: string
      readonly submitting: boolean
    }
  | {
      readonly kind: "confirm_batch_outdated"
      readonly targets: readonly OutdatedResetTarget[]
      readonly submitting: boolean
    }

export type PermissionsPhase = "loading" | "ready" | "error"

export type PermissionsState = {
  readonly phase: PermissionsPhase
  readonly loadError: string | null
  readonly scanning: boolean
  readonly tccAccess: TccAccessStatus | null
  readonly tccRecordCount: number
  readonly outdatedCount: number
  readonly helperAvailable: boolean
  readonly rows: readonly PermissionAppRow[]
  readonly query: string
  readonly showPath: boolean
  readonly pendingOverrides: Readonly<Record<string, AuthState>>
  readonly statusNote: string | null
  readonly overlay: PermissionsOverlayState
}

export type PermissionsEvent =
  | { readonly type: "LOAD_START" }
  | { readonly type: "LOAD_OK"; readonly response: PermissionMatrixResponse }
  | { readonly type: "LOAD_ERR"; readonly message: string }
  | { readonly type: "SET_QUERY"; readonly query: string }
  | { readonly type: "TOGGLE_SHOW_PATH" }
  | { readonly type: "OPEN_APP_DETAIL"; readonly rowId: string }
  | {
      readonly type: "OPEN_RESET_SINGLE"
      readonly rowId: string
      readonly perm: PermId
    }
  | { readonly type: "OPEN_RESET_ALL"; readonly rowId: string }
  | { readonly type: "OPEN_BATCH_OUTDATED" }
  | { readonly type: "CONFIRM_ACTION" }
  | {
      readonly type: "RESET_SINGLE_OK"
      readonly rowId: string
      readonly perm: PermId
      readonly message: string
    }
  | {
      readonly type: "RESET_ALL_OK"
      readonly rowId: string
      readonly clearedPerms: readonly PermId[]
      readonly message: string
    }
  | {
      readonly type: "BATCH_OUTDATED_OK"
      readonly cleared: readonly OutdatedResetTarget[]
      readonly message: string
    }
  | { readonly type: "ACTION_ERR"; readonly message: string }
  | { readonly type: "PANEL_OPENED"; readonly message: string }
  | { readonly type: "CLOSE_OVERLAY" }
