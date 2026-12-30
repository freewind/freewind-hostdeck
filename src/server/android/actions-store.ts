import crypto from "node:crypto"
import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { logduck } from "@server/common/logduck/client"
import { SETTINGS_DATABASE_FILE } from "@server/env"
import type {
  AndroidQuickAction,
  AndroidQuickActionRun,
  AndroidQuickActionRunStatus,
  AndroidQuickActionStep,
  AndroidQuickActionUpsertBody,
} from "@shared/api-contract"

const MAX_RUN_HISTORY = 50
const DEFAULT_QQ_ACTION_ID = "open-qq"

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS android_quick_actions_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS android_quick_actions (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    redroid_id INTEGER NOT NULL DEFAULT 1,
    width INTEGER NOT NULL DEFAULT 720,
    height INTEGER NOT NULL DEFAULT 1280,
    dpi INTEGER NOT NULL DEFAULT 320,
    package_name TEXT NOT NULL,
    activity TEXT NOT NULL DEFAULT '',
    open_scrcpy INTEGER NOT NULL DEFAULT 1,
    auto_login INTEGER NOT NULL DEFAULT 0,
    username TEXT NOT NULL DEFAULT '',
    password TEXT NOT NULL DEFAULT '',
    auto_agree INTEGER NOT NULL DEFAULT 1,
    auto_submit INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS android_quick_action_runs (
    id TEXT PRIMARY KEY,
    action_id TEXT NOT NULL,
    action_name TEXT NOT NULL,
    redroid_id INTEGER NOT NULL,
    package_name TEXT NOT NULL,
    adb_address TEXT NOT NULL,
    status TEXT NOT NULL,
    summary TEXT NOT NULL,
    steps_json TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    finished_at INTEGER
  );
`

type ActionRow = {
  id: string
  name: string
  description: string
  redroid_id: number
  width: number
  height: number
  dpi: number
  package_name: string
  activity: string
  open_scrcpy: number
  auto_login: number
  username: string
  password: string
  auto_agree: number
  auto_submit: number
  created_at: number
  updated_at: number
}

type RunRow = {
  id: string
  action_id: string
  action_name: string
  redroid_id: number
  package_name: string
  adb_address: string
  status: AndroidQuickActionRunStatus
  summary: string
  steps_json: string
  started_at: number
  finished_at: number | null
}

const toAction = (row: ActionRow): AndroidQuickAction => ({
  id: row.id,
  name: row.name,
  description: row.description,
  redroidId: row.redroid_id,
  width: row.width,
  height: row.height,
  dpi: row.dpi,
  packageName: row.package_name,
  activity: row.activity,
  openScrcpy: row.open_scrcpy === 1,
  autoLogin: row.auto_login === 1,
  username: row.username,
  password: row.password,
  autoAgree: row.auto_agree === 1,
  autoSubmit: row.auto_submit === 1,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const toRun = (row: RunRow): AndroidQuickActionRun => {
  let steps: AndroidQuickActionStep[]
  try {
    const parsed: unknown = JSON.parse(row.steps_json)
    if (!Array.isArray(parsed)) {
      throw new Error("steps_json 不是数组")
    }
    steps = parsed as AndroidQuickActionStep[]
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.error(`解析 Android 快捷动作步骤失败（${row.id}）：${detail}`, {
      tag: "android",
    })
    throw new Error(`解析 Android 快捷动作步骤失败：${detail}`, {
      cause: error,
    })
  }
  return {
    id: row.id,
    actionId: row.action_id,
    actionName: row.action_name,
    redroidId: row.redroid_id,
    packageName: row.package_name,
    adbAddress: row.adb_address,
    status: row.status,
    summary: row.summary,
    steps,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  }
}

export class AndroidQuickActionsStore {
  private readonly db: DatabaseSync

  constructor(dbFile: string = SETTINGS_DATABASE_FILE) {
    mkdirSync(path.dirname(dbFile), { recursive: true })
    this.db = new DatabaseSync(dbFile, { timeout: 5000 })
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;")
    this.db.exec(SCHEMA)
    this.seedDefaultsOnce()
    this.markInterruptedRunsUnknown()
  }

  private seedDefaultsOnce(): void {
    const existing = this.db
      .prepare(
        "SELECT value FROM android_quick_actions_meta WHERE key = 'seeded'"
      )
      .get() as { value: string } | undefined
    if (existing) return

    const now = Date.now()
    this.db.exec("BEGIN IMMEDIATE")
    try {
      this.db
        .prepare(
          `INSERT OR IGNORE INTO android_quick_actions (
            id, name, description, redroid_id, width, height, dpi,
            package_name, activity, open_scrcpy, auto_login,
            username, password, auto_agree, auto_submit,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          DEFAULT_QQ_ACTION_ID,
          "打开 QQ",
          "自动启动 redroid-1 并打开 QQ，填入配置的账号密码尝试登录",
          1,
          720,
          1280,
          320,
          "com.tencent.mobileqq",
          "",
          1,
          1,
          "",
          "",
          1,
          1,
          now,
          now
        )
      this.db
        .prepare(
          "INSERT INTO android_quick_actions_meta (key, value) VALUES ('seeded', '1')"
        )
        .run()
      this.db.exec("COMMIT")
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
  }

  private markInterruptedRunsUnknown(): void {
    const now = Date.now()
    this.db
      .prepare(
        `UPDATE android_quick_action_runs
         SET status = 'unknown',
             summary = '服务重启，执行结果未知，请检查实例当前状态',
             finished_at = ?
         WHERE status = 'running'`
      )
      .run(now)
  }

  listActions(): AndroidQuickAction[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM android_quick_actions
         ORDER BY created_at ASC, id ASC`
      )
      .all() as ActionRow[]
    return rows.map(toAction)
  }

  getAction(id: string): AndroidQuickAction | null {
    const row = this.db
      .prepare("SELECT * FROM android_quick_actions WHERE id = ?")
      .get(id) as ActionRow | undefined
    return row ? toAction(row) : null
  }

  createAction(body: AndroidQuickActionUpsertBody): AndroidQuickAction {
    const id = `act-${crypto.randomBytes(6).toString("hex")}`
    const now = Date.now()
    this.db
      .prepare(
        `INSERT INTO android_quick_actions (
          id, name, description, redroid_id, width, height, dpi,
          package_name, activity, open_scrcpy, auto_login,
          username, password, auto_agree, auto_submit,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        body.name,
        body.description,
        body.redroidId,
        body.width,
        body.height,
        body.dpi,
        body.packageName,
        body.activity,
        body.openScrcpy ? 1 : 0,
        body.autoLogin ? 1 : 0,
        body.username,
        body.password,
        body.autoAgree ? 1 : 0,
        body.autoSubmit ? 1 : 0,
        now,
        now
      )
    return this.getAction(id) as AndroidQuickAction
  }

  updateAction(
    id: string,
    body: AndroidQuickActionUpsertBody
  ): AndroidQuickAction | null {
    const now = Date.now()
    const res = this.db
      .prepare(
        `UPDATE android_quick_actions
         SET name = ?, description = ?, redroid_id = ?,
             width = ?, height = ?, dpi = ?,
             package_name = ?, activity = ?, open_scrcpy = ?,
             auto_login = ?, username = ?, password = ?,
             auto_agree = ?, auto_submit = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        body.name,
        body.description,
        body.redroidId,
        body.width,
        body.height,
        body.dpi,
        body.packageName,
        body.activity,
        body.openScrcpy ? 1 : 0,
        body.autoLogin ? 1 : 0,
        body.username,
        body.password,
        body.autoAgree ? 1 : 0,
        body.autoSubmit ? 1 : 0,
        now,
        id
      )
    if (res.changes === 0) return null
    return this.getAction(id)
  }

  deleteAction(id: string): boolean {
    const res = this.db
      .prepare("DELETE FROM android_quick_actions WHERE id = ?")
      .run(id)
    return res.changes > 0
  }

  createRun(input: {
    actionId: string
    actionName: string
    redroidId: number
    packageName: string
    adbAddress: string
    summary: string
    steps: AndroidQuickActionStep[]
  }): AndroidQuickActionRun {
    const id = `run-${crypto.randomBytes(6).toString("hex")}`
    const startedAt = Date.now()
    this.db.exec("BEGIN IMMEDIATE")
    try {
      this.db
        .prepare(
          `INSERT INTO android_quick_action_runs (
            id, action_id, action_name, redroid_id, package_name,
            adb_address, status, summary, steps_json, started_at, finished_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'running', ?, ?, ?, NULL)`
        )
        .run(
          id,
          input.actionId,
          input.actionName,
          input.redroidId,
          input.packageName,
          input.adbAddress,
          input.summary,
          JSON.stringify(input.steps),
          startedAt
        )
      this.db
        .prepare(
          `DELETE FROM android_quick_action_runs
           WHERE id NOT IN (
             SELECT id FROM android_quick_action_runs
             ORDER BY started_at DESC
             LIMIT ?
           )`
        )
        .run(MAX_RUN_HISTORY)
      this.db.exec("COMMIT")
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
    return this.getRun(id) as AndroidQuickActionRun
  }

  updateRun(run: AndroidQuickActionRun): void {
    this.db
      .prepare(
        `UPDATE android_quick_action_runs
         SET status = ?, summary = ?, steps_json = ?, finished_at = ?
         WHERE id = ?`
      )
      .run(
        run.status,
        run.summary,
        JSON.stringify(run.steps),
        run.finishedAt,
        run.id
      )
  }

  getRun(id: string): AndroidQuickActionRun | null {
    const row = this.db
      .prepare("SELECT * FROM android_quick_action_runs WHERE id = ?")
      .get(id) as RunRow | undefined
    return row ? toRun(row) : null
  }

  listRuns(limit = 20): AndroidQuickActionRun[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM android_quick_action_runs
         ORDER BY started_at DESC
         LIMIT ?`
      )
      .all(limit) as RunRow[]
    return rows.map(toRun)
  }

  close(): void {
    this.db.close()
  }
}

let sharedStore: AndroidQuickActionsStore | null = null

export const getAndroidQuickActionsStore = (): AndroidQuickActionsStore => {
  sharedStore ??= new AndroidQuickActionsStore(SETTINGS_DATABASE_FILE)
  return sharedStore
}
