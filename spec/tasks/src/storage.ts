/**
 * Tasks 模块 SQLite 表结构、策略常量与客户端 localStorage 持久化契约（SSOT）。
 *
 * 事实依据：
 * - src/server/env.ts（CACHE_DATABASE_FILE）
 * - src/server/common/tasks/store.ts（task_record 表结构、索引、迁移保护、裁剪）
 * - src/shared/task-policy.ts（阈值、节流、保留条数、并发上限）
 * - src/web/features/tasks/pending-requests.ts（localStorage 待核实记录）
 */

export type UnixSeconds = number
export type UnixMillis = number

export type TaskStatus = "running" | "done" | "partial" | "failed" | "unknown"
export type TerminalTaskStatus = Exclude<TaskStatus, "running">

export const TASK_STORAGE_LAYOUT = {
  /** 所在数据库：缓存库（删掉可重建），由 CACHE_DATABASE_FILE 指向。 */
  databaseFileEnv: "COMPUTER_MANAGER_CACHE_DB_FILE",
  legacyDatabaseFileEnv: "MAC_MANAGER_CACHE_DB_FILE",
  defaultRelativeDbPath: "data/cache.sqlite3",
  sqliteBusyTimeoutMs: 5000,
  tableName: "task_record",
  /** 前端本地待核实请求存储键（仅存最小核实标识，严禁存业务载荷或离线队列）。 */
  pendingRequestsStorageKey: "computer-manager.pending-requests",
} as const

export const TASK_POLICY = {
  /** 服务端响应阈值（毫秒）：超时返回 202 受理回执，不取消已开始的动作。 */
  responseThresholdMs: 5000,
  /** 进度落库最小节流间隔（毫秒），防止高频上报打满 SQLite。 */
  progressThrottleMs: 300,
  /** 已终结历史记录保留上限；绝不删除 status = 'running' 的记录。 */
  historyKeep: 200,
  /** 单进程受控子进程并发上限。 */
  maxConcurrency: 4,
  /** 已用时间展示前缀（等待时长，非进度）。 */
  elapsedPrefix: "已运行",
  /** 前端活跃任务 / 近期列表 / 详情 / 恢复核实轮询间隔（毫秒）。 */
  pollIntervalMs: 2000,
  /** 终态通知去重队列上限（FIFO 淘汰）。 */
  notifiedDedupLimit: 500,
  /** 子进程 stderr 截断上限（字节/字符）。 */
  workerStderrLimit: 4096,
  /** 中止子进程时 SIGTERM -> SIGKILL 宽限期（毫秒）。 */
  workerKillGraceMs: 2000,
} as const

/** SQLite `task_record` 表的完整持久化行结构（对应 TaskStoredRow）。 */
export type DbTaskRecordRow = {
  readonly id: string
  readonly request_id: string | null
  /** SHA-256 十六进制载荷指纹；原始业务载荷永不入库。 */
  readonly request_fingerprint: string | null
  readonly kind: string
  /** 展示目标（供任务中心与待核实记录显示）。 */
  readonly target: string
  /** 冲突互斥锁键（与展示目标分离，如文件写操作共用 files:mutations）。 */
  readonly lock_target: string
  /** 任务所属父进程 PID；用于启动恢复时判断是否确已退出。 */
  readonly owner_pid: number | null
  /** 失败时对应的 HTTP 状态码（400/403/404/409/500），成功/运行中为 null。 */
  readonly error_status: number | null
  readonly status: TaskStatus
  /** JSON 序列化的 TaskProgress，未上报为 null。 */
  readonly progress: string | null
  readonly message: string | null
  readonly error: string | null
  /** JSON 序列化的按种类固定的结果结构，未终结为 null。 */
  readonly result: string | null
  readonly started_at: UnixSeconds
  readonly finished_at: UnixSeconds | null
  readonly updated_at: UnixSeconds
}

/**
 * `task_record` 初始化与幂等升级 DDL（对齐 src/server/common/tasks/store.ts）。
 * - 父进程独占写入 `task_record`，子进程仅经 stdout JSONL 上报。
 * - 部分唯一索引 `idx_task_record_lock_target` 保证同 `lock_target` 同时最多 1 个 running 任务。
 */
