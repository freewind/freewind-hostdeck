/**
 * AI 助手模块持久化与 SQLite Schema 契约（SSOT）。
 *
 * 约定：
 * - 两张表存入 SETTINGS_DATABASE_FILE（单库），初始化开启 WAL 与 synchronous=NORMAL。
 * - ai_assistant_settings（id=1）独立于 Pi 全局 settings.json 与 ai_topic_settings。
 * - 进程重启时，将残留 status='running' 的会话统一置为 'unknown'，绝不冒充仍在执行。
 * - 写路径插入前自动清理超过 30 天且非 running 的过期会话。
 */

export type UnixMillis = number

export const AI_ASSISTANT_TABLES = {
  settings: "ai_assistant_settings",
  session: "ai_assistant_session",
} as const

export const AI_ASSISTANT_LIMITS = {
  /** 单次提问 prompt 最大字符数。 */
  promptMax: 10_000,
  /** 系统提示词最大字符数。 */
  systemPromptMax: 8000,
  /** providerId / modelId 最大字符数。 */
  modelIdentifierMax: 256,
  /** 单个工具名最大字符数。 */
  toolNameMax: 64,
  /** 会话列表最多返回条数。 */
  sessionListLimit: 50,
  /** 非运行态会话保留时长（30 天，毫秒）。 */
  sessionRetentionMs: 30 * 24 * 60 * 60 * 1000,
  /** 内存 AgentSession 空闲回收时长（30 分钟，毫秒）。 */
  sessionIdleMs: 30 * 60 * 1000,
  /** 每次执行保留的最大重放事件条数。 */
  executionEventLimit: 2000,
  /** 已结束执行在内存中的保留时间窗（10 分钟，毫秒）。 */
  executionRetentionMs: 10 * 60 * 1000,
  /** 页面上下文快照总字符上限。 */
  contextMaxChars: 4000,
  /** 页面上下文快照每个列表最多保留条目数。 */
  contextMaxItemsPerList: 10,
  /** call_computer_manager_api 请求体字节上限（256KiB）。 */
  toolRequestBodyMaxBytes: 256 * 1024,
  /** call_computer_manager_api 响应体截断上限（64KiB）。 */
  toolResponseBodyMaxBytes: 64 * 1024,
  /** call_computer_manager_api 单次调用超时（毫秒）。 */
  toolRequestTimeoutMs: 60_000,
  /** 工具卡片展示正文字符上限。 */
  toolSummaryMaxChars: 600,
} as const

export const AI_ASSISTANT_TOOL_NAME = "call_computer_manager_api" as const

export const AI_ASSISTANT_DEFAULT_TOOLS = [
  "read",
  "bash",
  "write",
  "edit",
  "grep",
  "ls",
] as const

export const AI_ASSISTANT_THINKING_LEVELS = [
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const

export const AI_ASSISTANT_FORBIDDEN_API_PREFIXES = [
  "/api/ai-assistant/",
  "/api/auth/",
] as const

export type DbAiAssistantSettingsRow = {
  readonly id: 1
  /** 按键序稳定序列化的 JSON 字符串（AiAssistantSettings）。 */
  readonly settings: string
  /** settings 文本的 64 位小写 hex SHA-256 摘要，用作乐观锁签名。 */
  readonly signature: string
  readonly updated_at: UnixMillis
}

export type DbAiAssistantSessionRow = {
  readonly id: string
  /** 建会话时固化的 AiAssistantSettingsResponse 快照 JSON。 */
  readonly settings_snapshot: string
  /** `{ role: "user" | "assistant", text: string }[]` 序列化 JSON。 */
  readonly messages: string
  readonly status: "idle" | "running" | "done" | "unknown"
  /** 最近一次运行的幂等请求标识。 */
  readonly request_id: string | null
  readonly created_at: UnixMillis
  readonly updated_at: UnixMillis
}

export const AI_ASSISTANT_DB_DDL = [
  "PRAGMA journal_mode = WAL;",
  "PRAGMA synchronous = NORMAL;",
  `CREATE TABLE IF NOT EXISTS ${AI_ASSISTANT_TABLES.settings} (
    id INTEGER PRIMARY KEY CHECK(id=1),
    settings TEXT NOT NULL,
    signature TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS ${AI_ASSISTANT_TABLES.session} (
    id TEXT PRIMARY KEY,
    settings_snapshot TEXT NOT NULL,
    messages TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'idle',
    request_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_assistant_session_request ON ${AI_ASSISTANT_TABLES.session} (request_id) WHERE request_id IS NOT NULL;`,
] as const

export const AI_ASSISTANT_LEGACY_MIGRATION_SQL =
  "ALTER TABLE ai_assistant_session ADD COLUMN request_id TEXT" as const

export const AI_ASSISTANT_STARTUP_RECOVERY_SQL =
  "UPDATE ai_assistant_session SET status='unknown', updated_at=? WHERE status='running'" as const

export const AI_ASSISTANT_RETENTION_DELETE_SQL =
  "DELETE FROM ai_assistant_session WHERE updated_at < ? AND status <> 'running'" as const
