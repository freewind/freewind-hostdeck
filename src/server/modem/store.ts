import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { SETTINGS_DATABASE_FILE } from "@server/env"
import type {
  ModemConfigView,
  UpdateModemConfigBody,
} from "@shared/api-contract"

export type StoredModemConfig = {
  name: string
  baseUrl: string
  username: string
  password: string
  pppoeUsername: string
  pppoePassword: string
  pppoeNote: string
  updatedAt: number
}

const DEFAULT_MODEM_CONFIG = {
  name: "主光猫 HN8156XR-10",
  baseUrl: "http://192.168.1.1:8080",
  username: "telecomadmin",
  password: "hpQgUDsdr2GT",
  pppoeUsername: "029017231148",
  pppoePassword: "",
  pppoeNote:
    "wan2 拨号账号（旧备份密码 a111014 已确认不对；真实密码待通过 10000 或中国电信 App 获取后填入）",
} as const

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS modem_config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    name TEXT NOT NULL,
    base_url TEXT NOT NULL,
    username TEXT NOT NULL,
    password TEXT NOT NULL,
    pppoe_username TEXT NOT NULL DEFAULT '',
    pppoe_password TEXT NOT NULL DEFAULT '',
    pppoe_note TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL
  );
`

const normalizeBaseUrl = (raw: string): string => raw.trim().replace(/\/+$/, "")

export const toModemConfigView = (
  config: StoredModemConfig
): ModemConfigView => ({
  name: config.name,
  baseUrl: config.baseUrl,
  username: config.username,
  hasPassword: config.password.length > 0,
  pppoeUsername: config.pppoeUsername,
  pppoePassword: config.pppoePassword,
  pppoeNote: config.pppoeNote,
  updatedAt: config.updatedAt,
})

export class ModemStore {
  private readonly db: DatabaseSync

  constructor(dbFile: string = SETTINGS_DATABASE_FILE) {
    mkdirSync(path.dirname(dbFile), { recursive: true })
    this.db = new DatabaseSync(dbFile)
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;")
    this.db.exec(SCHEMA)
    this.migrateColumns()
    this.ensureSeeded()
  }

  private migrateColumns(): void {
    const columns = this.db
      .prepare("PRAGMA table_info(modem_config)")
      .all() as Array<{ name: string }>
    const existing = new Set(columns.map((col) => col.name))
    const addedPppoe =
      !existing.has("pppoe_username") ||
      !existing.has("pppoe_password") ||
      !existing.has("pppoe_note")

    if (!existing.has("pppoe_username")) {
      this.db.exec(
        "ALTER TABLE modem_config ADD COLUMN pppoe_username TEXT NOT NULL DEFAULT ''"
      )
    }
    if (!existing.has("pppoe_password")) {
      this.db.exec(
        "ALTER TABLE modem_config ADD COLUMN pppoe_password TEXT NOT NULL DEFAULT ''"
      )
    }
    if (!existing.has("pppoe_note")) {
      this.db.exec(
        "ALTER TABLE modem_config ADD COLUMN pppoe_note TEXT NOT NULL DEFAULT ''"
      )
    }

    if (addedPppoe) {
      this.db
        .prepare(
          `UPDATE modem_config
           SET pppoe_username = CASE WHEN pppoe_username = '' THEN ? ELSE pppoe_username END,
               pppoe_note = CASE WHEN pppoe_note = '' THEN ? ELSE pppoe_note END
           WHERE id = 1`
        )
        .run(DEFAULT_MODEM_CONFIG.pppoeUsername, DEFAULT_MODEM_CONFIG.pppoeNote)
    }
  }

  private ensureSeeded(): void {
    const existing = this.db
      .prepare("SELECT id FROM modem_config WHERE id = 1")
      .get()
    if (existing) return
    const now = Date.now()
    this.db
      .prepare(
        `INSERT INTO modem_config (
           id, name, base_url, username, password,
           pppoe_username, pppoe_password, pppoe_note, updated_at
         )
         VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        DEFAULT_MODEM_CONFIG.name,
        DEFAULT_MODEM_CONFIG.baseUrl,
        DEFAULT_MODEM_CONFIG.username,
        DEFAULT_MODEM_CONFIG.password,
        DEFAULT_MODEM_CONFIG.pppoeUsername,
        DEFAULT_MODEM_CONFIG.pppoePassword,
        DEFAULT_MODEM_CONFIG.pppoeNote,
        now
      )
  }

  getConfig(): StoredModemConfig {
    const row = this.db
      .prepare(
        `SELECT name, base_url, username, password,
                pppoe_username, pppoe_password, pppoe_note, updated_at
         FROM modem_config WHERE id = 1`
      )
      .get() as
      | {
          name: string
          base_url: string
          username: string
          password: string
          pppoe_username: string
          pppoe_password: string
          pppoe_note: string
          updated_at: number
        }
      | undefined

    if (!row) {
      this.ensureSeeded()
      return this.getConfig()
    }
    return {
      name: row.name,
      baseUrl: row.base_url,
      username: row.username,
      password: row.password,
      pppoeUsername: row.pppoe_username,
      pppoePassword: row.pppoe_password,
      pppoeNote: row.pppoe_note,
      updatedAt: row.updated_at,
    }
  }

  updateConfig(input: UpdateModemConfigBody): StoredModemConfig {
    const current = this.getConfig()
    const nextPassword =
      input.password !== undefined && input.password.length > 0
        ? input.password
        : current.password
    const nextBaseUrl = normalizeBaseUrl(input.baseUrl)
    const now = Date.now()

    this.db
      .prepare(
        `UPDATE modem_config
         SET name = ?, base_url = ?, username = ?, password = ?,
             pppoe_username = ?, pppoe_password = ?, pppoe_note = ?,
             updated_at = ?
         WHERE id = 1`
      )
      .run(
        input.name.trim(),
        nextBaseUrl,
        input.username.trim(),
        nextPassword,
        input.pppoeUsername !== undefined
          ? input.pppoeUsername.trim()
          : current.pppoeUsername,
        input.pppoePassword !== undefined
          ? input.pppoePassword
          : current.pppoePassword,
        input.pppoeNote !== undefined
          ? input.pppoeNote.trim()
          : current.pppoeNote,
        now
      )

    return this.getConfig()
  }

  close(): void {
    this.db.close()
  }
}

let cachedModemStore: ModemStore | null = null

export const getModemStore = (): ModemStore => {
  cachedModemStore ??= new ModemStore()
  return cachedModemStore
}