export const TASK_DB_DDL = [
  "PRAGMA journal_mode = WAL;",
  "PRAGMA synchronous = NORMAL;",
  `CREATE TABLE IF NOT EXISTS ${TASK_STORAGE_LAYOUT.tableName} (
    id TEXT PRIMARY KEY,
    request_id TEXT,
    request_fingerprint TEXT,
    kind TEXT NOT NULL,
    target TEXT NOT NULL,
    lock_target TEXT NOT NULL DEFAULT '',
    owner_pid INTEGER,
    error_status INTEGER,
    status TEXT NOT NULL,
    progress TEXT,
    message TEXT,
    error TEXT,
    result TEXT,
    started_at REAL NOT NULL,
    finished_at REAL,
    updated_at REAL NOT NULL
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_task_record_request
    ON ${TASK_STORAGE_LAYOUT.tableName} (request_id);`,
  `CREATE INDEX IF NOT EXISTS idx_task_record_status
    ON ${TASK_STORAGE_LAYOUT.tableName} (status, updated_at DESC);`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_task_record_lock_target
    ON ${TASK_STORAGE_LAYOUT.tableName} (lock_target) WHERE status = 'running';`,
] as const

/** 旧库升级不变量声明：缺 `lock_target` 列且存在 running 行时必须拒绝升级而非释放锁。 */
export const TASK_DB_MIGRATION_POLICY = {
  requireNoActiveRowsWhenAddingLockTarget: true,
  backfillEmptyLockTargetFromTarget: true,
  dropLegacyIndexes: [
    "idx_task_record_active_target",
    "idx_task_record_target",
  ],
  onCorruptedRowRead: "skip-and-warn-never-crash",
} as const

/** 客户端 localStorage 中单条待核实请求（不含业务载荷，不做离线重放）。 */
export type PendingRequestRecord = {
  readonly requestId: string
  readonly kind: string
  readonly target: string
  readonly startedAt: UnixMillis
  /** 收到 202 受理回执后关联服务端 taskId；结果未知时保持 null。 */
  readonly taskId: string | null
}

/**
 * 解析 localStorage 里的待核实列表（对齐 src/web/features/tasks/pending-requests.ts）：
 * 坏 JSON 或缺必填字段的条目静默丢弃，避免恢复流程崩溃；不写回覆盖损坏数据。
 */
export const parsePendingRequestsJson = (
  raw: string | null
): readonly PendingRequestRecord[] => {
  if (!raw) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  const items: PendingRequestRecord[] = []
  for (const item of parsed) {
    if (typeof item !== "object" || item === null) continue
    const value = item as Record<string, unknown>
    if (typeof value.requestId !== "string" || !value.requestId) continue
    if (typeof value.kind !== "string" || !value.kind) continue
    if (typeof value.target !== "string") continue
    items.push({
      requestId: value.requestId,
      kind: value.kind,
      target: value.target,
      startedAt:
        typeof value.startedAt === "number" && Number.isFinite(value.startedAt)
          ? value.startedAt
          : 0,
      taskId:
        typeof value.taskId === "string" && value.taskId ? value.taskId : null,
    })
  }
  return items
}

/**
 * 写操作发送前持久化合并：同 requestId 覆盖更新（例如补全 taskId），保持其他记录不变。
 */
export const upsertPendingRequest = (
  current: readonly PendingRequestRecord[],
  request: PendingRequestRecord
): readonly PendingRequestRecord[] => [
  ...current.filter((item) => item.requestId !== request.requestId),
  request,
]

/**
 * 核实到已知终态或确认执行前被拒时移除；按 requestId 或 taskId 匹配。
 */
export const removePendingRequest = (
  current: readonly PendingRequestRecord[],
  match: { readonly requestId?: string; readonly taskId?: string }
): readonly PendingRequestRecord[] =>
  current.filter(
    (item) =>
      !(
        (match.requestId !== undefined && item.requestId === match.requestId) ||
        (match.taskId !== undefined && item.taskId === match.taskId)
      )
  )
