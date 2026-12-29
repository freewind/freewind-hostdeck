import { randomUUID } from "node:crypto"
import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { PublicOperationError } from "@server/common/public-error"
import { SETTINGS_DATABASE_FILE } from "@server/env"
import type {
  FileSyncCounts,
  FileSyncProgress,
  FileSyncRunRecord,
  FileSyncRunStatus,
  FileSyncSourceDir,
  FileSyncSpace,
  FileSyncTarget,
  FileSyncTargetResult,
  FileSyncTriggerSource,
  UpsertFileSyncSpaceBody,
} from "@shared/api-contract"

const MAX_RUNS_PER_SPACE = 100

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS file_sync_spaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    source_host_id TEXT NOT NULL,
    source_dirs_json TEXT NOT NULL,
    targets_json TEXT NOT NULL,
    auto_enabled INTEGER NOT NULL DEFAULT 0,
    interval_minutes INTEGER NOT NULL DEFAULT 60,
    last_run_at INTEGER,
    next_run_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS file_sync_runs (
    id TEXT PRIMARY KEY,
    space_id TEXT NOT NULL,
    space_name TEXT NOT NULL,
    trigger_source TEXT NOT NULL,
    target_id TEXT,
    status TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    finished_at INTEGER,
    counts_json TEXT NOT NULL,
    progress_json TEXT,
    target_results_json TEXT NOT NULL DEFAULT '[]',
    message TEXT,
    error TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_file_sync_runs_space_started
    ON file_sync_runs(space_id, started_at DESC);
  CREATE INDEX IF NOT EXISTS idx_file_sync_runs_started
    ON file_sync_runs(started_at DESC);
`

type SpaceRow = {
  id: string
  name: string
  note: string
  source_host_id: string
  source_dirs_json: string
  targets_json: string
  auto_enabled: number
  interval_minutes: number
  last_run_at: number | null
  next_run_at: number | null
  created_at: number
  updated_at: number
}

type RunRow = {
  id: string
  space_id: string
  space_name: string
  trigger_source: string
  target_id: string | null
  status: string
  started_at: number
  finished_at: number | null
  counts_json: string
  progress_json: string | null
  target_results_json: string
  message: string | null
  error: string | null
}

export const emptySyncCounts = (): FileSyncCounts => ({
  added: 0,
  updated: 0,
  skipped: 0,
  archived: 0,
  failed: 0,
  bytesTransferred: 0,
  bytesPlanned: 0,
})

const normalizeAbsPath = (raw: string): string => {
  const trimmed = raw.trim()
  if (!path.isAbsolute(trimmed)) {
    throw new PublicOperationError(400, `必须填写绝对路径：${trimmed}`)
  }
  const normalized = path.posix.normalize(trimmed)
  if (normalized.length > 1 && normalized.endsWith("/")) {
    return normalized.slice(0, -1)
  }
  return normalized
}

const isPathOverlapping = (a: string, b: string): boolean => {
  if (a === b) return true
  if (a === "/" || b === "/") return true
  return a.startsWith(`${b}/`) || b.startsWith(`${a}/`)
}

const validateAndNormalizeSpaceInput = (
  body: UpsertFileSyncSpaceBody
): Omit<
  FileSyncSpace,
  "id" | "lastRunAt" | "nextRunAt" | "createdAt" | "updatedAt"
> => {
  const sourceDirNames = new Set<string>()
  const sourceDirIds = new Set<string>()
  const sourceDirs: FileSyncSourceDir[] = body.sourceDirs.map((dir) => {
    if (sourceDirIds.has(dir.id)) {
      throw new PublicOperationError(400, `源目录 ID 重复：${dir.id}`)
    }
    const lowerName = dir.name.toLowerCase()
    if (sourceDirNames.has(lowerName)) {
      throw new PublicOperationError(
        400,
        `同一空间内源目录名称不能重复：${dir.name}`
      )
    }
    sourceDirIds.add(dir.id)
    sourceDirNames.add(lowerName)
    return {
      id: dir.id,
      name: dir.name,
      path: normalizeAbsPath(dir.path),
    }
  })

  const targetIds = new Set<string>()
  const targets: FileSyncTarget[] = body.targets.map((target) => {
    if (targetIds.has(target.id)) {
      throw new PublicOperationError(400, `目标目录 ID 重复：${target.id}`)
    }
    targetIds.add(target.id)
    const normalizedPath = normalizeAbsPath(target.path)
    const validDirIds = target.sourceDirIds.filter((id) => sourceDirIds.has(id))
    if (target.sourceDirIds.length > 0 && validDirIds.length === 0) {
      throw new PublicOperationError(
        400,
        `目标目录「${normalizedPath}」未关联任何有效源目录`
      )
    }
    const boundSources =
      validDirIds.length > 0
        ? sourceDirs.filter((s) => validDirIds.includes(s.id))
        : sourceDirs
    if (target.hostId === body.sourceHostId) {
      for (const src of boundSources) {
        if (isPathOverlapping(src.path, normalizedPath)) {
          throw new PublicOperationError(
            400,
            `同机目标目录「${normalizedPath}」不能与源目录「${src.path}」相同或互相包含`
          )
        }
      }
    }
    return {
      id: target.id,
      hostId: target.hostId,
      path: normalizedPath,
      sourceDirIds: validDirIds,
      flat: boundSources.length === 1 ? target.flat : false,
      deleteExtra: target.deleteExtra,
    }
  })

  return {
    name: body.name,
    note: body.note,
    sourceHostId: body.sourceHostId,
    sourceDirs,
    targets,
    autoEnabled: body.autoEnabled,
    intervalMinutes: body.intervalMinutes,
  }
}

const mapSpaceRow = (row: SpaceRow): FileSyncSpace => ({
  id: row.id,
  name: row.name,
  note: row.note,
  sourceHostId: row.source_host_id,
  sourceDirs: JSON.parse(row.source_dirs_json) as FileSyncSourceDir[],
  targets: JSON.parse(row.targets_json) as FileSyncTarget[],
  autoEnabled: row.auto_enabled === 1,
  intervalMinutes: row.interval_minutes,
  lastRunAt: row.last_run_at,
  nextRunAt: row.next_run_at,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const mapRunRow = (row: RunRow): FileSyncRunRecord => ({
  id: row.id,
  spaceId: row.space_id,
  spaceName: row.space_name,
  trigger: row.trigger_source as FileSyncTriggerSource,
  targetId: row.target_id,
  status: row.status as FileSyncRunStatus,
  startedAt: row.started_at,
  finishedAt: row.finished_at,
  counts: JSON.parse(row.counts_json) as FileSyncCounts,
  progress: row.progress_json
    ? (JSON.parse(row.progress_json) as FileSyncProgress)
    : null,
  targetResults: JSON.parse(row.target_results_json) as FileSyncTargetResult[],
  message: row.message,
  error: row.error,
})

export class FileSyncStore {
  private readonly db: DatabaseSync

  constructor(filePath = SETTINGS_DATABASE_FILE) {
    mkdirSync(path.dirname(filePath), { recursive: true })
    this.db = new DatabaseSync(filePath)
    this.db.exec("PRAGMA journal_mode = WAL;")
    this.db.exec("PRAGMA synchronous = NORMAL;")
    this.db.exec(SCHEMA)
  }

  close(): void {
    this.db.close()
  }

  listSpaces(): FileSyncSpace[] {
    const rows = this.db
      .prepare("SELECT * FROM file_sync_spaces ORDER BY created_at DESC")
      .all() as SpaceRow[]
    return rows.map(mapSpaceRow)
  }

  getSpace(id: string): FileSyncSpace | null {
    const row = this.db
      .prepare("SELECT * FROM file_sync_spaces WHERE id = ?")
      .get(id) as SpaceRow | undefined
    return row ? mapSpaceRow(row) : null
  }

  createSpace(
    body: UpsertFileSyncSpaceBody,
    nowMs = Date.now()
  ): FileSyncSpace {
    const normalized = validateAndNormalizeSpaceInput(body)
    const id = randomUUID()
    const nextRunAt = normalized.autoEnabled
      ? nowMs + normalized.intervalMinutes * 60_000
      : null
    this.db
      .prepare(
        `INSERT INTO file_sync_spaces (
          id, name, note, source_host_id, source_dirs_json, targets_json,
          auto_enabled, interval_minutes, last_run_at, next_run_at,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`
      )
      .run(
        id,
        normalized.name,
        normalized.note,
        normalized.sourceHostId,
        JSON.stringify(normalized.sourceDirs),
        JSON.stringify(normalized.targets),
        normalized.autoEnabled ? 1 : 0,
        normalized.intervalMinutes,
        nextRunAt,
        nowMs,
        nowMs
      )
    return this.getSpace(id) as FileSyncSpace
  }

  updateSpace(
    id: string,
    body: UpsertFileSyncSpaceBody,
    nowMs = Date.now()
  ): FileSyncSpace {
    const existing = this.getSpace(id)
    if (!existing) {
      throw new PublicOperationError(404, "未找到对应的同步空间")
    }
    const normalized = validateAndNormalizeSpaceInput(body)
    const nextRunAt = normalized.autoEnabled
      ? existing.autoEnabled &&
        existing.intervalMinutes === normalized.intervalMinutes &&
        existing.nextRunAt &&
        existing.nextRunAt > nowMs
        ? existing.nextRunAt
        : nowMs + normalized.intervalMinutes * 60_000
      : null
    this.db
      .prepare(
        `UPDATE file_sync_spaces SET
          name = ?,
          note = ?,
          source_host_id = ?,
          source_dirs_json = ?,
          targets_json = ?,
          auto_enabled = ?,
          interval_minutes = ?,
          next_run_at = ?,
          updated_at = ?
        WHERE id = ?`
      )
      .run(
        normalized.name,
        normalized.note,
        normalized.sourceHostId,
        JSON.stringify(normalized.sourceDirs),
        JSON.stringify(normalized.targets),
        normalized.autoEnabled ? 1 : 0,
        normalized.intervalMinutes,
        nextRunAt,
        nowMs,
        id
      )
    return this.getSpace(id) as FileSyncSpace
  }

  deleteSpace(id: string): boolean {
    this.db.exec("BEGIN IMMEDIATE")
    try {
      const deleted = this.db
        .prepare("DELETE FROM file_sync_spaces WHERE id = ?")
        .run(id)
      this.db.prepare("DELETE FROM file_sync_runs WHERE space_id = ?").run(id)
      this.db.exec("COMMIT")
      return Number(deleted.changes) > 0
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
  }

  claimDueAutoSpaces(nowMs = Date.now()): FileSyncSpace[] {
    this.db.exec("BEGIN IMMEDIATE")
    try {
      const rows = this.db
        .prepare(
          `SELECT * FROM file_sync_spaces
           WHERE auto_enabled = 1 AND next_run_at IS NOT NULL AND next_run_at <= ?`
        )
        .all(nowMs) as SpaceRow[]
      const spaces = rows.map(mapSpaceRow)
      const updateStmt = this.db.prepare(
        "UPDATE file_sync_spaces SET next_run_at = ? WHERE id = ?"
      )
      for (const space of spaces) {
        updateStmt.run(nowMs + space.intervalMinutes * 60_000, space.id)
      }
      this.db.exec("COMMIT")
      return spaces
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
  }

  markSpaceRunFinished(spaceId: string, finishedAt: number): void {
    const space = this.getSpace(spaceId)
    if (!space) return
    const nextRunAt = space.autoEnabled
      ? finishedAt + space.intervalMinutes * 60_000
      : null
    this.db
      .prepare(
        "UPDATE file_sync_spaces SET last_run_at = ?, next_run_at = ? WHERE id = ?"
      )
      .run(finishedAt, nextRunAt, spaceId)
  }

  createRun(options: {
    space: FileSyncSpace
    trigger: FileSyncTriggerSource
    targetId: string | null
    startedAt?: number
  }): FileSyncRunRecord {
    const id = randomUUID()
    const startedAt = options.startedAt ?? Date.now()
    const counts = emptySyncCounts()
    const progress: FileSyncProgress = {
      stage: "准备扫描",
      currentHostName: null,
      currentTargetPath: null,
      currentFile: null,
      doneFiles: 0,
      totalFiles: null,
      bytesDone: 0,
      bytesTotal: null,
      bytesPerSecond: null,
    }
    this.db
      .prepare(
        `INSERT INTO file_sync_runs (
          id, space_id, space_name, trigger_source, target_id, status,
          started_at, finished_at, counts_json, progress_json,
          target_results_json, message, error
        ) VALUES (?, ?, ?, ?, ?, 'running', ?, NULL, ?, ?, '[]', NULL, NULL)`
      )
      .run(
        id,
        options.space.id,
        options.space.name,
        options.trigger,
        options.targetId,
        startedAt,
        JSON.stringify(counts),
        JSON.stringify(progress)
      )
    return {
      id,
      spaceId: options.space.id,
      spaceName: options.space.name,
      trigger: options.trigger,
      targetId: options.targetId,
      status: "running",
      startedAt,
      finishedAt: null,
      counts,
      progress,
      targetResults: [],
      message: null,
      error: null,
    }
  }

  updateRunProgress(
    runId: string,
    counts: FileSyncCounts,
    progress: FileSyncProgress
  ): void {
    this.db
      .prepare(
        "UPDATE file_sync_runs SET counts_json = ?, progress_json = ? WHERE id = ?"
      )
      .run(JSON.stringify(counts), JSON.stringify(progress), runId)
  }

  finishRun(options: {
    runId: string
    spaceId: string
    status: Exclude<FileSyncRunStatus, "running">
    finishedAt?: number
    counts: FileSyncCounts
    targetResults: FileSyncTargetResult[]
    message: string | null
    error: string | null
  }): void {
    const finishedAt = options.finishedAt ?? Date.now()
    this.db
      .prepare(
        `UPDATE file_sync_runs SET
          status = ?,
          finished_at = ?,
          counts_json = ?,
          progress_json = NULL,
          target_results_json = ?,
          message = ?,
          error = ?
        WHERE id = ?`
      )
      .run(
        options.status,
        finishedAt,
        JSON.stringify(options.counts),
        JSON.stringify(options.targetResults),
        options.message,
        options.error,
        options.runId
      )
    this.pruneOldRuns(options.spaceId)
  }

  private pruneOldRuns(spaceId: string): void {
    this.db
      .prepare(
        `DELETE FROM file_sync_runs
         WHERE space_id = ? AND id NOT IN (
           SELECT id FROM file_sync_runs
           WHERE space_id = ?
           ORDER BY started_at DESC
           LIMIT ?
         )`
      )
      .run(spaceId, spaceId, MAX_RUNS_PER_SPACE)
  }

  getLatestRun(spaceId: string): FileSyncRunRecord | null {
    const row = this.db
      .prepare(
        `SELECT * FROM file_sync_runs
         WHERE space_id = ?
         ORDER BY started_at DESC
         LIMIT 1`
      )
      .get(spaceId) as RunRow | undefined
    return row ? mapRunRow(row) : null
  }

  listRuns(spaceId: string, limit = 50): FileSyncRunRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM file_sync_runs
         WHERE space_id = ?
         ORDER BY started_at DESC
         LIMIT ?`
      )
      .all(spaceId, limit) as RunRow[]
    return rows.map(mapRunRow)
  }

  recoverStaleRuns(nowMs = Date.now()): number {
    const result = this.db
      .prepare(
        `UPDATE file_sync_runs SET
          status = 'unknown',
          finished_at = ?,
          progress_json = NULL,
          message = '服务重启导致同步中断，请核实目标目录或重新执行同步'
         WHERE status = 'running'`
      )
      .run(nowMs)
    return Number(result.changes)
  }
}

let singletonStore: FileSyncStore | null = null

export const getFileSyncStore = (): FileSyncStore => {
  if (!singletonStore) {
    singletonStore = new FileSyncStore()
  }
  return singletonStore
}
