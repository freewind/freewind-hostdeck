/**
 * 磁盘增长页面纯函数状态机 State / Overlay / Event 类型定义（SSOT）。
 */

import type {
  DiskGrowthSortKey,
  DiskGrowthViewMode,
  ScanSnapshot,
  ScanTaskResult,
} from "./protocol"

export type DiskGrowthOverlay =
  | { readonly kind: "none" }
  | {
      readonly kind: "confirmDeleteSnapshot"
      readonly id: number
      readonly label: string
      readonly submitting: boolean
    }
  | {
      readonly kind: "confirmMergeSnapshots"
      readonly keepId: number
      readonly deleteIds: readonly number[]
      readonly submitting: boolean
    }
  | {
      readonly kind: "confirmTrashEntry"
      readonly path: string
      readonly submitting: boolean
    }

export type ActiveScanTask = {
  readonly taskId: string
  readonly status: "running" | "completed" | "failed"
  readonly stage: string
  readonly bytesDone: number | null
}

export type DiskGrowthState = {
  readonly isDesktop: boolean
  readonly snapshots: readonly ScanSnapshot[]
  readonly snapshotsLoading: boolean
  readonly view: DiskGrowthViewMode
  readonly sortKey: DiskGrowthSortKey
  readonly descending: boolean
  readonly expanded: readonly string[]
  readonly selection: readonly number[]
  readonly multiSelect: boolean
  readonly checked: readonly number[]
  readonly anchorIndex: number | null
  readonly focusPath: string
  readonly focusStack: readonly string[]
  readonly keyword: string
  readonly mobileSnapshotDrawerOpen: boolean
  readonly scanBusy: boolean
  readonly activeScanTask: ActiveScanTask | null
  readonly deleteScansBusy: boolean
  readonly revealBusy: boolean
  readonly trashBusy: boolean
  readonly overlay: DiskGrowthOverlay
  readonly lastNotice: string | null
}

export type DiskGrowthEvent =
  | { readonly type: "SET_VIEWPORT"; readonly isDesktop: boolean }
  | {
      readonly type: "SYNC_SNAPSHOTS"
      readonly snapshots: readonly ScanSnapshot[]
      readonly loading?: boolean
    }
  | { readonly type: "SET_VIEW"; readonly view: DiskGrowthViewMode }
  | { readonly type: "SET_SORT"; readonly key: DiskGrowthSortKey }
  | { readonly type: "TOGGLE_EXPANDED"; readonly path: string }
  | { readonly type: "COLLAPSE_ALL" }
  | { readonly type: "SET_KEYWORD"; readonly keyword: string }
  | { readonly type: "OPEN_MOBILE_DRAWER" }
  | { readonly type: "CLOSE_MOBILE_DRAWER" }
  | { readonly type: "SELECT_SNAPSHOT"; readonly id: number }
  | { readonly type: "ENTER_MULTI_SELECT"; readonly index: number }
  | { readonly type: "SELECT_MULTI_RANGE"; readonly index: number }
  | { readonly type: "EXIT_MULTI_SELECT" }
  | { readonly type: "ENTER_FOCUS"; readonly path: string }
  | { readonly type: "LEAVE_FOCUS" }
  | { readonly type: "START_MANUAL_SCAN" }
  | {
      readonly type: "SCAN_ACCEPTED"
      readonly taskId: string
      readonly stage: string
    }
  | {
      readonly type: "SCAN_PROGRESS"
      readonly stage: string
      readonly bytesDone: number | null
    }
  | { readonly type: "SCAN_COMPLETED"; readonly result: ScanTaskResult }
  | { readonly type: "SCAN_FAILED"; readonly message: string }
  | {
      readonly type: "OPEN_DELETE_SNAPSHOT"
      readonly id: number
      readonly label: string
    }
  | { readonly type: "OPEN_MERGE_SNAPSHOTS" }
  | { readonly type: "OPEN_TRASH_ENTRY"; readonly path: string }
  | { readonly type: "CONFIRM_OVERLAY" }
  | {
      readonly type: "DELETE_SCANS_OK"
      readonly removed: number
      readonly remainingSnapshots?: readonly ScanSnapshot[]
    }
  | { readonly type: "DELETE_SCANS_ERR"; readonly message: string }
  | { readonly type: "TRASH_ENTRY_OK"; readonly message: string }
  | { readonly type: "TRASH_ENTRY_ERR"; readonly message: string }
  | { readonly type: "REQUEST_REVEAL_ENTRY"; readonly path: string }
  | { readonly type: "REVEAL_ENTRY_DONE"; readonly message: string }
  | { readonly type: "CLOSE_OVERLAY" }
