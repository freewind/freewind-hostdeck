import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { logduck } from "@server/common/logduck/client"
import { PublicOperationError } from "@server/common/public-error"
import { SETTINGS_DATABASE_FILE } from "@server/env"
import type { ServerConfigSettings } from "@shared/api-contract"
import { ServerConfigSettingsSchema } from "@shared/api-contract/schemas/server-config"
import { ALWAYS_ENABLED_FEATURES, FEATURE_KEYS } from "@shared/features"

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS server_feature_config (
    id TEXT PRIMARY KEY,
    config_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
`

const LOCAL_ROW_ID = "local"

export const defaultServerConfig = (): ServerConfigSettings =>
  ServerConfigSettingsSchema.parse({})

const normalizeServerConfig = (
  input: ServerConfigSettings
): ServerConfigSettings => {
  const alwaysEnabled = new Set<string>(ALWAYS_ENABLED_FEATURES)
  const disabledFeatures = [...new Set(input.disabledFeatures)].filter(
    (key) => !alwaysEnabled.has(key)
  )
  return {
    ...input,
    disabledFeatures,
  }
}

export class ServerConfigStore {
  private readonly db: DatabaseSync

  constructor(dbPath: string = SETTINGS_DATABASE_FILE) {
    mkdirSync(path.dirname(dbPath), { recursive: true })
    this.db = new DatabaseSync(dbPath)
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;")
    this.db.exec(SCHEMA)
  }

  close(): void {
    this.db.close()
  }

  getConfig(): ServerConfigSettings {
    const row = this.db
      .prepare("SELECT config_json FROM server_feature_config WHERE id = ?")
      .get(LOCAL_ROW_ID) as { config_json: string } | undefined
    if (!row) return defaultServerConfig()
    try {
      const raw = JSON.parse(row.config_json) as Record<string, unknown>
      if (Array.isArray(raw.disabledFeatures)) {
        const validKeys = new Set<string>(FEATURE_KEYS)
        const legacy = new Set(
          raw.disabledFeatures.filter((k): k is string => typeof k === "string")
        )
        const cleaned = [...legacy].filter((k) => validKeys.has(k))
        if (
          legacy.has("photos") &&
          legacy.has("videos") &&
          legacy.has("music") &&
          !cleaned.includes("media")
        ) {
          cleaned.push("media")
        }
        raw.disabledFeatures = cleaned
      }
      const parsed = ServerConfigSettingsSchema.safeParse(raw)
      if (!parsed.success) {
        logduck.error(
          `设置库里的功能配置不符合契约（${parsed.error.issues.length} 项错误）`,
          { tag: "server-config" }
        )
        throw new PublicOperationError(
          500,
          "设置库里的功能配置数据已损坏，无法解析"
        )
      }
      return normalizeServerConfig(parsed.data)
    } catch (error) {
      if (error instanceof PublicOperationError) throw error
      const detail = error instanceof Error ? error.message : String(error)
      logduck.error(`读取设置库功能配置失败：${detail}`, {
        tag: "server-config",
      })
      throw new PublicOperationError(500, `读取设置库功能配置失败（${detail}）`)
    }
  }

  updateConfig(input: ServerConfigSettings): ServerConfigSettings {
    const normalized = normalizeServerConfig(
      ServerConfigSettingsSchema.parse(input)
    )
    const now = Date.now()
    this.db
      .prepare(
        `INSERT INTO server_feature_config (id, config_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           config_json = excluded.config_json,
           updated_at = excluded.updated_at`
      )
      .run(LOCAL_ROW_ID, JSON.stringify(normalized), now)
    return normalized
  }
}

let sharedServerConfigStore: ServerConfigStore | null = null

export const getServerConfigStore = (): ServerConfigStore => {
  sharedServerConfigStore ??= new ServerConfigStore()
  return sharedServerConfigStore
}
