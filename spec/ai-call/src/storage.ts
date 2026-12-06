/**
 * AI 通话模块持久化与 SQLite Schema 契约（SSOT）。
 *
 * 约定：
 * - 三张表统一存入 SETTINGS_DATABASE_FILE（单库），初始化开启 WAL 与 synchronous=NORMAL。
 * - ai_call_session 显式检查并迁移旧库缺失的 persona_id 列。
 * - 进程重启时，将残留 status='running' 的会话统一置为 'unknown'，绝不冒充仍在执行。
 * - 录音样本落盘到 DATA_DIR/ai-call-audio/（不入库），最多保留最近 200 段 .wav + .json。
 */

export type UnixMillis = number

export const AI_CALL_TABLES = {
  persona: "ai_call_persona",
  session: "ai_call_session",
  message: "ai_call_message",
} as const

export const AI_CALL_LIMITS = {
  /** 通话标题最大字符数。 */
  titleMax: 200,
  /** 单条消息正文最大字符数。 */
  bodyMax: 20_000,
  /** 单次发言文本最大字符数。 */
  promptMax: 10_000,
  /** 通话角色名称最大字符数。 */
  personaNameMax: 60,
  /** 角色系统提示词最大字符数。 */
  systemPromptMax: 8000,
  /** providerId / modelId 最大字符数。 */
  modelIdentifierMax: 256,
  /** 会话列表单次最多返回条数。 */
  sessionListLimit: 100,
  /** 单次拉取通话消息上限。 */
  messageLimit: 500,
  /** 单次通话上下文（Pi JSONL entries）字节上限（16MiB）。 */
  entriesMaxBytes: 16 * 1024 * 1024,
  /** 上传 Base64 PCM 上限字符数。 */
  audioBase64Max: 2_600_000,
  /** 语音识别固定采样率（16kHz 单声道 16-bit PCM）。 */
  pcmSampleRate: 16_000,
  /** 单段 PCM 字节上限（16k 16 位 60 秒约 1.9MB）。 */
  maxPcmBytes: 1_920_000,
  /** ASR HTTP 请求超时（毫秒）。 */
  transcribeTimeoutMs: 25_000,
  /** DATA_DIR/ai-call-audio 下保留的最大录音段数。 */
  audioKeepCount: 200,
  /** 执行期间前端轮询详情间隔（毫秒）。 */
  refreshIntervalMs: 2000,
  /** 低于此时长的按住录音视为误触丢弃（秒）。 */
  minPressSeconds: 0.5,
  /** 按住说话前后各多带的采样窗口（秒）。 */
  padSeconds: 0.5,
  /** 松手后继续采样的尾音毫秒数。 */
  tailMs: 500,
  /** AudioWorklet 环形缓冲最大保留时长（秒）。 */
  bufferSeconds: 20,
  /** 向上滑动超过该距离视为撤销本次录音（像素）。 */
  cancelDistancePx: 60,
  /** 识别队列清空后等待下一句合并发送的窗口（毫秒）。 */
  mergeWindowMs: 800,
  /** TTS 缓冲超过该长度才允许在逗号处软断句。 */
  softBreakMinChars: 40,
} as const

export const AI_CALL_ASR_DEFAULT_MODEL_ID =
  "senseaudio/senseaudio-asr-lite-1.5-260319" as const

export const AI_CALL_AUDIO_RELATIVE_DIR = "ai-call-audio" as const

/** 通话开放 read/grep/ls/bash（外加 customTool call_computer_manager_api），危险动作靠提示词要求口头确认。 */
export const AI_CALL_BUILTIN_TOOLS = ["read", "grep", "ls", "bash"] as const

export type DbAiCallPersonaRow = {
  readonly id: string
  readonly name: string
  readonly system_prompt: string
  readonly provider_id: string | null
  readonly model_id: string | null
  readonly created_at: UnixMillis
  readonly updated_at: UnixMillis
}

export type DbAiCallSessionRow = {
  readonly id: string
  readonly title: string
  readonly status: "idle" | "running" | "done" | "unknown"
  /** Pi AgentSession 序列化后的完整 JSONL 上下文。 */
  readonly entries: string
  /** 在途执行的幂等请求标识；结束时清回 null。 */
  readonly request_id: string | null
  /** 打断时刻；收尾写完最后一条回答后再据此把该消息置 interrupted=1。 */
  readonly interrupted_at: UnixMillis | null
  readonly persona_id: string | null
  readonly created_at: UnixMillis
  readonly updated_at: UnixMillis
  /** 挂断时间；未挂断为 null。 */
  readonly finished_at: UnixMillis | null
}

export type DbAiCallMessageRow = {
  readonly id: string
  readonly session_id: string
  readonly role: "user" | "agent"
  readonly body: string
  /** 会话内严格单调递增序号（从 1 开始）。 */
  readonly seq: number
  /** 0=完整消息，1=被打断的半句回答。 */
  readonly interrupted: 0 | 1
  readonly created_at: UnixMillis
}

export type AiCallAudioSidecarRecord = {
  readonly model: string
  readonly text: string
  readonly error: string | null
  readonly bytes: number
}

export const AI_CALL_DB_DDL = [
  "PRAGMA journal_mode = WAL;",
  "PRAGMA synchronous = NORMAL;",
  `CREATE TABLE IF NOT EXISTS ${AI_CALL_TABLES.persona} (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    system_prompt TEXT NOT NULL DEFAULT '',
    provider_id TEXT,
    model_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS ${AI_CALL_TABLES.session} (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'idle',
    entries TEXT NOT NULL DEFAULT '',
    request_id TEXT,
    interrupted_at INTEGER,
    persona_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    finished_at INTEGER
  );`,
  `CREATE TABLE IF NOT EXISTS ${AI_CALL_TABLES.message} (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    role TEXT NOT NULL,
    body TEXT NOT NULL,
    seq INTEGER NOT NULL,
    interrupted INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );`,
  `CREATE INDEX IF NOT EXISTS idx_ai_call_message_session ON ${AI_CALL_TABLES.message} (session_id, seq);`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_call_request ON ${AI_CALL_TABLES.session} (request_id) WHERE request_id IS NOT NULL;`,
] as const

export const AI_CALL_LEGACY_MIGRATION_SQL =
  "ALTER TABLE ai_call_session ADD COLUMN persona_id TEXT" as const

export const AI_CALL_STARTUP_RECOVERY_SQL =
  "UPDATE ai_call_session SET status='unknown', updated_at=? WHERE status='running'" as const
