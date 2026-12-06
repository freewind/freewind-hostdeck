/**
 * Database 模块持久化、双库划界、备份目录与旁置状态契约（SSOT）。
 *
 * 事实依据：
 * - `src/server/database/connection.ts`
 * - `src/server/database/backups/files.ts`
 * - `src/server/database/backups/catalog.ts`
 * - `src/server/database/backups/restore-plan.ts`
 * - `src/server/database/backups/restore.ts`
 * - `src/server/database/backups/validation.ts`
 * - `src/server/database/backups/transfer.ts`
 * - `docs/database.md`
 */

export type DatabaseScope = "settings" | "cache"
export type DatabaseBackupSource = "manual" | "import" | "pre_restore"

export const DATABASE_STORAGE_PATHS = {
  /** 设置库环境变量（不可删；备份仅覆盖此库） */
  settingsDbEnv: "COMPUTER_MANAGER_SETTINGS_DB_FILE",
  defaultSettingsDbRelative: "data/settings.sqlite3",
  /** 缓存库环境变量（可删除重建；不进备份也不恢复） */
  cacheDbEnv: "COMPUTER_MANAGER_CACHE_DB_FILE",
  defaultCacheDbRelative: "data/cache.sqlite3",
  /** 备份文件目录（0700） */
  backupDirEnv: "COMPUTER_MANAGER_BACKUP_DIR",
  defaultBackupDirRelative: "data/database-backups",
  /** 恢复计划与维护状态目录（与备份文件分离，防止整库切换丢失状态） */
  backupStateDirEnv: "COMPUTER_MANAGER_BACKUP_STATE_DIR",
  defaultBackupStateDirRelative: "data/database-backup-state",
  manifestFileName: "manifest.json",
  restorePlanFileName: "restore-plan.json",
  tempFileSuffix: ".tmp",
} as const

export const DATABASE_SQLITE_PRAGMAS = {
  busyTimeoutMs: 5_000,
  readonly: {
    readOnly: true,
    readBigInts: true,
    enableForeignKeyConstraints: true,
    pragmas: ["PRAGMA query_only = ON"],
  },
  readwrite: {
    readOnly: false,
    readBigInts: true,
    enableForeignKeyConstraints: true,
    pragmas: ["PRAGMA journal_mode = WAL", "PRAGMA synchronous = NORMAL"],
  },
} as const

export const DATABASE_LIMITS = {
  /** 通用数据管理 */
  textMaxBytes: 64 * 1024,
  blobMaxBytes: 64 * 1024,
  pageSizeDefault: 50,
  pageSizeMax: 100,
  pageMax: 100_000,
  filterMax: 8,
  sortMax: 4,
  deleteMax: 100,
  columnMax: 512,
  identifierMaxLength: 128,
  boundedCountRowLimit: 10_000,
  boundedCountTimeoutMs: 1_000,
  responseMaxBytes: 2 * 1024 * 1024,
  /** 子进程运行器 */
  queryTimeoutMs: 5_000,
  queryMaxConcurrency: 2,
  queryQueueLimit: 8,
  mutationTimeoutMs: 5_000,
  mutationMaxConcurrency: 1,
  mutationQueueLimit: 8,
  killGraceMs: 2_000,
  /** 备份与恢复 */
  backupDirMode: 0o700,
  backupFileMode: 0o600,
  backupPageSizeDefault: 50,
  backupPageSizeMax: 100,
  backupDeleteMax: 100,
  backupUploadMaxBytes: 8 * 1024 * 1024 * 1024,
  backupUploadTimeoutMs: 60 * 60 * 1000,
  backupUploadCheckpointBytes: 64 * 1024 * 1024,
  backupSignatureMaxLength: 128,
  backupValidationTimeoutMs: 15 * 60 * 1000,
  backupValidationMaxConcurrency: 1,
  backupValidationQueueLimit: 8,
  restoreTotalTimeoutMs: 30 * 60 * 1000,
  restoreWaitUsersTimeoutMs: 30_000,
  restoreReceiptLimit: 20,
} as const

export const BACKUP_MANIFEST_VERSION = 1 as const

export type BackupEntryStatus = "pending" | "published"

export type BackupFileIdentity = {
  readonly ino: number
  readonly size: number
  readonly mtimeMs: number
}

export type BackupManifestEntry = {
  readonly id: string
  readonly fileName: string
  readonly createdAt: number
  readonly sizeBytes: number
  readonly source: DatabaseBackupSource
  readonly contentSignature: string
  readonly structureSignature: string
  readonly tableCount: number | null
  readonly rowCount: number | null
  readonly originalFileName: string | null
  readonly restoreBlockedReason: string | null
  readonly status: BackupEntryStatus
  readonly identity: BackupFileIdentity | null
}

export type BackupManifestFile = {
  readonly version: typeof BACKUP_MANIFEST_VERSION
  readonly entries: readonly BackupManifestEntry[]
}

export type RestorePlanInternalStatus =
  | "pending"
  | "planning"
  | "applying"
  | "applied"
  | "failed"
  | "cancelled"
  | "unknown"

export type RestorePlanPhase =
  | "accepted"
  | "safety_backup"
  | "prepare"
  | "acquire_lock"
  | "verify_users"
  | "switching"
  | "verify"
  | "completed"

export type RestorePlanReceipt = {
  readonly phase: RestorePlanPhase
  readonly at: number
  readonly detail: string
}

export type RestorePlanRecord = {
  readonly id: string
  readonly requestId: string | null
  readonly backupId: string
  readonly backupFileName: string
  readonly expectedSignature: string
  readonly backupIdentity: BackupFileIdentity | null
  readonly backupCurrent: boolean
  readonly status: RestorePlanInternalStatus
  readonly phase: RestorePlanPhase
  readonly message: string
  readonly unknownReason: string | null
  readonly createdAt: number
  readonly updatedAt: number
  readonly receipts: readonly RestorePlanReceipt[]
}

export type RestorePlanFile = {
  readonly version: 1
  readonly plan: RestorePlanRecord | null
}

/**
 * 磁盘空间预估公式（与 `src/server/database/backups/files.ts#requiredBytesFor` 一致）：
 * 与源库同量级，另留 5% 与 16 MiB 余量覆盖页对齐、清单写入与同目录临时文件。
 */
export const requiredBytesForBackup = (sourceBytes: number): number =>
  Math.ceil(sourceBytes * 1.05) + 16 * 1024 * 1024

/**
 * 文件身份一致判定：lstat 与 fstat 或发布时登记记录必须三元组完全一致。
 */
export const sameBackupFileIdentity = (
  left: BackupFileIdentity,
  right: BackupFileIdentity
): boolean =>
  left.ino === right.ino &&
  left.size === right.size &&
  left.mtimeMs === right.mtimeMs
