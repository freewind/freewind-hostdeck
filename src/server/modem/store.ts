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
  updatedAt: number
}

const DEFAULT_MODEM_CONFIG = {
  name: "主光猫 HN8156XR-10",
  baseUrl: "http://192.168.1.1:8080",
  username: "telecomadmin",
  password: "hpQgUDsdr2GT",
} as const

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS modem_config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    name TEXT NOT NULL,
    base_url TEXT NOT NULL,
    username TEXT NOT NULL,
    password TEXT NOT NULL,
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
  updatedAt: config.updatedAt,
})

export class ModemStore {
  private readonly db: DatabaseSync

  constructor(dbFile: string = SETTINGS_DATABASE_FILE) {
    mkdirSync(path.dirname(dbFile), { recursive: true })
    this.db = new DatabaseSync(dbFile)
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;")
    this.db.exec(SCHEMA)
    this.ensureSeeded()
  }

  private ensureSeeded(): void {
    const existing = this.db
      .prepare("SELECT id FROM modem_config WHERE id = 1")
      .get()
    if (existing) return
    const now = Date.now()
    this.db
      .prepare(
        `INSERT INTO modem_config (id, name, base_url, username, password, updated_at)
         VALUES (1, ?, ?, ?, ?, ?)`
      )
      .run(
        DEFAULT_MODEM_CONFIG.name,
        DEFAULT_MODEM_CONFIG.baseUrl,
        DEFAULT_MODEM_CONFIG.username,
        DEFAULT_MODEM_CONFIG.password,
        now
      )
  }

  getConfig(): StoredModemConfig {
    const row = this.db
      .prepare(
        `SELECT name, base_url, username, password, updated_at
         FROM modem_config WHERE id = 1`
      )
      .get() as
      | {
          name: string
          base_url: string
          username: string
          password: string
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
         SET name = ?, base_url = ?, username = ?, password = ?, updated_at = ?
         WHERE id = 1`
      )
      .run(
        input.name.trim(),
        nextBaseUrl,
        input.username.trim(),
        nextPassword,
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
