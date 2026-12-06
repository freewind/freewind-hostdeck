/**
 * AI 话题模块持久化与 SQLite Schema 契约（SSOT）。
 *
 * 约定：
 * - 所有表存入 SETTINGS_DATABASE_FILE（单库），初始化开启 WAL 与 synchronous=NORMAL。
 * - 话题设置（ai_topic_settings）与 AI 助手设置（ai_assistant_settings）严格分表隔离。
 * - 进程重启时，将残留 status='running' 的话题统一置为 'unknown'，绝不冒充仍在执行。
 * - 未读数（unreadCount）与可用线程数（threadCount）均为派生值，不落库。
 */

export type UnixMillis = number

export const AI_TOPIC_TABLES = {
  settings: "ai_topic_settings",
  topic: "ai_topic",
  thread: "ai_topic_thread",
  message: "ai_topic_message",
} as const

export const AI_TOPIC_LIMITS = {
  /** 话题与线程标题最大字符数。 */
  titleMax: 200,
  /** 单条消息正文最大字符数。 */
  bodyMax: 20_000,
  /** 单次提问 prompt 最大字符数。 */
  promptMax: 10_000,
  /** 系统提示词最大字符数。 */
  systemPromptMax: 8000,
  /** 单个话题允许的线程上限（含已归档）。 */
  threadLimit: 300,
  /** 单次拉取线程消息上限。 */
  messageLimit: 500,
  /** 话题列表单次最多返回条数。 */
  topicListLimit: 100,
  /** 单个话题会话上下文（Pi JSONL entries）字节上限（16MiB）。 */
  entriesMaxBytes: 16 * 1024 * 1024,
  /** 执行期间前端轮询话题与消息的间隔（毫秒）。 */
  refreshIntervalMs: 2500,
} as const

export const AI_TOPIC_DEFAULT_THREAD_TITLE = "默认线程" as const

/** 话题 Agent 仅开放只读内置工具，避免对话中顺手修改文件。 */
export const AI_TOPIC_BUILTIN_TOOLS = ["read", "grep", "ls"] as const

/** 话题专属的 5 个线程管理工具（不含删除，删除只能由用户在界面二次确认）。 */
export const AI_TOPIC_TOOL_NAMES = [
  "create_thread",
  "reply_thread",
  "rename_thread",
  "archive_thread",
  "list_threads",
] as const

export type AiTopicToolName = (typeof AI_TOPIC_TOOL_NAMES)[number]

export type DbAiTopicSettingsRow = {
  readonly id: 1
  /** 按键序稳定序列化的 JSON 字符串（AiTopicSettings）。 */
  readonly settings: string
  /** settings 文本的 64 位小写 hex SHA-256 摘要，用作乐观锁签名。 */
  readonly signature: string
  readonly updated_at: UnixMillis
}

export type DbAiTopicRow = {
  readonly id: string
  readonly title: string
  readonly status: "idle" | "running" | "done" | "unknown"
  /** 最近一次建会话时使用的设置快照 JSON。 */
  readonly settings_snapshot: string
  /** Pi AgentSession 序列化后的完整 JSONL 上下文。 */
  readonly entries: string
  /** 在途执行的幂等请求标识；结束时清回 null。 */
  readonly request_id: string | null
  readonly created_at: UnixMillis
  readonly updated_at: UnixMillis
}

export type DbAiTopicThreadRow = {
  readonly id: string
  readonly topic_id: string
  readonly title: string
  /** null 表示未归档；归档后仍可读历史，但禁止提问。 */
  readonly archived_at: UnixMillis | null
  readonly created_by: "user" | "agent"
  /** 用户已读到的话题内消息序号；仅统计 role='agent' 且 seq > last_read_seq 的未读数。 */
  readonly last_read_seq: number
  /** 话题内排序位置（从 0 递增）。 */
  readonly position: number
  readonly created_at: UnixMillis
  readonly updated_at: UnixMillis
}

export type DbAiTopicMessageRow = {
  readonly id: string
  readonly topic_id: string
  readonly thread_id: string
  readonly role: "user" | "agent"
  readonly body: string
  /** 话题内严格单调递增序号（从 1 开始），用于排序与未读判断。 */
  readonly seq: number
  /** 可选幂等请求标识；同一标识不会落两条用户消息。 */
  readonly request_id: string | null
  readonly created_at: UnixMillis
}

export const AI_TOPIC_DB_DDL = [
  "PRAGMA journal_mode = WAL;",
  "PRAGMA synchronous = NORMAL;",
  `CREATE TABLE IF NOT EXISTS ${AI_TOPIC_TABLES.settings} (
    id INTEGER PRIMARY KEY CHECK(id=1),
    settings TEXT NOT NULL,
    signature TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS ${AI_TOPIC_TABLES.topic} (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'idle',
    settings_snapshot TEXT NOT NULL DEFAULT '{}',
    entries TEXT NOT NULL DEFAULT '',
    request_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS ${AI_TOPIC_TABLES.thread} (
    id TEXT PRIMARY KEY,
    topic_id TEXT NOT NULL,
    title TEXT NOT NULL,
    archived_at INTEGER,
    created_by TEXT NOT NULL,
    last_read_seq INTEGER NOT NULL DEFAULT 0,
    position INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS ${AI_TOPIC_TABLES.message} (
    id TEXT PRIMARY KEY,
    topic_id TEXT NOT NULL,
    thread_id TEXT NOT NULL,
    role TEXT NOT NULL,
    body TEXT NOT NULL,
    seq INTEGER NOT NULL,
    request_id TEXT,
    created_at INTEGER NOT NULL
  );`,
  `CREATE INDEX IF NOT EXISTS idx_ai_topic_thread_topic ON ${AI_TOPIC_TABLES.thread} (topic_id, position, id);`,
  `CREATE INDEX IF NOT EXISTS idx_ai_topic_message_thread ON ${AI_TOPIC_TABLES.message} (thread_id, seq);`,
  `CREATE INDEX IF NOT EXISTS idx_ai_topic_message_topic ON ${AI_TOPIC_TABLES.message} (topic_id, seq);`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_topic_message_request ON ${AI_TOPIC_TABLES.message} (request_id) WHERE request_id IS NOT NULL;`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_topic_request ON ${AI_TOPIC_TABLES.topic} (request_id) WHERE request_id IS NOT NULL;`,
] as const

export const AI_TOPIC_STARTUP_RECOVERY_SQL =
  "UPDATE ai_topic SET status='unknown', updated_at=? WHERE status='running'" as const
