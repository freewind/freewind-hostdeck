import { randomUUID } from "node:crypto"
import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { CACHE_DATABASE_FILE, SETTINGS_DATABASE_FILE } from "@server/env"
import type {
  CreateScheduleJobBodySchema,
  ScheduleJobSchema,
  ScheduleRunDetailSchema,
  ScheduleRunStatusSchema,
  ScheduleRunSummarySchema,
  ScheduleTriggerSourceSchema,
  ScheduleTriggerTypeSchema,
  UpdateScheduleJobBodySchema,
} from "@shared/api-contract/schemas/schedules"
import {
  computeNextRuns,
  describeScheduleZh,
  normalizeCronExpr,
  parseCronExpression,
  type ScheduleTriggerInput,
} from "@shared/schedule"
import type { z } from "zod"

type ScheduleJob = z.infer<typeof ScheduleJobSchema>
type ScheduleRunStatus = z.infer<typeof ScheduleRunStatusSchema>
type ScheduleTriggerSource = z.infer<typeof ScheduleTriggerSourceSchema>
type ScheduleTriggerType = z.infer<typeof ScheduleTriggerTypeSchema>
type ScheduleRunSummary = z.infer<typeof ScheduleRunSummarySchema>
type ScheduleRunDetail = z.infer<typeof ScheduleRunDetailSchema>
type CreateScheduleJobBody = z.input<typeof CreateScheduleJobBodySchema>
type UpdateScheduleJobBody = z.input<typeof UpdateScheduleJobBodySchema>

