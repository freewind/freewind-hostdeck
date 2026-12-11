import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { SETTINGS_DATABASE_FILE } from "@server/env"
import {
  type BridgeConfig,
  BUILTIN_TOOLS,
  DEFAULT_INSTRUCTION_FILE_PATHS,
  DEFAULT_SKILLS_DIR,
  DEFAULT_TOOLS,
  type ToolSwitches,
  type UpstreamConfig,
} from "./config"

type ConfigRow = {
  id: number
  enabled: number
  token: string
  work_dir: string
  skills_dir: string
  instruction_files: number
  instruction_file_paths_json: string
  custom_instructions: string
  tools_json: string
  mcp_servers_json: string
  updated_at: number
}

export const generateBridgeToken = (): string =>
  randomBytes(24).toString("base64url")

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v)

const parseTools = (raw: unknown): ToolSwitches => {
  const out: ToolSwitches = { ...DEFAULT_TOOLS }
  if (!isRecord(raw)) return out
  for (const name of BUILTIN_TOOLS) {
    if (typeof raw[name] === "boolean") out[name] = raw[name]
  }
  return out
}

const parseMcpServers = (raw: unknown): Record<string, UpstreamConfig> => {
  const out: Record<string, UpstreamConfig> = {}
  if (!isRecord(raw)) return out
  for (const [name, value] of Object.entries(raw)) {
    if (!name.trim() || !isRecord(value)) continue
    const disabled =
      typeof value.disabled === "boolean" ? value.disabled : undefined
    if (typeof value.url === "string" && value.url.trim()) {
      const headers = isRecord(value.headers)
        ? Object.fromEntries(
            Object.entries(value.headers).filter(
              (e): e is [string, string] => typeof e[1] === "string"
            )
          )
        : undefined
      out[name] = {
        url: value.url.trim(),
        ...(headers && Object.keys(headers).length ? { headers } : {}),
        ...(disabled !== undefined ? { disabled } : {}),
      }
    } else if (typeof value.command === "string" && value.command.trim()) {
      const args = Array.isArray(value.args)
        ? value.args.filter((a): a is string => typeof a === "string")
        : undefined
      const env = isRecord(value.env)
        ? Object.fromEntries(
            Object.entries(value.env).filter(
              (e): e is [string, string] => typeof e[1] === "string"
            )
          )
        : undefined
      const cwd =
        typeof value.cwd === "string" && value.cwd.trim()
          ? value.cwd.trim()
          : undefined
      out[name] = {
        command: value.command.trim(),
        ...(args?.length ? { args } : {}),
        ...(env && Object.keys(env).length ? { env } : {}),
        ...(cwd ? { cwd } : {}),
        ...(disabled !== undefined ? { disabled } : {}),
      }
    }
  }
  return out
}

const parseStringArray = (raw: unknown): string[] =>
  Array.isArray(raw)
    ? raw.filter((v): v is string => typeof v === "string" && v.trim() !== "")
    : []

/** 若本机已有旧版 local-mcp-bridge-server 配置文件，首次初始化时自动导入。 */
const readLegacyBridgeConfig = (): Partial<BridgeConfig> | null => {
  const configPath = path.join(
    process.env.XDG_CONFIG_HOME || path.join(homedir(), ".config"),
    "local-mcp-bridge-server",
    "config.json"
  )
  if (!existsSync(configPath)) return null
  try {
    const raw = JSON.parse(readFileSync(configPath, "utf8")) as unknown
    if (!isRecord(raw)) return null
    return {
      token:
        typeof raw.token === "string" && raw.token.trim()
          ? raw.token.trim()
          : undefined,
      skillsDir:
        typeof raw.skillsDir === "string" && raw.skillsDir.trim()
          ? raw.skillsDir.trim()
          : undefined,
      tools: parseTools(raw.tools),
      mcpServers: parseMcpServers(raw.mcpServers),
    }
  } catch {
    return null
  }
}

const parseJson = <T>(text: string, fallback: T): T => {
  try {
    return JSON.parse(text) as T
  } catch {
    return fallback
  }
}

const rowToConfig = (row: ConfigRow): BridgeConfig => ({
  enabled: row.enabled !== 0,
  token: row.token,
  workDir: row.work_dir,
  skillsDir: row.skills_dir,
  instructionFiles: row.instruction_files !== 0,
  instructionFilePaths: parseStringArray(
    parseJson(row.instruction_file_paths_json, [])
  ),
  customInstructions: row.custom_instructions ?? "",
  tools: parseTools(parseJson(row.tools_json, {})),
  mcpServers: parseMcpServers(parseJson(row.mcp_servers_json, {})),
  updatedAt: row.updated_at,
})

