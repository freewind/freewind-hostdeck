/**
 * Database 模块外部能力抽象 Ports 与可观测审计事件（SSOT）。
 *
 * 事实依据：
 * - `src/server/database/query-runner.ts`
 * - `src/server/database/mutation-runner.ts`
 * - `src/server/database/backups/validation.ts`
 * - `src/server/database/backups/transfer.ts`
 * - `src/server/database/backups/restore.ts`
 */

import type {
  DatabaseBackupSummary,
  DatabaseDeleteTarget,
  DatabaseFilter,
  DatabaseRecordLocatorKey,
  DatabaseSort,
  SqliteWritableValue,
} from "./protocol"
import type {
  DatabaseScope,
  RestorePlanPhase,
  RestorePlanRecord,
} from "./storage"

export type RunnerStats = {
  readonly running: number
  readonly queued: number
}

/** 一次性只读查询子进程运行器（并发 2、队列 8、5s 硬超时，受恢复屏障拦截）。 */
export type DatabaseQueryWorkerPort = {
  readonly listTables: (database: DatabaseScope) => Promise<unknown>
  readonly getTable: (
    table: string,
    database: DatabaseScope
  ) => Promise<unknown>
  readonly listRecords: (input: {
    readonly database: DatabaseScope
    readonly table: string
    readonly page: number
    readonly pageSize: number
    readonly filters: readonly DatabaseFilter[]
    readonly sorts: readonly DatabaseSort[]
  }) => Promise<unknown>
  readonly getRecord: (input: {
    readonly database: DatabaseScope
    readonly table: string
    readonly key: DatabaseRecordLocatorKey
  }) => Promise<unknown>
  readonly stats: () => RunnerStats
  readonly shutdown: () => void
}

/** 一次性写入子进程运行器（并发 1、队列 8、5s 硬超时，超时/异常退出报 unknown）。 */
export type DatabaseMutationWorkerPort = {
  readonly insert: (input: {
    readonly database: DatabaseScope
    readonly table: string
    readonly values: Readonly<Record<string, SqliteWritableValue>>
  }) => Promise<unknown>
  readonly update: (input: {
    readonly database: DatabaseScope
    readonly table: string
    readonly key: DatabaseRecordLocatorKey
    readonly expectedSignature: string
    readonly values: Readonly<Record<string, SqliteWritableValue>>
  }) => Promise<unknown>
  readonly delete: (input: {
    readonly database: DatabaseScope
    readonly table: string
    readonly items: readonly DatabaseDeleteTarget[]
  }) => Promise<unknown>
  readonly stats: () => RunnerStats
  readonly shutdown: () => void
}

export type BackupValidationResult = {
  readonly ok: boolean
  readonly reason: string | null
  readonly sizeBytes: number
  readonly tableCount: number | null
  readonly structureSignature: string | null
  readonly restoreBlockedReason: string | null
}

/** 一次性上传备份校验子进程运行器（并发 1、队列 8、15 分钟硬超时）。 */
export type BackupValidationWorkerPort = {
  readonly validate: (tempFile: string) => Promise<BackupValidationResult>
  readonly stats: () => RunnerStats
  readonly shutdown: () => void
}

/** 备份流式传输与磁盘空间预检 Port（上传 8GiB / 60min，下载 O_NOFOLLOW 句柄）。 */
export type BackupTransferPort = {
  readonly freeBytesAt: (dir: string) => number
  readonly receiveUpload: (input: {
    readonly declaredLength: number | null
    readonly originalFileName: string | null
    readonly fileCount: number
  }) => Promise<{
    readonly tempFile: string
    readonly sizeBytes: number
    readonly originalFileName: string | null
  }>
  readonly openDownload: (backupId: string) => Promise<{
    readonly fileName: string
    readonly sizeBytes: number
  }>
}

/** 启动前维护屏障与排他恢复 Port（等待使用者 30s，不杀进程，全程 30min）。 */
export type RestoreBarrierPort = {
  readonly assertOpen: () => void
  readonly readPlan: () => {
    readonly plan: RestorePlanRecord | null
    readonly corrupt: boolean
  }
  readonly runStartupRestore: () => Promise<
    | { readonly status: "skipped"; readonly reason: string }
    | {
        readonly status: "applied"
        readonly planId: string
        readonly backupId: string
        readonly safetyBackupId: string | null
      }
    | { readonly status: "failed"; readonly reason: string }
    | { readonly status: "unknown"; readonly reason: string }
  >
}

/** 可观测审计事件。 */
export type DatabaseAuditEvent =
  | {
      readonly kind: "mutation_result_unknown"
      readonly database: DatabaseScope
      readonly table: string
      readonly operation: "insert" | "update" | "delete"
      readonly reason: string
    }
  | {
      readonly kind: "backup_published"
      readonly backup: Pick<
        DatabaseBackupSummary,
        "id" | "fileName" | "source" | "sizeBytes"
      >
    }
  | {
      readonly kind: "restore_phase_receipt"
      readonly planId: string
      readonly phase: RestorePlanPhase
      readonly detail: string
    }
  | {
      readonly kind: "restore_barrier_blocked"
      readonly target: "query" | "mutation" | "validation"
      readonly reason: string
    }