const SETTINGS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS schedule_jobs (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1,
    trigger_type TEXT NOT NULL,
    cron_expr TEXT,
    interval_seconds INTEGER,
    command TEXT NOT NULL,
    working_directory TEXT NOT NULL DEFAULT '',
    timeout_seconds INTEGER NOT NULL DEFAULT 300,
    allow_overlap INTEGER NOT NULL DEFAULT 0,
    next_run_at INTEGER,
    last_run_at INTEGER,
    last_status TEXT,
    last_exit_code INTEGER,
    last_duration_ms INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
`

const CACHE_SCHEMA = `
  CREATE TABLE IF NOT EXISTS schedule_runs (
    id TEXT PRIMARY KEY,
    job_id TEXT NOT NULL,
    job_name TEXT NOT NULL,
    trigger_source TEXT NOT NULL,
    status TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    finished_at INTEGER,
    duration_ms INTEGER,
    exit_code INTEGER,
    stdout TEXT NOT NULL DEFAULT '',
    stderr TEXT NOT NULL DEFAULT '',
    error_message TEXT,
    truncated INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_schedule_runs_job_started
    ON schedule_runs(job_id, started_at DESC);
  CREATE INDEX IF NOT EXISTS idx_schedule_runs_started
    ON schedule_runs(started_at DESC);
`

const MAX_RUNS_PER_JOB = 200

type JobRow = {
  id: string
  name: string
  description: string
  enabled: number
  trigger_type: ScheduleTriggerType
  cron_expr: string | null
  interval_seconds: number | null
  command: string
  working_directory: string
  timeout_seconds: number
  allow_overlap: number
  next_run_at: number | null
  last_run_at: number | null
  last_status: ScheduleRunStatus | null
  last_exit_code: number | null
  last_duration_ms: number | null
  created_at: number
  updated_at: number
}

type RunRow = {
  id: string
  job_id: string
  job_name: string
  trigger_source: ScheduleTriggerSource
  status: ScheduleRunStatus
  started_at: number
  finished_at: number | null
  duration_ms: number | null
  exit_code: number | null
  stdout?: string
  stderr?: string
  error_message: string | null
  truncated: number
}

const triggerOfRow = (row: {
  trigger_type: ScheduleTriggerType
  cron_expr: string | null
  interval_seconds: number | null
}): ScheduleTriggerInput =>
  row.trigger_type === "cron"
    ? { triggerType: "cron", cronExpr: row.cron_expr ?? "" }
    : { triggerType: "interval", intervalSeconds: row.interval_seconds ?? 60 }

const computeNextRunAt = (
  trigger: ScheduleTriggerInput,
  enabled: boolean,
  fromMs: number
): number | null => {
  if (!enabled) return null
  return computeNextRuns(trigger, 1, fromMs)[0] ?? null
}

const validateTrigger = (
  triggerType: ScheduleTriggerType,
  cronExpr: string | null,
  intervalSeconds: number | null
): {
  trigger: ScheduleTriggerInput
  cronExpr: string | null
  intervalSeconds: number | null
} => {
  if (triggerType === "cron") {
    if (!cronExpr?.trim()) {
      throw new Error("请填写 Cron 表达式")
    }
    const normalized = normalizeCronExpr(cronExpr)
    const parsed = parseCronExpression(normalized)
    if (!parsed.ok) {
      throw new Error(parsed.error)
    }
    return {
      trigger: { triggerType: "cron", cronExpr: normalized },
      cronExpr: normalized,
      intervalSeconds: null,
    }
  }
  if (
    intervalSeconds === null ||
    !Number.isInteger(intervalSeconds) ||
    intervalSeconds < 10
  ) {
    throw new Error("固定间隔秒数必须是不小于 10 的整数")
  }
  return {
    trigger: { triggerType: "interval", intervalSeconds },
    cronExpr: null,
    intervalSeconds,
  }
}

const mapJobRow = (row: JobRow, runningCount = 0): ScheduleJob => {
  const trigger = triggerOfRow(row)
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    enabled: row.enabled === 1,
    triggerType: row.trigger_type,
    cronExpr: row.cron_expr,
    intervalSeconds: row.interval_seconds,
    scheduleLabel: describeScheduleZh(trigger),
    command: row.command,
    workingDirectory: row.working_directory,
    timeoutSeconds: row.timeout_seconds,
    allowOverlap: row.allow_overlap === 1,
    runningCount,
    nextRunAt: row.next_run_at,
    lastRunAt: row.last_run_at,
    lastStatus: row.last_status,
    lastExitCode: row.last_exit_code,
    lastDurationMs: row.last_duration_ms,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

const mapRunSummary = (row: RunRow): ScheduleRunSummary => ({
  id: row.id,
  jobId: row.job_id,
  jobName: row.job_name,
  triggerSource: row.trigger_source,
  status: row.status,
  startedAt: row.started_at,
  finishedAt: row.finished_at,
  durationMs: row.duration_ms,
  exitCode: row.exit_code,
  errorMessage: row.error_message,
  truncated: row.truncated === 1,
})

const mapRunDetail = (row: RunRow): ScheduleRunDetail => ({
  ...mapRunSummary(row),
  stdout: row.stdout ?? "",
  stderr: row.stderr ?? "",
})

export class ScheduleValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ScheduleValidationError"
  }
}

export class ScheduleStore {
  private readonly settingsDb: DatabaseSync
  private readonly cacheDb: DatabaseSync

  constructor(
    settingsDbPath: string = SETTINGS_DATABASE_FILE,
    cacheDbPath: string = CACHE_DATABASE_FILE
  ) {
    mkdirSync(path.dirname(settingsDbPath), { recursive: true })
    mkdirSync(path.dirname(cacheDbPath), { recursive: true })
    this.settingsDb = new DatabaseSync(settingsDbPath)
    this.settingsDb.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;")
    this.settingsDb.exec(SETTINGS_SCHEMA)

    this.cacheDb = new DatabaseSync(cacheDbPath)
    this.cacheDb.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;")
    this.cacheDb.exec(CACHE_SCHEMA)
  }

  close(): void {
    this.settingsDb.close()
    this.cacheDb.close()
  }

  /** 启动时把遗留的 running 记录标记为中断，避免页面永久显示运行中。 */
  recoverStaleRuns(nowMs = Date.now()): number {
    const stmt = this.cacheDb.prepare(
      `UPDATE schedule_runs
       SET status = 'failed',
           finished_at = ?,
           duration_ms = CASE WHEN started_at > 0 THEN ? - started_at ELSE NULL END,
           error_message = '服务重启，执行已中断'
       WHERE status = 'running'`
    )
    const info = stmt.run(nowMs, nowMs)
    const changed = Number(info.changes)
    if (changed > 0) {
      this.settingsDb
        .prepare(
          `UPDATE schedule_jobs
           SET last_status = 'failed'
           WHERE last_status = 'running'`
        )
        .run()
    }
    return changed
  }

  private getRunningCounts(): Map<string, number> {
    const rows = this.cacheDb
      .prepare(
        `SELECT job_id, COUNT(*) AS cnt
         FROM schedule_runs
         WHERE status = 'running'
         GROUP BY job_id`
      )
      .all() as { job_id: string; cnt: number }[]
    const map = new Map<string, number>()
    for (const row of rows) {
      map.set(row.job_id, Number(row.cnt))
    }
    return map
  }

  listJobs(): ScheduleJob[] {
    const runningCounts = this.getRunningCounts()
    const rows = this.settingsDb
      .prepare(
        `SELECT * FROM schedule_jobs ORDER BY enabled DESC, created_at ASC`
      )
      .all() as JobRow[]
    return rows.map((row) => mapJobRow(row, runningCounts.get(row.id) ?? 0))
  }

  getJob(id: string): ScheduleJob | null {
    const row = this.settingsDb
      .prepare(`SELECT * FROM schedule_jobs WHERE id = ?`)
      .get(id) as JobRow | undefined
    if (!row) return null
    const running = this.countRunningForJob(id)
    return mapJobRow(row, running)
  }

  countRunningForJob(jobId: string): number {
    const row = this.cacheDb
      .prepare(
        `SELECT COUNT(*) AS cnt FROM schedule_runs WHERE job_id = ? AND status = 'running'`
      )
      .get(jobId) as { cnt: number } | undefined
    return Number(row?.cnt ?? 0)
  }

  createJob(input: CreateScheduleJobBody, nowMs = Date.now()): ScheduleJob {
    let validated: ReturnType<typeof validateTrigger>
    try {
      validated = validateTrigger(
        input.triggerType,
        input.cronExpr ?? null,
        input.intervalSeconds ?? null
      )
    } catch (error) {
      throw new ScheduleValidationError(
        error instanceof Error ? error.message : String(error)
      )
    }
    const enabled = input.enabled ?? true
    const nextRunAt = computeNextRunAt(validated.trigger, enabled, nowMs)
    const id = randomUUID()
    this.settingsDb
      .prepare(
        `INSERT INTO schedule_jobs (
          id, name, description, enabled, trigger_type, cron_expr, interval_seconds,
          command, working_directory, timeout_seconds, allow_overlap,
          next_run_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.name.trim(),
        (input.description ?? "").trim(),
        enabled ? 1 : 0,
        input.triggerType,
        validated.cronExpr,
        validated.intervalSeconds,
        input.command.trim(),
        (input.workingDirectory ?? "").trim(),
        input.timeoutSeconds ?? 300,
        input.allowOverlap ? 1 : 0,
        nextRunAt,
        nowMs,
        nowMs
      )
    const created = this.getJob(id)
    if (!created) throw new Error("创建定时任务后读取失败")
    return created
  }

  updateJob(
    id: string,
    patch: UpdateScheduleJobBody,
    nowMs = Date.now()
  ): ScheduleJob | null {
    const existing = this.settingsDb
      .prepare(`SELECT * FROM schedule_jobs WHERE id = ?`)
      .get(id) as JobRow | undefined
    if (!existing) return null

    const triggerType = patch.triggerType ?? existing.trigger_type
    const rawCron =
      patch.cronExpr !== undefined
        ? patch.cronExpr
        : triggerType === "cron"
          ? existing.cron_expr
          : null
    const rawInterval =
      patch.intervalSeconds !== undefined
        ? patch.intervalSeconds
        : triggerType === "interval"
          ? existing.interval_seconds
          : null

    let validated: ReturnType<typeof validateTrigger>
    try {
      validated = validateTrigger(triggerType, rawCron, rawInterval)
    } catch (error) {
      throw new ScheduleValidationError(
        error instanceof Error ? error.message : String(error)
      )
    }

    const enabled = patch.enabled ?? existing.enabled === 1
    const triggerChanged =
      triggerType !== existing.trigger_type ||
      validated.cronExpr !== existing.cron_expr ||
      validated.intervalSeconds !== existing.interval_seconds
    const enabledChanged = enabled !== (existing.enabled === 1)

    const nextRunAt = !enabled
      ? null
      : triggerChanged || enabledChanged || existing.next_run_at === null
        ? computeNextRunAt(validated.trigger, true, nowMs)
        : existing.next_run_at

    this.settingsDb
      .prepare(
        `UPDATE schedule_jobs SET
          name = ?,
          description = ?,
          enabled = ?,
          trigger_type = ?,
          cron_expr = ?,
          interval_seconds = ?,
          command = ?,
          working_directory = ?,
          timeout_seconds = ?,
          allow_overlap = ?,
          next_run_at = ?,
          updated_at = ?
        WHERE id = ?`
      )
      .run(
        patch.name !== undefined ? patch.name.trim() : existing.name,
        patch.description !== undefined
          ? patch.description.trim()
          : existing.description,
        enabled ? 1 : 0,
        triggerType,
        validated.cronExpr,
        validated.intervalSeconds,
        patch.command !== undefined ? patch.command.trim() : existing.command,
        patch.workingDirectory !== undefined
          ? patch.workingDirectory.trim()
          : existing.working_directory,
        patch.timeoutSeconds ?? existing.timeout_seconds,
        (patch.allowOverlap ?? existing.allow_overlap === 1) ? 1 : 0,
        nextRunAt,
        nowMs,
        id
      )
    return this.getJob(id)
  }

  deleteJob(id: string): boolean {
    const info = this.settingsDb
      .prepare(`DELETE FROM schedule_jobs WHERE id = ?`)
      .run(id)
    if (Number(info.changes) === 0) return false
    this.cacheDb.prepare(`DELETE FROM schedule_runs WHERE job_id = ?`).run(id)
    return true
  }

  /**
   * 查询所有已到期任务并原子推进 next_run_at，避免重启或慢执行期间重复触发。
   */
  claimDueJobs(nowMs = Date.now()): ScheduleJob[] {
    const dueRows = this.settingsDb
      .prepare(
        `SELECT * FROM schedule_jobs
         WHERE enabled = 1 AND next_run_at IS NOT NULL AND next_run_at <= ?
         ORDER BY next_run_at ASC`
      )
      .all(nowMs) as JobRow[]
    if (dueRows.length === 0) return []

    const updateStmt = this.settingsDb.prepare(
      `UPDATE schedule_jobs SET next_run_at = ?, updated_at = ? WHERE id = ?`
    )
    const claimed: ScheduleJob[] = []
    this.settingsDb.exec("BEGIN")
    try {
      for (const row of dueRows) {
        const trigger = triggerOfRow(row)
        const nextRunAt = computeNextRunAt(trigger, true, nowMs)
        updateStmt.run(nextRunAt, nowMs, row.id)
        claimed.push(mapJobRow({ ...row, next_run_at: nextRunAt }, 0))
      }
      this.settingsDb.exec("COMMIT")
    } catch (error) {
      this.settingsDb.exec("ROLLBACK")
      throw error
    }
    return claimed
  }

  createRunRecord(input: {
    jobId: string
    jobName: string
    triggerSource: ScheduleTriggerSource
    status: ScheduleRunStatus
    startedAt: number
    finishedAt?: number | null
    durationMs?: number | null
    errorMessage?: string | null
  }): ScheduleRunSummary {
    const id = randomUUID()
    this.cacheDb
      .prepare(
        `INSERT INTO schedule_runs (
          id, job_id, job_name, trigger_source, status,
          started_at, finished_at, duration_ms, error_message
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.jobId,
        input.jobName,
        input.triggerSource,
        input.status,
        input.startedAt,
        input.finishedAt ?? null,
        input.durationMs ?? null,
        input.errorMessage ?? null
      )

    this.settingsDb
      .prepare(
        `UPDATE schedule_jobs
         SET last_run_at = ?,
             last_status = ?,
             last_duration_ms = CASE WHEN ? IS NOT NULL THEN ? ELSE last_duration_ms END
         WHERE id = ?`
      )
      .run(
        input.startedAt,
        input.status,
        input.durationMs ?? null,
        input.durationMs ?? null,
        input.jobId
      )

    this.pruneOldRuns(input.jobId)
    return {
      id,
      jobId: input.jobId,
      jobName: input.jobName,
      triggerSource: input.triggerSource,
      status: input.status,
      startedAt: input.startedAt,
      finishedAt: input.finishedAt ?? null,
      durationMs: input.durationMs ?? null,
      exitCode: null,
      errorMessage: input.errorMessage ?? null,
      truncated: false,
    }
  }

  finishRunRecord(input: {
    runId: string
    jobId: string
    status: ScheduleRunStatus
    finishedAt: number
    durationMs: number
    exitCode: number | null
    stdout: string
    stderr: string
    errorMessage: string | null
    truncated: boolean
  }): void {
    this.cacheDb
      .prepare(
        `UPDATE schedule_runs
         SET status = ?,
             finished_at = ?,
             duration_ms = ?,
             exit_code = ?,
             stdout = ?,
             stderr = ?,
             error_message = ?,
             truncated = ?
         WHERE id = ?`
      )
      .run(
        input.status,
        input.finishedAt,
        input.durationMs,
        input.exitCode,
        input.stdout,
        input.stderr,
        input.errorMessage,
        input.truncated ? 1 : 0,
        input.runId
      )

    this.settingsDb
      .prepare(
        `UPDATE schedule_jobs
         SET last_status = ?,
             last_exit_code = ?,
             last_duration_ms = ?
         WHERE id = ?`
      )
      .run(input.status, input.exitCode, input.durationMs, input.jobId)

    this.pruneOldRuns(input.jobId)
  }

  private pruneOldRuns(jobId: string): void {
    this.cacheDb
      .prepare(
        `DELETE FROM schedule_runs
         WHERE job_id = ? AND id NOT IN (
           SELECT id FROM schedule_runs
           WHERE job_id = ?
           ORDER BY started_at DESC
           LIMIT ?
         )`
      )
      .run(jobId, jobId, MAX_RUNS_PER_JOB)
  }

  listRunsForJob(jobId: string, limit = 50): ScheduleRunSummary[] {
    const rows = this.cacheDb
      .prepare(
        `SELECT id, job_id, job_name, trigger_source, status,
                started_at, finished_at, duration_ms, exit_code, error_message, truncated
         FROM schedule_runs
         WHERE job_id = ?
         ORDER BY started_at DESC
         LIMIT ?`
      )
      .all(jobId, limit) as RunRow[]
    return rows.map(mapRunSummary)
  }

  listRecentRuns(limit = 50): ScheduleRunSummary[] {
    const rows = this.cacheDb
      .prepare(
        `SELECT id, job_id, job_name, trigger_source, status,
                started_at, finished_at, duration_ms, exit_code, error_message, truncated
         FROM schedule_runs
         ORDER BY started_at DESC
         LIMIT ?`
      )
      .all(limit) as RunRow[]
    return rows.map(mapRunSummary)
  }

  getRunDetail(runId: string): ScheduleRunDetail | null {
    const row = this.cacheDb
      .prepare(`SELECT * FROM schedule_runs WHERE id = ?`)
      .get(runId) as RunRow | undefined
    return row ? mapRunDetail(row) : null
  }
}

let sharedScheduleStore: ScheduleStore | null = null

export const getScheduleStore = (): ScheduleStore => {
  sharedScheduleStore ??= new ScheduleStore()
  return sharedScheduleStore
}