export class McpBridgeStore {
  private readonly db: DatabaseSync
  private readonly defaultWorkDir: string

  constructor(
    dbFile: string = SETTINGS_DATABASE_FILE,
    opts: { importLegacy?: boolean; defaultWorkDir?: string } = {}
  ) {
    mkdirSync(path.dirname(dbFile), { recursive: true })
    this.db = new DatabaseSync(dbFile)
    this.db.exec("PRAGMA busy_timeout = 5000;")
    this.defaultWorkDir = opts.defaultWorkDir ?? homedir()
    this.migrate()
    this.ensureRow(opts.importLegacy !== false)
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS mcp_bridge_config (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        enabled INTEGER NOT NULL,
        token TEXT NOT NULL,
        work_dir TEXT NOT NULL,
        skills_dir TEXT NOT NULL,
        instruction_files INTEGER NOT NULL,
        instruction_file_paths_json TEXT NOT NULL DEFAULT '[]',
        custom_instructions TEXT NOT NULL DEFAULT '',
        tools_json TEXT NOT NULL,
        mcp_servers_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `)
    const cols = this.db
      .prepare("PRAGMA table_info(mcp_bridge_config)")
      .all() as { name: string }[]
    if (!cols.some((c) => c.name === "instruction_file_paths_json")) {
      this.db.exec(
        "ALTER TABLE mcp_bridge_config ADD COLUMN instruction_file_paths_json TEXT NOT NULL DEFAULT '[]';"
      )
    }
    if (!cols.some((c) => c.name === "custom_instructions")) {
      this.db.exec(
        "ALTER TABLE mcp_bridge_config ADD COLUMN custom_instructions TEXT NOT NULL DEFAULT '';"
      )
    }
  }

  private ensureRow(importLegacy: boolean): void {
    const existing = this.db
      .prepare("SELECT id FROM mcp_bridge_config WHERE id = 1")
      .get()
    if (existing) return

    const legacy = importLegacy ? readLegacyBridgeConfig() : null
    const initial: BridgeConfig = {
      enabled: true,
      token: legacy?.token ?? generateBridgeToken(),
      workDir: this.defaultWorkDir,
      skillsDir: legacy?.skillsDir ?? DEFAULT_SKILLS_DIR,
      instructionFiles: true,
      instructionFilePaths: [...DEFAULT_INSTRUCTION_FILE_PATHS],
      customInstructions: "",
      tools: legacy?.tools ?? { ...DEFAULT_TOOLS },
      mcpServers: legacy?.mcpServers ?? {},
      updatedAt: Date.now(),
    }
    this.saveConfig(initial)
  }

  getConfig(): BridgeConfig {
    const row = this.db
      .prepare("SELECT * FROM mcp_bridge_config WHERE id = 1")
      .get() as ConfigRow | undefined
    if (!row) {
      this.ensureRow(false)
      return this.getConfig()
    }
    return rowToConfig(row)
  }

  saveConfig(config: BridgeConfig): BridgeConfig {
    const next: BridgeConfig = {
      ...config,
      updatedAt: Date.now(),
    }
    this.db
      .prepare(
        `
        INSERT INTO mcp_bridge_config (
          id, enabled, token, work_dir, skills_dir, instruction_files,
          instruction_file_paths_json, custom_instructions, tools_json, mcp_servers_json, updated_at
        ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          enabled = excluded.enabled,
          token = excluded.token,
          work_dir = excluded.work_dir,
          skills_dir = excluded.skills_dir,
          instruction_files = excluded.instruction_files,
          instruction_file_paths_json = excluded.instruction_file_paths_json,
          custom_instructions = excluded.custom_instructions,
          tools_json = excluded.tools_json,
          mcp_servers_json = excluded.mcp_servers_json,
          updated_at = excluded.updated_at
        `
      )
      .run(
        next.enabled ? 1 : 0,
        next.token,
        next.workDir,
        next.skillsDir,
        next.instructionFiles ? 1 : 0,
        JSON.stringify(next.instructionFilePaths),
        next.customInstructions,
        JSON.stringify(next.tools),
        JSON.stringify(next.mcpServers),
        next.updatedAt
      )
    return next
  }

  close(): void {
    this.db.close()
  }
}

let singletonStore: McpBridgeStore | null = null

export const getMcpBridgeStore = (): McpBridgeStore => {
  singletonStore ??= new McpBridgeStore()
  return singletonStore
}
