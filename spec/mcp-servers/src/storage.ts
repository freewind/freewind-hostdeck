/**
 * MCP Servers 模块持久化契约：SQLite 表结构、迁移补列与容量/时限边界（SSOT）。
 *
 * 事实依据：
 * - `src/server/env.ts`
 * - `src/server/mcp-servers/limits.ts`
 * - `src/server/mcp-servers/store.ts`
 */

export const MCP_DATABASE_ENV = {
  settingsDbEnv: "COMPUTER_MANAGER_SETTINGS_DB_FILE",
  legacySettingsDbEnv: "MAC_MANAGER_SETTINGS_DB_FILE",
  defaultRelativePath: "data/settings.sqlite3",
} as const

export const MCP_LIMITS = {
  /** 连接（initialize + 拉能力）与单次调用超时 */
  connectTimeoutMs: 20_000,
  requestTimeoutMs: 60_000,
  defaultTimeoutSeconds: 60,
  minTimeoutSeconds: 1,
  maxTimeoutSeconds: 3600,
  closeTimeoutMs: 2_000,
  /** 单条 JSON-RPC 消息与 stderr 采集上限 */
  maxMessageBytes: 8 * 1024 * 1024,
  maxStderrBytes: 16 * 1024,
  logLines: 60,
  /** 内容归一化与落库上限 */
  maxTextBytes: 128 * 1024,
  maxImageBytes: 2 * 1024 * 1024,
  maxContentBlocks: 32,
  maxRecordBytes: 512 * 1024,
  /** 调用记录保留与分页查询上限 */
  callsKeepPerServer: 200,
  callsDefaultLimit: 50,
  callsMaxLimit: 200,
  /** 能力清单上限 */
  maxTools: 500,
  maxResources: 500,
  maxResourceTemplates: 200,
  maxPrompts: 200,
  maxSchemaProperties: 64,
  maxDescriptionChars: 2000,
  maxEnumOptions: 50,
  /** 配置字段长度与数量上限 */
  nameMaxLength: 60,
  descriptionMaxLength: 300,
  commandMaxLength: 1024,
  argMaxLength: 4096,
  argsMaxCount: 64,
  cwdMaxLength: 1024,
  kvKeyMaxLength: 256,
  kvValueMaxLength: 4096,
  kvMaxCount: 64,
  urlMaxLength: 2048,
  tagMaxLength: 40,
  tagsMaxCount: 12,
} as const

export const MCP_CLIENT_IDENTITY = {
  name: "freewind-computer-manager",
  version: "0.0.1",
} as const

/** 设置库 `settings.sqlite3` 中 `mcp_server` 与 `mcp_call` 表 DDL。 */
export const MCP_SERVER_TABLE_DDL = `
CREATE TABLE IF NOT EXISTS mcp_server (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL,
  transport TEXT NOT NULL,
  command TEXT NOT NULL,
  args_json TEXT NOT NULL,
  cwd TEXT,
  env_json TEXT NOT NULL,
  url TEXT NOT NULL,
  headers_json TEXT NOT NULL,
  enabled INTEGER NOT NULL,
  tags_json TEXT NOT NULL,
  timeout_seconds INTEGER,
  capabilities_json TEXT,
  capabilities_fetched_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
`.trim()

export const MCP_CALL_TABLE_DDL = `
CREATE TABLE IF NOT EXISTS mcp_call (
  id TEXT PRIMARY KEY,
  server_id TEXT NOT NULL,
  server_name TEXT NOT NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  request_json TEXT NOT NULL,
  content_json TEXT NOT NULL,
  error TEXT
);
CREATE INDEX IF NOT EXISTS idx_mcp_call_server ON mcp_call (server_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_mcp_call_started ON mcp_call (started_at DESC);
`.trim()

export const MCP_STORAGE_POLICY = {
  pragmas: ["PRAGMA journal_mode = WAL", "PRAGMA synchronous = NORMAL"],
  migrations: [
    {
      table: "mcp_server",
      column: "timeout_seconds",
      definition: "INTEGER",
      meaning: "NULL 表示沿用默认 60 秒",
    },
  ],
  deleteTransaction:
    "BEGIN IMMEDIATE -> DELETE mcp_call -> DELETE mcp_server -> COMMIT",
  clearCapabilitiesOnTargetChange: true,
  fallbackOnCorruptJsonColumn: true,
} as const
