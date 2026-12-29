import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { SETTINGS_DATABASE_FILE } from "@server/env"
import type {
  NapcatSettings,
  NapcatSettingsUpdateBody,
} from "@shared/api-contract"

const DEFAULT_BASE_URL = "http://127.0.0.1:3000"
const DEFAULT_WS_URL = "ws://127.0.0.1:3001"

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS napcat_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
`

type DiscoveredOnebotConfig = {
  baseUrl: string
  wsUrl: string
  accessToken: string
}

type RawHttpServer = {
  enable?: boolean
  host?: string
  port?: number
  token?: string
}

type RawOnebotConfig = {
  network?: {
    httpServers?: RawHttpServer[]
    websocketServers?: RawHttpServer[]
  }
}

type RawWebUiConfig = {
  host?: string
  prefix?: string
  port?: number
  token?: string
}

export type NapcatRuntimeInfo = {
  instanceDir: string | null
  webUiUrl: string | null
}

const resolveLocalHost = (rawHost: string | undefined): string => {
  const trimmed = rawHost?.trim()
  return !trimmed || trimmed === "0.0.0.0" || trimmed === "::"
    ? "127.0.0.1"
    : trimmed
}

const buildWebUiUrl = (raw: RawWebUiConfig): string | null => {
  if (typeof raw.port !== "number") return null
  const host = resolveLocalHost(raw.host)
  const rawPrefix = raw.prefix?.trim() ?? ""
  const normalizedPrefix = rawPrefix
    ? `/${rawPrefix.replace(/^\/+|\/+$/g, "")}`
    : ""
  const token = raw.token?.trim()
  const query = token ? `?token=${encodeURIComponent(token)}` : ""
  return `http://${host}:${raw.port}${normalizedPrefix}/webui${query}`
}

export const discoverLocalNapcatRuntimeInfo = (
  instancesRoot: string = path.join(os.homedir(), "napcat", "instances")
): NapcatRuntimeInfo => {
  if (!existsSync(instancesRoot)) {
    return { instanceDir: null, webUiUrl: null }
  }
  let entries: string[] = []
  try {
    entries = readdirSync(instancesRoot).sort()
  } catch {
    return { instanceDir: null, webUiUrl: null }
  }
  for (const entry of entries) {
    const instanceDir = path.join(instancesRoot, entry)
    const cfgDir = path.join(instanceDir, "config")
    if (!existsSync(cfgDir)) continue
    let webUiUrl: string | null = null
    const webUiFile = path.join(cfgDir, "webui.json")
    if (existsSync(webUiFile)) {
      try {
        const parsed = JSON.parse(
          readFileSync(webUiFile, "utf8")
        ) as RawWebUiConfig
        webUiUrl = buildWebUiUrl(parsed)
      } catch {
        // 忽略损坏的 webui.json，仍返回已定位的实例目录。
      }
    }
    return { instanceDir, webUiUrl }
  }
  return { instanceDir: null, webUiUrl: null }
}

export const discoverLocalNapcatConfig = (
  instancesRoot: string = path.join(os.homedir(), "napcat", "instances")
): DiscoveredOnebotConfig | null => {
  if (!existsSync(instancesRoot)) return null
  let entries: string[] = []
  try {
    entries = readdirSync(instancesRoot).sort()
  } catch {
    return null
  }
  for (const entry of entries) {
    const cfgDir = path.join(instancesRoot, entry, "config")
    if (!existsSync(cfgDir)) continue
    let files: string[] = []
    try {
      files = readdirSync(cfgDir)
        .filter(
          (name) => name.startsWith("onebot11_") && name.endsWith(".json")
        )
        .sort()
    } catch {
      continue
    }
    for (const file of files) {
      try {
        const parsed = JSON.parse(
          readFileSync(path.join(cfgDir, file), "utf8")
        ) as RawOnebotConfig
        const httpServer = parsed.network?.httpServers?.find(
          (item) => item.enable === true && typeof item.port === "number"
        )
        const wsServer = parsed.network?.websocketServers?.find(
          (item) => item.enable === true && typeof item.port === "number"
        )
        if (!httpServer?.port && !wsServer?.port) continue
        return {
          baseUrl: httpServer?.port
            ? `http://${resolveLocalHost(httpServer.host)}:${httpServer.port}`
            : DEFAULT_BASE_URL,
          wsUrl: wsServer?.port
            ? `ws://${resolveLocalHost(wsServer.host)}:${wsServer.port}`
            : "",
          accessToken:
            httpServer?.token?.trim() || wsServer?.token?.trim() || "",
        }
      } catch {
        // 忽略损坏的配置文件，继续探测其他实例。
      }
    }
  }
  return null
}

