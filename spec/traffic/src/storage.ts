/**
 * 流量监控（Traffic）SQLite 持久化、DDL 与旧库迁移契约（SSOT）。
 *
 * 事实依据：
 * - `src/server/env.ts`（`CACHE_DATABASE_FILE`）
 * - `src/server/traffic/store.ts`（`TrafficStore`）
 * - `src/server/traffic/migrate.ts`（`migrateTrafficDatabase`）
 * - `src/server/traffic/service.ts`（`initializeTraffic`、`deleteSnapshots`、`mergeSnapshots`）
 */

export const TRAFFIC_STORAGE_PATHS = {
  /** 统一缓存库环境变量（优先）与兼容旧环境变量。 */
  cacheDbEnv: "COMPUTER_MANAGER_CACHE_DB_FILE",
  legacyCacheDbEnv: "MAC_MANAGER_CACHE_DB_FILE",
  defaultCacheDbRelative: "data/cache.sqlite3",
  /** 旧版独立库路径（迁移完成后幂等跳过）。 */
  legacyTrafficDbRelative: "data/traffic.sqlite3",
  migrationTableName: "mac_manager_migrations",
  migrationName: "traffic.sqlite3-to-main",
} as const

export const TRAFFIC_SQLITE_PRAGMAS = {
  busyTimeoutMs: 5_000,
  pragmas: ["PRAGMA journal_mode = WAL", "PRAGMA synchronous = NORMAL"],
} as const

export const TRAFFIC_STORAGE_LIMITS = {
  /** 单个明细子项最多记录的 PID 数量（契约上限）。 */
  maxPidsPerChild: 64,
  /** 合法 PID 上限（契约上限）。 */
  maxPid: 999_999,
  /** 写操作完成后返回的最大剩余快照 ID 数。 */
  maxSnapshotIdsResult: 200,
  /** 删除/合并至少需选中的快照数。 */
  minDeleteIds: 1,
  minMergeIds: 2,
} as const

/**
 * 真实建表与索引 DDL（与 `src/server/traffic/store.ts` 逐字等价）。
 * 表均建于 `CACHE_DATABASE_FILE`；`ts`/`saved_at`/`from_at`/`to_at` 为 Unix 秒。
 */
export const TRAFFIC_SQLITE_DDL = [
  `CREATE TABLE IF NOT EXISTS traffic_samples (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts INTEGER NOT NULL,
    name TEXT NOT NULL,
    label TEXT NOT NULL,
    parent TEXT NOT NULL,
    command TEXT NOT NULL,
    pid INTEGER NOT NULL,
    bytes_in INTEGER NOT NULL,
    bytes_out INTEGER NOT NULL
  );`,
  "CREATE INDEX IF NOT EXISTS idx_traffic_samples_ts ON traffic_samples (ts);",
  `CREATE TABLE IF NOT EXISTS traffic_snapshots (
    id TEXT PRIMARY KEY,
    saved_at INTEGER NOT NULL,
    from_at INTEGER NOT NULL,
    to_at INTEGER NOT NULL,
    saved_by TEXT NOT NULL,
    bytes_in INTEGER NOT NULL,
    bytes_out INTEGER NOT NULL
  );`,
  "CREATE INDEX IF NOT EXISTS idx_traffic_snapshots_saved_at ON traffic_snapshots (saved_at);",
  `CREATE TABLE IF NOT EXISTS traffic_snapshot_entries (
    snapshot_id TEXT NOT NULL,
    name TEXT NOT NULL,
    label TEXT NOT NULL,
    parent TEXT NOT NULL,
    command TEXT NOT NULL,
    ports TEXT NOT NULL,
    pids TEXT NOT NULL,
    bytes_in INTEGER NOT NULL,
    bytes_out INTEGER NOT NULL
  );`,
  "CREATE INDEX IF NOT EXISTS idx_traffic_entries_snapshot ON traffic_snapshot_entries (snapshot_id);",
] as const

export const TRAFFIC_MIGRATION_TABLE_DDL = `CREATE TABLE IF NOT EXISTS mac_manager_migrations (
  name TEXT PRIMARY KEY,
  applied_at INTEGER NOT NULL
);`

export type TrafficSavedBy = "scheduled" | "manual"

/** `traffic_samples` 持久化行（ts 为 Unix 秒）。 */
export type TrafficSampleRow = {
  readonly ts: number
  readonly name: string
  readonly label: string
  readonly parent: string
  readonly command: string
  readonly pid: number
  readonly bytesIn: number
  readonly bytesOut: number
}

/** `traffic_snapshots` 持久化行（savedAt/fromAt/toAt 为 Unix 秒）。 */
export type TrafficSnapshotRow = {
  readonly id: string
  readonly savedAt: number
  readonly fromAt: number
  readonly toAt: number
  readonly savedBy: TrafficSavedBy
  readonly bytesIn: number
  readonly bytesOut: number
}

/** `traffic_snapshot_entries` 持久化行（ports/pids 在库内以 JSON 数组字符串存储）。 */
export type TrafficSnapshotEntryRow = {
  readonly snapshotId: string
  readonly name: string
  readonly label: string
  readonly parent: string
  readonly command: string
  readonly ports: readonly number[]
  readonly pids: readonly number[]
  readonly bytesIn: number
  readonly bytesOut: number
}

/**
 * 增量快照起始时间计算规则（`snapshotStartTime`）：
 * 若已有快照，取最新快照（按 `saved_at DESC`）的 `toAt`；
 * 否则取最新采样时间戳 `latestSampleTimestamp()`，仍为空时回退当前 Unix 秒。
 */
export const resolveNextSnapshotFromAt = (
  latestSnapshotToAt: number | null,
  latestSampleTs: number | null,
  nowSeconds: number
): number => latestSnapshotToAt ?? latestSampleTs ?? nowSeconds

/**
 * 判断旧库迁移前置条件：
 * 只有旧文件存在、且解析后路径与主库不同时才可能执行迁移。
 */
export const shouldAttemptLegacyMigration = (
  databaseFileResolved: string,
  legacyFileResolved: string,
  legacyExists: boolean
): boolean => legacyExists && databaseFileResolved !== legacyFileResolved
