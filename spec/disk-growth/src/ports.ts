/**
 * 磁盘增长模块外部能力与 OS Ports 契约（SSOT）。
 */

import type {
  ActionResponse,
  DiskGrowthExecutionResult,
  DiskSnapshotDeleteResult,
  GrowthEntry,
  ScanSnapshot,
  ScanTaskResult,
  TreeNode,
} from "./protocol"

export type DiskScanProgress = {
  readonly files: number
  readonly dirs: number
  readonly bytes: number
  readonly stage: string
  readonly currentTarget: string | null
}

export type DiskScanEntryRow = {
  readonly path: string
  readonly parent: string
  readonly kind: "dir" | "file"
  readonly size: number
  readonly folded: boolean
}

export type DiskScanRawResult = {
  readonly entries: readonly DiskScanEntryRow[]
  readonly dirCount: number
  readonly fileCount: number
  readonly foldedCount: number
  readonly totalSize: number
  /** `xargs /usr/bin/stat` 存在不可读项返回非零时为 true，结果不可假装完整。 */
  readonly incomplete: boolean
}

export type DiskScannerPort = {
  /** 解析本机 `fd` 二进制路径（`/usr/local/bin/fd`、`/opt/homebrew/bin/fd`、`/usr/bin/fd`、PATH）。 */
  readonly resolveFdBinary: () => string | null
  /** 通过 `fd -u -0` 管道给 `xargs -0 -P <workers> -n 2000 /usr/bin/stat -f "%z\t%HT\t%N"` 扫描。 */
  readonly scanFileSystem: (
    onProgress: (progress: DiskScanProgress) => void
  ) => Promise<DiskScanRawResult>
}

export type DiskGrowthStorePort = {
  readonly listSnapshots: () => readonly ScanSnapshot[]
  readonly previousScanId: (beforeId: number) => number | null
  readonly listEntries: (options: {
    readonly scanId: number
    readonly baselineScanId?: number | null
    readonly parent: string
    readonly keyword?: string
    readonly limit?: number
  }) => readonly GrowthEntry[]
  readonly getEntry: (options: {
    readonly scanId: number
    readonly previousScanId: number | null
    readonly path: string
  }) => GrowthEntry | null
  readonly subtree: (options: {
    readonly scanId: number
    readonly baselineScanId: number | null
    readonly path: string
    readonly depth: number
  }) => TreeNode | null
  readonly insertSnapshot: (
    result: DiskScanRawResult,
    meta: {
      readonly startedAt: number
      readonly finishedAt: number
      readonly root: string
    }
  ) => number
  readonly deleteSnapshots: (ids: readonly number[]) => number
  readonly pruneSnapshots: (keep: number) => void
}

export type DiskEntryOsPort = {
  /** `/usr/bin/open -R <target>` 在访达定位。 */
  readonly revealInFinder: (target: string) => Promise<string>
  /** 将目标移入 `~/.Trash`（同名加时间戳防覆盖）。 */
  readonly moveToTrash: (target: string) => Promise<string>
}

export type DiskGrowthTaskPort = {
  readonly submitScan: (options: {
    readonly savedBy: "scheduled" | "manual"
    readonly requestId: string | null
  }) => Promise<DiskGrowthExecutionResult<ScanTaskResult>>
  readonly submitDeleteScans: (options: {
    readonly scanIds: readonly number[]
    readonly requestId: string
  }) => Promise<DiskGrowthExecutionResult<DiskSnapshotDeleteResult>>
  readonly submitRevealEntry: (options: {
    readonly path: string
    readonly requestId: string
  }) => Promise<DiskGrowthExecutionResult<ActionResponse>>
  readonly submitTrashEntry: (options: {
    readonly path: string
    readonly requestId: string
  }) => Promise<DiskGrowthExecutionResult<ActionResponse>>
}

export type DiskGrowthAuditEvent =
  | {
      readonly type: "DISK_SCAN_STARTED"
      readonly savedBy: "scheduled" | "manual"
      readonly requestId: string | null
    }
  | {
      readonly type: "DISK_SCAN_COMPLETED"
      readonly saved: boolean
      readonly snapshotId: number | null
      readonly incomplete: boolean
    }
  | {
      readonly type: "DISK_SNAPSHOTS_DELETED"
      readonly requestedIds: readonly number[]
      readonly removed: number
    }
  | {
      readonly type: "DISK_ENTRY_TRASHED"
      readonly path: string
    }
