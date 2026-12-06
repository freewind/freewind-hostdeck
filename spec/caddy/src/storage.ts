/**
 * Caddy 网关模块持久化、SQLite DDL、受管区域与备份策略契约（SSOT）。
 *
 * 约定：
 * - 全部使用 `type`，禁止 `interface`。
 * - 规则与应用历史存在 settings.sqlite3 的 caddy_rule 与 caddy_apply 两张表。
 * - 备份保存在 data/caddy-backups/<yyyyMMddHHmmss>-Caddyfile，最多保留 20 份。
 */

export type UnixSeconds = number
export type UnixMillis = number

export const CADDY_HOST_LAYOUT = {
  /** 默认 Caddyfile 路径（相对于 HOME，可用 CADDY_CONFIG_FILE 覆盖）。 */
  defaultConfigRelativePath: ".config/caddy/Caddyfile",
  /** 默认 caddy 二进制路径（相对于 HOME，可用 CADDY_BINARY 覆盖）。 */
  defaultBinaryRelativePath: "bin/caddy",
  /** 默认回环管理接口地址（可用 CADDY_ADMIN_URL 覆盖）。 */
  defaultAdminUrl: "http://127.0.0.1:2019",
  /** 固定的 launchd 用户服务标签。 */
  launchdLabel: "com.freewind.caddy",
  /** 备份目录（相对于项目 data/）。 */
  backupRelativeDir: "caddy-backups",
  /** 备份文件名后缀（完整名称 <yyyyMMddHHmmss>-Caddyfile）。 */
  backupFileSuffix: "-Caddyfile",
  /** 备份最大保留份数，超出按文件名升序清理最旧项。 */
  backupKeepCount: 20,
} as const

export const CADDY_MANAGED_MARKERS = {
  start: "# computer-manager:rules:start",
  end: "# computer-manager:rules:end",
  notice: "# 本区域由 computer-manager 生成，手工改动会在下次应用时被覆盖。",
} as const

export const CADDY_STORAGE_TABLES = {
  ruleTable: "caddy_rule",
  applyTable: "caddy_apply",
  applyTaskKind: "caddy_config_apply",
  applyTaskTarget: "caddy:config",
  sqliteBusyTimeoutMs: 5000,
} as const

export const CADDY_DB_SCHEMA_VERSION = 1 as const

export const CADDY_LIMITS = {
  maxRuleNameLength: 60,
  maxRuleNoteLength: 200,
  maxHostLength: 253,
  maxPathPrefixLength: 512,
  maxUpstreamLength: 253,
  maxUnsupportedSamples: 20,
  maxCommandErrorFirstLineChars: 300,
  commandMaxBufferBytes: 1024 * 1024,
  versionTimeoutMs: 3000,
  adminReachableTimeoutMs: 2000,
  validateTimeoutMs: 15_000,
  reloadTimeoutMs: 30_000,
  verifyTimeoutMs: 5_000,
} as const

export type DbCaddyRuleRow = {
  readonly id: string
  readonly name: string
  readonly note: string
  readonly match_kind: "host" | "path"
  readonly host: string | null
  readonly path_prefix: string | null
  readonly strip_prefix: 0 | 1
  readonly upstream: string
  readonly enabled: 0 | 1
  readonly sort_order: number
  readonly created_at: UnixSeconds
  readonly updated_at: UnixSeconds
}

export type DbCaddyApplyRow = {
  readonly id: string
  readonly applied_at: UnixSeconds
  readonly status: "success" | "failed" | "unknown"
  readonly message: string
  readonly rules_json: string
  readonly generated_text: string
  readonly config_fingerprint: string
  readonly running_fingerprint: string | null
}

export const CADDY_DB_DDL: readonly string[] = [
  "PRAGMA journal_mode = WAL;",
  "PRAGMA synchronous = NORMAL;",
  `CREATE TABLE IF NOT EXISTS ${CADDY_STORAGE_TABLES.ruleTable} (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    note TEXT NOT NULL,
    match_kind TEXT NOT NULL,
    host TEXT,
    path_prefix TEXT,
    strip_prefix INTEGER NOT NULL,
    upstream TEXT NOT NULL,
    enabled INTEGER NOT NULL,
    sort_order INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );`,
  `CREATE INDEX IF NOT EXISTS idx_caddy_rule_sort ON ${CADDY_STORAGE_TABLES.ruleTable} (sort_order);`,
  `CREATE TABLE IF NOT EXISTS ${CADDY_STORAGE_TABLES.applyTable} (
    id TEXT PRIMARY KEY,
    applied_at INTEGER NOT NULL,
    status TEXT NOT NULL,
    message TEXT NOT NULL,
    rules_json TEXT NOT NULL,
    generated_text TEXT NOT NULL,
    config_fingerprint TEXT NOT NULL,
    running_fingerprint TEXT
  );`,
  `CREATE INDEX IF NOT EXISTS idx_caddy_apply_applied_at ON ${CADDY_STORAGE_TABLES.applyTable} (applied_at);`,
]

/**
 * 六阶段应用流水线与失败语义契约：
 * 1. 预检（409）：不写文件、不留 caddy_apply 记录。
 * 2. caddy validate（400）：校验同目录临时文件，finally 必删临时文件，正式文件不动。
 * 3. 备份（500）：先留原文备份再动正式文件；失败直接中止。
 * 4. 原子写（500）：同目录临时文件 + 继承权限位 + rename。
 * 5. caddy reload：非 0 退出则自动还原备份并记 failed(500)；超时/信号杀死则不还原并记 unknown。
 * 6. GET /config/ 核实：请求失败记 unknown；缺启用规则目标记 failed(running_fingerprint=null)；全命中记 success。
 */
export const CADDY_APPLY_PIPELINE_POLICY = {
  stages: ["校验配置", "备份", "写入文件", "加载配置", "核实", "完成"] as const,
  preserveOriginalFileMode: true,
  preserveOriginalLineEnding: true,
  autoRestoreOnReloadExitNonZero: true,
  autoRestoreOnReloadTimeout: false,
  recordApplyOnPrecheckFailure: false,
} as const