const normalizeBaseUrl = (value: string): string =>
  value.trim().replace(/\/+$/, "")

export class NapcatStore {
  private readonly db: DatabaseSync
  private readonly instancesRoot: string

  constructor(
    dbFile: string = SETTINGS_DATABASE_FILE,
    instancesRoot: string = path.join(os.homedir(), "napcat", "instances")
  ) {
    mkdirSync(path.dirname(dbFile), { recursive: true })
    this.instancesRoot = instancesRoot
    this.db = new DatabaseSync(dbFile, { timeout: 5000 })
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;")
    this.db.exec(SCHEMA)
  }

  private getValue(key: string): string | null {
    const row = this.db
      .prepare("SELECT value FROM napcat_settings WHERE key = ?")
      .get(key) as { value: string } | undefined
    return row ? row.value : null
  }

  getSettings(): NapcatSettings {
    const savedUrl = this.getValue("base_url")
    const savedWsUrl = this.getValue("ws_url")
    const savedToken = this.getValue("access_token")
    const aiProviderId = this.getValue("ai_provider_id") ?? ""
    const aiModelId = this.getValue("ai_model_id") ?? ""
    const aiThinkingLevel = this.getValue("ai_thinking_level") ?? ""
    const aiSystemPrompt = this.getValue("ai_system_prompt") ?? ""
    const autoReplyPrivate = this.getValue("auto_reply_private") === "1"
    const autoReplyGroup = this.getValue("auto_reply_group") === "1"
    const discovered = discoverLocalNapcatConfig(this.instancesRoot)
    if (savedUrl !== null) {
      return {
        baseUrl: normalizeBaseUrl(savedUrl),
        wsUrl:
          savedWsUrl !== null
            ? normalizeBaseUrl(savedWsUrl)
            : (discovered?.wsUrl ?? ""),
        accessToken: savedToken ?? "",
        source: "database",
        aiProviderId,
        aiModelId,
        aiThinkingLevel,
        aiSystemPrompt,
        autoReplyPrivate,
        autoReplyGroup,
      }
    }
    if (discovered) {
      return {
        baseUrl: discovered.baseUrl,
        wsUrl: discovered.wsUrl,
        accessToken: discovered.accessToken,
        source: "auto-discovered",
        aiProviderId,
        aiModelId,
        aiThinkingLevel,
        aiSystemPrompt,
        autoReplyPrivate,
        autoReplyGroup,
      }
    }
    return {
      baseUrl: DEFAULT_BASE_URL,
      wsUrl: DEFAULT_WS_URL,
      accessToken: "",
      source: "default",
      aiProviderId,
      aiModelId,
      aiThinkingLevel,
      aiSystemPrompt,
      autoReplyPrivate,
      autoReplyGroup,
    }
  }

  updateSettings(body: NapcatSettingsUpdateBody): NapcatSettings {
    const now = Date.now()
    const normalizedUrl = normalizeBaseUrl(body.baseUrl)
    const normalizedWsUrl = normalizeBaseUrl(body.wsUrl)
    const stmt = this.db.prepare(
      `INSERT INTO napcat_settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
    this.db.exec("BEGIN IMMEDIATE")
    try {
      stmt.run("base_url", normalizedUrl, now)
      stmt.run("ws_url", normalizedWsUrl, now)
      stmt.run("access_token", body.accessToken.trim(), now)
      stmt.run("ai_provider_id", body.aiProviderId.trim(), now)
      stmt.run("ai_model_id", body.aiModelId.trim(), now)
      stmt.run("ai_thinking_level", body.aiThinkingLevel.trim(), now)
      stmt.run("ai_system_prompt", body.aiSystemPrompt.trim(), now)
      stmt.run("auto_reply_private", body.autoReplyPrivate ? "1" : "0", now)
      stmt.run("auto_reply_group", body.autoReplyGroup ? "1" : "0", now)
      this.db.exec("COMMIT")
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
    return this.getSettings()
  }

  getRuntimeInfo(): NapcatRuntimeInfo {
    return discoverLocalNapcatRuntimeInfo(this.instancesRoot)
  }

  close(): void {
    this.db.close()
  }
}

let sharedStore: NapcatStore | null = null

export const getNapcatStore = (): NapcatStore => {
  sharedStore ??= new NapcatStore(SETTINGS_DATABASE_FILE)
  return sharedStore
}
