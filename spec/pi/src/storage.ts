/**
 * Pi 模块持久化契约：外部配置文件布局与 SQLite DDL（SSOT）。
 *
 * 事实依据：
 * - `src/server/env.ts`
 * - `src/server/pi/config.ts`
 * - `src/server/pi/benchmark.ts`
 * - `src/server/pi/lab.ts`
 * - `src/server/ai-assistant/config.ts`
 */

export const PI_EXTERNAL_FILES = {
  agentDirEnv: "PI_CODING_AGENT_DIR",
  defaultAgentDirRelativeToHome: ".pi/agent",
  modelsFileName: "models.json",
  settingsFileName: "settings.json",
  authFileName: "auth.json",
  /** 原子写临时文件前缀：`.models-<24hex>.tmp` */
  atomicTempPrefix: ".models-",
  atomicTempSuffix: ".tmp",
  defaultSettingsCreateMode: 0o600,
  defaultDirCreateMode: 0o700,
} as const

export const PI_LIMITS = {
  modelsMaxBytes: 8 * 1024 * 1024,
  settingsMaxBytes: 1 * 1024 * 1024,
  providerIdMaxLength: 256,
  providerModelsMaxCount: 256,
  apiKeyMaxLength: 8192,
  baseUrlMaxLength: 2048,
  /** 测速（Benchmark） */
  benchmarkHistoryLimit: 100,
  benchmarkDeleteBatchMax: 50,
  benchmarkOutputLimitBytes: 64 * 1024,
  benchmarkPromptMaxBytes: 4096,
  benchmarkTimeoutMinMs: 1_000,
  benchmarkTimeoutMaxMs: 60_000,
  benchmarkTimeoutDefaultMs: 30_000,
  benchmarkStaleGraceMs: 5_000,
  /** 服务端超时 60s + 宽限 5s = 65s，超期 running 判为 unknown */
  benchmarkRunningLimitMs: 65_000,
  benchmarkEffectiveMaxTokensCap: 4096,
  /** 能力探测与 Playground（Lab） */
  labOutputLimitBytes: 64 * 1024,
  labRetentionMs: 24 * 60 * 60 * 1000,
  labHistoryLimit: 50,
  labSessionHistoryMaxTurns: 8,
  labSessionHistoryMaxBytes: 24_000,
  labRequestTimeoutMs: 60_000,
  labPerCallTimeoutMs: 30_000,
  labStaleLimitMs: 70_000,
  labTotalTokenBudget: 4096,
  labMaxTokensMin: 16,
  labMaxTokensMax: 4096,
  labProbeMaxRequests: 4,
  labPayloadStringMaxLength: 16_000,
  /** Pi 设置数值约束 */
  retryMaxRetriesMax: 20,
  retryBaseDelayMaxMs: 300_000,
  compactionTokensMax: 1_000_000,
  /** AI 助手系统提示词上限 */
  assistantSystemPromptMaxLength: 8_000,
} as const

export const PI_SETTINGS_DEFAULTS = {
  defaultThinkingLevel: "medium",
  theme: "system",
  retry: {
    enabled: true,
    maxRetries: 3,
    baseDelayMs: 2000,
  },
  compaction: {
    enabled: true,
    reserveTokens: 16384,
    keepRecentTokens: 20000,
  },
} as const

/** 缓存库 `cache.sqlite3` 中 `pi_benchmark_record` 表 DDL。 */
export const PI_BENCHMARK_TABLE_DDL = `
CREATE TABLE IF NOT EXISTS pi_benchmark_record (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL,
  model_id TEXT NOT NULL,
  thinking_level TEXT NOT NULL,
  configured_max_tokens INTEGER NOT NULL,
  status TEXT NOT NULL,
  metrics_json TEXT NOT NULL,
  stop_reason TEXT,
  error TEXT,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  error_message TEXT
);
CREATE INDEX IF NOT EXISTS idx_pi_benchmark_history
  ON pi_benchmark_record (started_at DESC);
`.trim()

/** 缓存库 `cache.sqlite3` 中 `pi_lab_run` 表 DDL。 */
export const PI_LAB_RUN_TABLE_DDL = `
CREATE TABLE IF NOT EXISTS pi_lab_run (
  id TEXT PRIMARY KEY,
  session_id TEXT,
  result TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
`.trim()

/** 设置库 `settings.sqlite3` 中 `ai_assistant_settings` 单行表 DDL。 */
export const AI_ASSISTANT_SETTINGS_TABLE_DDL = `
CREATE TABLE IF NOT EXISTS ai_assistant_settings (
  id INTEGER PRIMARY KEY CHECK(id=1),
  settings TEXT NOT NULL,
  signature TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
`.trim()

export type PiSettingsRetryConfig = {
  readonly enabled?: boolean
  readonly maxRetries?: number
  readonly baseDelayMs?: number
}

export type PiSettingsCompactionConfig = {
  readonly enabled?: boolean
  readonly reserveTokens?: number
  readonly keepRecentTokens?: number
}

export type PiSettingsDocument = {
  readonly defaultProvider?: string
  readonly defaultModel?: string
  readonly defaultThinkingLevel?:
    | "off"
    | "minimal"
    | "low"
    | "medium"
    | "high"
    | "xhigh"
    | "max"
  readonly theme?: string
  readonly retry?: PiSettingsRetryConfig
  readonly compaction?: PiSettingsCompactionConfig
}
