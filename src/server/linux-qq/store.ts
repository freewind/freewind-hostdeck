import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { SETTINGS_DATABASE_FILE } from "@server/env"
import type { LinuxQqMetaUpdateBody } from "@shared/api-contract"

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS linux_qq_instances (
    name TEXT PRIMARY KEY,
    display_name TEXT NOT NULL DEFAULT '',
    ai_persona_id TEXT NOT NULL DEFAULT '',
    ai_provider_id TEXT NOT NULL DEFAULT '',
    ai_model_id TEXT NOT NULL DEFAULT '',
    ai_thinking_level TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL
  );
`

export type LinuxQqMetaRecord = {
  name: string
  displayName: string
  aiPersonaId: string
  aiProviderId: string
  aiModelId: string
  aiThinkingLevel: string
  notes: string
  updatedAt: number
}

const EMPTY_META = (name: string): LinuxQqMetaRecord => ({
  name,
  displayName: "",
  aiPersonaId: "",
  aiProviderId: "",
  aiModelId: "",
  aiThinkingLevel: "",
  notes: "",
  updatedAt: 0,
})

type RawRow = {
  name: string
  display_name: string
  ai_persona_id: string
  ai_provider_id: string
  ai_model_id: string
  ai_thinking_level: string
  notes: string
  updated_at: number
}

const toRecord = (row: RawRow): LinuxQqMetaRecord => ({
  name: row.name,
  displayName: row.display_name,
  aiPersonaId: row.ai_persona_id,
  aiProviderId: row.ai_provider_id,
  aiModelId: row.ai_model_id,
  aiThinkingLevel: row.ai_thinking_level,
  notes: row.notes,
  updatedAt: row.updated_at,
})

export class LinuxQqStore {
  private readonly db: DatabaseSync

  constructor(dbFile: string = SETTINGS_DATABASE_FILE) {
    mkdirSync(path.dirname(dbFile), { recursive: true })
    this.db = new DatabaseSync(dbFile, { timeout: 5000 })
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;")
    this.db.exec(SCHEMA)
  }

  getAllMeta(): Map<string, LinuxQqMetaRecord> {
    const rows = this.db
      .prepare("SELECT * FROM linux_qq_instances")
      .all() as RawRow[]
    const map = new Map<string, LinuxQqMetaRecord>()
    for (const row of rows) {
      map.set(row.name, toRecord(row))
    }
    return map
  }

  getMeta(name: string): LinuxQqMetaRecord {
    const row = this.db
      .prepare("SELECT * FROM linux_qq_instances WHERE name = ?")
      .get(name) as RawRow | undefined
    return row ? toRecord(row) : EMPTY_META(name)
  }

  upsertMeta(name: string, input: LinuxQqMetaUpdateBody): LinuxQqMetaRecord {
    const now = Date.now()
    this.db
      .prepare(
        `INSERT INTO linux_qq_instances (
           name, display_name, ai_persona_id, ai_provider_id,
           ai_model_id, ai_thinking_level, notes, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(name) DO UPDATE SET
           display_name = excluded.display_name,
           ai_persona_id = excluded.ai_persona_id,
           ai_provider_id = excluded.ai_provider_id,
           ai_model_id = excluded.ai_model_id,
           ai_thinking_level = excluded.ai_thinking_level,
           notes = excluded.notes,
           updated_at = excluded.updated_at`
      )
      .run(
        name,
        input.displayName.trim(),
        input.aiPersonaId.trim(),
        input.aiProviderId.trim(),
        input.aiModelId.trim(),
        input.aiThinkingLevel.trim(),
        input.notes.trim(),
        now
      )
    return this.getMeta(name)
  }

  deleteMeta(name: string): void {
    this.db.prepare("DELETE FROM linux_qq_instances WHERE name = ?").run(name)
  }
}

let singleton: LinuxQqStore | null = null

export const getLinuxQqStore = (): LinuxQqStore => {
  if (!singleton) singleton = new LinuxQqStore()
  return singleton
}
