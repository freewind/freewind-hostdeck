import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { SETTINGS_DATABASE_FILE } from "@server/env"
import type { DiskGrowthSettings } from "@shared/api-contract"
import {
  DEFAULT_DISK_GROWTH_MIN_ENTRY_SIZE_MB,
  DiskGrowthSettingsSchema,
} from "@shared/api-contract/schemas/disk-growth"

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS disk_growth_settings (
    id TEXT PRIMARY KEY,
    config_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
`

const ROW_ID = "default"

export const defaultDiskGrowthSettings = (): DiskGrowthSettings => ({
  minEntrySizeMb: DEFAULT_DISK_GROWTH_MIN_ENTRY_SIZE_MB,
})

export class DiskGrowthSettingsStore {
  private readonly db: DatabaseSync

  constructor(dbPath: string = SETTINGS_DATABASE_FILE) {
    mkdirSync(path.dirname(dbPath), { recursive: true })
    this.db = new DatabaseSync(dbPath, { timeout: 5000 })
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;")
    this.db.exec(SCHEMA)
  }

  close(): void {
    this.db.close()
  }

  getSettings(): DiskGrowthSettings {
    const row = this.db
      .prepare("SELECT config_json FROM disk_growth_settings WHERE id = ?")
      .get(ROW_ID) as { config_json: string } | undefined
    if (!row) return defaultDiskGrowthSettings()
    try {
      const parsed = DiskGrowthSettingsSchema.safeParse(
        JSON.parse(row.config_json)
      )
      return parsed.success ? parsed.data : defaultDiskGrowthSettings()
    } catch {
      return defaultDiskGrowthSettings()
    }
  }

  updateSettings(input: DiskGrowthSettings): DiskGrowthSettings {
    const validated = DiskGrowthSettingsSchema.parse(input)
    this.db
      .prepare(
        `INSERT INTO disk_growth_settings (id, config_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           config_json = excluded.config_json,
           updated_at = excluded.updated_at`
      )
      .run(ROW_ID, JSON.stringify(validated), Date.now())
    return validated
  }
}

let sharedSettingsStore: DiskGrowthSettingsStore | null = null

export const getDiskGrowthSettingsStore = (): DiskGrowthSettingsStore => {
  sharedSettingsStore ??= new DiskGrowthSettingsStore()
  return sharedSettingsStore
}

export const readDiskGrowthSettings = (
  dbPath: string = SETTINGS_DATABASE_FILE
): DiskGrowthSettings => {
  const store = new DiskGrowthSettingsStore(dbPath)
  try {
    return store.getSettings()
  } finally {
    store.close()
  }
}
