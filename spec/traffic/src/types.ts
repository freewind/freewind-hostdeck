/**
 * 流量监控页（Traffic）纯状态机类型定义（SSOT）。
 *
 * 仅使用 `type`，严禁 `interface`。
 */

import type {
  KillProcessResult,
  SnapshotMutationResult,
  SnapshotSaveResult,
  TrafficGroup,
  TrafficKillOutcome,
  TrafficSnapshot,
  TrafficSortKey,
  TrafficStatus,
} from "./protocol"

export type TrafficConfirmAction =
  | {
      readonly kind: "delete_snapshot"
      readonly snapshotId: string
      readonly rangeText: string
    }
  | {
      readonly kind: "delete_selected"
      readonly snapshotIds: readonly string[]
    }
  | {
      readonly kind: "merge_selected"
      readonly snapshotIds: readonly string[]
    }
  | {
      readonly kind: "kill_processes"
      readonly label: string
      readonly pids: readonly number[]
    }

export type TrafficConfirmMode = "idle" | "confirming" | "submitting"

export type TrafficConfirmFlow =
  | { readonly kind: "idle" }
  | { readonly kind: "confirming"; readonly action: TrafficConfirmAction }
  | { readonly kind: "submitting"; readonly action: TrafficConfirmAction }

export type TrafficSnapshotWriteAction = "save" | "merge" | "delete"

export type TrafficSnapshotWriteFlow =
  | { readonly kind: "idle" }
  | {
      readonly kind: "submitting"
      readonly action: TrafficSnapshotWriteAction
    }
  | {
      readonly kind: "accepted"
      readonly action: TrafficSnapshotWriteAction
      readonly taskId: string
    }
  | {
      readonly kind: "unknown"
      readonly action: TrafficSnapshotWriteAction
      readonly taskId: string
      readonly message: string
    }

export type TrafficState = {
  readonly isDesktop: boolean
  readonly snapshotDrawerOpen: boolean

  readonly status: TrafficStatus | null
  readonly statusLoading: boolean
  readonly statusError: string | null

  readonly snapshots: readonly TrafficSnapshot[]
  readonly snapshotsLoading: boolean
  readonly snapshotsError: string | null

  readonly allGroups: readonly TrafficGroup[]
  readonly groupsPending: boolean
  readonly groupsError: string | null

  readonly selectedIds: readonly string[]
  readonly selectionMode: boolean
  readonly ignoreProxy: boolean
  readonly expandedNames: readonly string[]
  readonly selectedRowKey: string | null

  readonly sortKey: TrafficSortKey
  readonly sortDescending: boolean

  readonly confirmFlow: TrafficConfirmFlow
  readonly snapshotWrite: TrafficSnapshotWriteFlow
  readonly refreshRequestSeq: number

  readonly lastNotice: string | null
  readonly lastWriteError: string | null
  readonly lastKillOutcome: TrafficKillOutcome | null
  readonly lastKillError: string | null
}

export type TrafficEvent =
  | { readonly type: "SET_DESKTOP"; readonly isDesktop: boolean }
  | { readonly type: "SET_SNAPSHOT_DRAWER_OPEN"; readonly open: boolean }
  | { readonly type: "CLOSE_TOP_OVERLAY" }
  | { readonly type: "STATUS_OK"; readonly status: TrafficStatus }
  | { readonly type: "STATUS_ERR"; readonly message: string }
  | {
      readonly type: "SNAPSHOTS_OK"
      readonly snapshots: readonly TrafficSnapshot[]
    }
  | { readonly type: "SNAPSHOTS_ERR"; readonly message: string }
  | { readonly type: "GROUPS_LOADING" }
  | { readonly type: "GROUPS_OK"; readonly groups: readonly TrafficGroup[] }
  | { readonly type: "GROUPS_ERR"; readonly message: string }
  | { readonly type: "REQUEST_REFRESH" }
  | {
      readonly type: "SELECT_SNAPSHOT"
      readonly id: string
      readonly additive?: boolean
    }
  | { readonly type: "START_SELECTION"; readonly id: string }
  | { readonly type: "EXIT_SELECTION" }
  | { readonly type: "TOGGLE_SELECTION"; readonly id: string }
  | { readonly type: "SET_IGNORE_PROXY"; readonly enabled: boolean }
  | { readonly type: "TOGGLE_EXPANDED"; readonly name: string }
  | { readonly type: "SELECT_ROW"; readonly rowKey: string | null }
  | { readonly type: "SET_SORT"; readonly key: TrafficSortKey }
  | { readonly type: "START_SAVE_SNAPSHOT" }
  | {
      readonly type: "REQUEST_DELETE_SNAPSHOT"
      readonly snapshotId: string
      readonly rangeText: string
    }
  | { readonly type: "REQUEST_DELETE_SELECTED" }
  | { readonly type: "REQUEST_MERGE_SELECTED" }
  | {
      readonly type: "REQUEST_KILL_PROCESSES"
      readonly label: string
      readonly pids: readonly number[]
    }
  | { readonly type: "CANCEL_CONFIRM" }
  | { readonly type: "CONFIRM_ACTION" }
  | {
      readonly type: "SNAPSHOT_SAVE_COMPLETED"
      readonly result: SnapshotSaveResult
    }
  | {
      readonly type: "SNAPSHOT_MERGE_COMPLETED"
      readonly result: SnapshotMutationResult
    }
  | {
      readonly type: "SNAPSHOT_DELETE_COMPLETED"
      readonly result: SnapshotMutationResult
    }
  | { readonly type: "SNAPSHOT_WRITE_ACCEPTED"; readonly taskId: string }
  | { readonly type: "SNAPSHOT_WRITE_ERR"; readonly message: string }
  | {
      readonly type: "SNAPSHOT_TASK_UNKNOWN"
      readonly taskId: string
      readonly message: string
    }
  | {
      readonly type: "SNAPSHOT_TASK_FAILED"
      readonly taskId: string
      readonly message: string
    }
  | {
      readonly type: "KILL_OK"
      readonly results: readonly KillProcessResult[]
    }
  | { readonly type: "KILL_ERR"; readonly message: string }
