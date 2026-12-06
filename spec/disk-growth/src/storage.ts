/**
 * 磁盘增长模块持久化、SQLite Schema、扫描规则与任务锁契约（SSOT）。
 *
 * 对应源码：
 * - `src/server/env.ts`（`CACHE_DATABASE_FILE`）
 * - `src/server/disk-growth/store.ts`
 * - `src/server/disk-growth/scanner.ts`
 * - `src/server/disk-growth/service.ts`
 * - `src/server/disk-growth/task.ts`
 * - `src/server/disk-growth/file-actions.ts`
 */

export const DISK_GROWTH_DB_CONFIG = {
  /** 存放于缓存库（删掉后自动重建），不写入设置库。 */
  envVar: "COMPUTER_MANAGER_CACHE_DB_FILE",
  fallbackEnvVar: "MAC_MANAGER_CACHE_DB_FILE",
  defaultRelativePath: "data/cache.sqlite3",
  busyTimeoutMs: 5000,
  pragmas: [
    "PRAGMA auto_vacuum = INCREMENTAL",
    "PRAGMA journal_mode = WAL",
    "PRAGMA synchronous = NORMAL",
  ] as readonly string[],
  /** 老库自动切 incremental vacuum 时允许一次性 VACUUM 的体积上限（256 MiB）。 */
  autoVacuumMaxBytes: 256 * 1024 * 1024,
  /** 定时扫描落库后保留的快照份数上限，删完立刻执行 `PRAGMA incremental_vacuum`。 */
  keepSnapshots: 2,
} as const

export const DISK_GROWTH_SCHEMA_DDL: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS scan (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at REAL NOT NULL,
    finished_at REAL,
    root TEXT NOT NULL,
    total_size INTEGER NOT NULL DEFAULT 0,
    dir_count INTEGER NOT NULL DEFAULT 0,
    file_count INTEGER NOT NULL DEFAULT 0,
    error_count INTEGER NOT NULL DEFAULT 0,
    folded_count INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS entry (
    scan_id INTEGER NOT NULL,
    path TEXT NOT NULL,
    parent TEXT NOT NULL,
    kind TEXT NOT NULL,
    size INTEGER NOT NULL,
    folded INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS idx_entry_scan_parent ON entry(scan_id, parent)`,
  `DROP INDEX IF EXISTS idx_entry_scan_path`,
] as const

export const DISK_GROWTH_SCAN_POLICY = {
  /** 扫描根固定整盘，保证与历史快照对比基线一致。 */
  scanRoot: "/",
  /** 每日自动扫描时刻（本地时间 06:00），只有定时扫描写入快照。 */
  scheduledHour: 6,
  /** 单次全盘遍历硬上限（30 分钟）。 */
  scanTimeoutMs: 30 * 60 * 1000,
  /** 进度上报最小节流间隔（1 秒）。 */
  progressIntervalMs: 1000,
  /** 低于 1 MiB 的文件仅累加到所在目录，不单独落入 `entry` 表。 */
  minFileSizeBytes: 1_048_576,
  /** `xargs -P` 并行 stat 进程数。 */
  statWorkers: 8,
  /** 单次删除快照允许的最大 ID 数。 */
  maxDeleteScanIds: 200,
  /** `listEntries` 默认查询上限与 `subtree` 单层子节点上限。 */
  defaultEntriesLimit: 2000,
  subtreeChildrenLimit: 400,
  /** 分布图单次默认最大下钻层数。 */
  icicleMaxDepth: 4,
} as const

/** 只统计总大小、不下钻、不产出内部明细的折叠目录名集合。 */
export const DEFAULT_FOLDED_DIR_NAMES: readonly string[] = [
  "node_modules",
  ".git",
  ".venv",
  "venv",
  ".build",
  "DerivedData",
  "Pods",
  ".cache",
  "__pycache__",
  ".next",
  ".nuxt",
  ".gradle",
  ".cargo",
  ".npm",
  ".pnpm-store",
] as const

/** 遍历阶段完全剪枝的系统虚拟/挂载路径集合。 */
export const DEFAULT_PRUNE_PATHS: readonly string[] = [
  "/System",
  "/Volumes",
  "/dev",
  "/net",
  "/home",
  "/cores",
  "/.vol",
  "/private/var/vm",
] as const

export const DISK_GROWTH_TASK_STORAGE = {
  kinds: {
    scan: "disk_scan",
    deleteSnapshots: "disk_snapshot_delete",
    revealEntry: "disk_entry_reveal",
    trashEntry: "disk_entry_trash",
  },
  targets: {
    scanRootTarget: "scan:/",
    snapshotsTarget: "disk-growth:snapshots",
    /** 移到废纸篓与文件域写操作共用域级锁，防止文件树并发写冲突。 */
    trashLockTarget: "files:mutations",
  },
  /** 移到废纸篓使用 `~/.Trash`，同名时追加 `YYYYMMDDHHmmss-` 前缀避免覆盖。 */
  trashRelativeDir: ".Trash",
  /** `open -R` 与 `moveToTrash` 外部命令超时（10 秒）。 */
  fileActionTimeoutMs: 10_000,
} as const
