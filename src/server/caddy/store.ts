import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { logduck } from "@server/common/logduck/client"
import { SETTINGS_DATABASE_FILE } from "@server/env"
import type { CaddyRule } from "@shared/api-contract"

/** 应用记录的状态；成功与否决定它是否算「上次成功应用」。 */
export const CADDY_APPLY_SUCCESS = "success"
export const CADDY_APPLY_FAILED = "failed"
/** 结果无法确认（reload 超时、核实请求失败），既不能报成功也不能直接重做。 */
export const CADDY_APPLY_UNKNOWN = "unknown"

/** 一次应用留下的记录：生成文本与当时的规则都存下来，供版本历史查看与恢复。 */
export type CaddyApplyRecord = {
  id: string
  appliedAt: number
  status: string
  message: string
  rules: CaddyRule[]
  generatedText: string
  configFingerprint: string
  runningFingerprint: string | null
}

type ApplyRow = {
  id: string
  applied_at: number
  status: string
  message: string
  rules_json: string
  generated_text: string
  config_fingerprint: string
  running_fingerprint: string | null
}

const APPLY_COLUMNS = `id, applied_at, status, message, rules_json,
  generated_text, config_fingerprint, running_fingerprint`

const toApplyRecord = (row: ApplyRow): CaddyApplyRecord => {
  let rules: CaddyRule[]
  try {
    const parsed: unknown = JSON.parse(row.rules_json)
    if (!Array.isArray(parsed)) {
      throw new Error("rules_json 不是数组")
    }
    rules = parsed as CaddyRule[]
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.error(`解析 Caddy 应用记录规则快照失败（${row.id}）：${detail}`, {
      tag: "caddy",
    })
    throw new Error(`解析 Caddy 规则快照失败：${detail}`, { cause: error })
  }
  return {
    id: row.id,
    appliedAt: row.applied_at,
    status: row.status,
    message: row.message,
    rules,
    generatedText: row.generated_text,
    configFingerprint: row.config_fingerprint,
    runningFingerprint: row.running_fingerprint,
  }
}

/**
 * Caddy 应用历史与恢复版本的存储（node:sqlite）。
 * 规则本身直接以 Caddyfile 为唯一来源，不再在数据库维护第二套规则草稿。
 */
export class CaddyStore {
  private readonly db: DatabaseSync

  constructor(file: string) {
    mkdirSync(path.dirname(file), { recursive: true })
    this.db = new DatabaseSync(file, { timeout: 5000 })
    this.db.exec("PRAGMA journal_mode = WAL")
    this.db.exec("PRAGMA synchronous = NORMAL")
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS caddy_apply (
        id TEXT PRIMARY KEY,
        applied_at INTEGER NOT NULL,
        status TEXT NOT NULL,
        message TEXT NOT NULL,
        rules_json TEXT NOT NULL,
        generated_text TEXT NOT NULL,
        config_fingerprint TEXT NOT NULL,
        running_fingerprint TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_caddy_apply_applied_at ON caddy_apply (applied_at);
    `)
  }

  close(): void {
    this.db.close()
  }

  insertApplyRecord(record: CaddyApplyRecord): void {
    this.db
      .prepare(
        `INSERT INTO caddy_apply (${APPLY_COLUMNS}) VALUES (?,?,?,?,?,?,?,?)`
      )
      .run(
        record.id,
        record.appliedAt,
        record.status,
        record.message,
        JSON.stringify(record.rules),
        record.generatedText,
        record.configFingerprint,
        record.runningFingerprint
      )
  }

  /** 应用记录倒序，最新在前；同一秒内的多条按写入先后排。 */
  listApplyRecords(): CaddyApplyRecord[] {
    const rows = this.db
      .prepare(
        `SELECT ${APPLY_COLUMNS} FROM caddy_apply
         ORDER BY applied_at DESC, rowid DESC`
      )
      .all() as ApplyRow[]
    return rows.map(toApplyRecord)
  }

  findApplyRecord(id: string): CaddyApplyRecord | null {
    const row = this.db
      .prepare(`SELECT ${APPLY_COLUMNS} FROM caddy_apply WHERE id = ?`)
      .get(id) as ApplyRow | undefined
    return row === undefined ? null : toApplyRecord(row)
  }

  latestApplyRecord(): CaddyApplyRecord | null {
    const row = this.db
      .prepare(
        `SELECT ${APPLY_COLUMNS} FROM caddy_apply WHERE status = ?
         ORDER BY applied_at DESC, rowid DESC LIMIT 1`
      )
      .get(CADDY_APPLY_SUCCESS) as ApplyRow | undefined
    return row === undefined ? null : toApplyRecord(row)
  }
}

let singleton: CaddyStore | null = null

export const getCaddyStore = (): CaddyStore => {
  singleton ??= new CaddyStore(SETTINGS_DATABASE_FILE)
  return singleton
}
