/**
 * FlClash 模块持久化与宿主文件布局契约（SSOT）。
 *
 * 约定：
 * - 全部使用 `type`，禁止 `interface`。
 * - 宿主 FlClash 目录一律只读，严禁写入 FlClash 的 database.sqlite、plist 或 config.yaml。
 * - 本应用可复用规则集存入 settings.sqlite3 的 flclash_rule_sets 表，
 *   并原子导出标准 Mihomo classical YAML 到 data/flclash/rule-sets/<slug>.yaml。
 */

export type UnixSeconds = number
export type UnixMillis = number

export const FLCLASH_HOST_LAYOUT = {
  /** macOS 默认应用数据目录（相对于 HOME）。 */
  defaultRelativeDir: "Library/Application Support/com.follow.clash",
  /** 运行时编译后的完整 Mihomo 配置（含 external-controller、secret、proxy-providers 等）。 */
  runtimeConfigFile: "config.yaml",
  /** FlClash v0.9+ 的 Drift SQLite 数据库（只读，读取订阅 URL 与更新时间）。 */
  hostDatabaseFile: "database.sqlite",
  /** 订阅原始 YAML 目录（文件名为 <id>.yaml）。 */
  profilesDir: "profiles",
  /** 四份规则数据库的候选文件名（按优先级尝试，兼容大小写与 Country.mmdb 回退）。 */
  geoFiles: {
    geosite: ["GeoSite.dat", "geosite.dat"],
    geoip: ["GeoIP.dat", "geoip.dat"],
    geoipDb: ["GEOIP.metadb", "geoip.metadb", "Country.mmdb"],
    asn: ["ASN.mmdb", "GeoLite2-ASN.mmdb"],
  },
} as const

export const APP_FLCLASH_STORAGE_LAYOUT = {
  /** 本应用可复用规则集导出的相对目录（位于 DATA_DIR 下）。 */
  ruleSetsDir: "flclash/rule-sets",
  /** 历史表名（只读迁移来源，绝不删除）。 */
  legacyMergeTable: "clash_merge_config",
  /** 新规则集表名（位于 settings.sqlite3）。 */
  ruleSetsTable: "flclash_rule_sets",
} as const

export const FLCLASH_DB_SCHEMA_VERSION = 1 as const

export const FLCLASH_LIMITS = {
  maxRuleSets: 64,
  maxRulesPerSet: 3000,
  maxSlugLength: 48,
  maxRuleSetNameLength: 60,
  maxRuleSetDescriptionLength: 200,
  maxRuleValueLength: 256,
  maxConnections: 200,
  maxProxies: 2000,
  maxProfileNodes: 300,
  maxProfileFileChars: 2_000_000,
  maxRuntimeConfigChars: 2_000_000,
  maxGeoPreviewItems: 30,
  maxMmdbGroups: 500,
} as const

/** 可复用规则集支持的匹配类型（全部为 Mihomo classical 合法前缀）。 */
export type FlClashRuleType =
  | "DOMAIN"
  | "DOMAIN-SUFFIX"
  | "DOMAIN-KEYWORD"
  | "GEOSITE"
  | "IP-CIDR"
  | "IP-CIDR6"
  | "GEOIP"
  | "PROCESS-NAME"

export const FLCLASH_RULE_TYPES: readonly FlClashRuleType[] = [
  "DOMAIN-SUFFIX",
  "DOMAIN",
  "DOMAIN-KEYWORD",
  "GEOSITE",
  "IP-CIDR",
  "IP-CIDR6",
  "GEOIP",
  "PROCESS-NAME",
] as const

/** 单条可复用规则：只描述匹配条件，不写死出口组名。 */
export type PersistedRuleEntry = {
  readonly type: FlClashRuleType
  readonly value: string
  /** 仅 IP-CIDR / IP-CIDR6 / GEOIP 有意义；true 时导出附带 `,no-resolve`。 */
  readonly noResolve?: boolean
  readonly note?: string
}

/** 规则集数据库行（settings.sqlite3 -> flclash_rule_sets）。 */
export type DbFlClashRuleSetRow = {
  /** 稳定标识，同时作为导出文件名 <slug>.yaml；格式 ^[a-z0-9][a-z0-9-]{0,47}$。 */
  readonly slug: string
  /** 展示名称（如「AI 美国」「自定义直连」）。 */
  readonly name: string
  /** 可选用途说明。 */
  readonly description: string
  /** 建议默认出口（仅作生成脚本/片段时的初始值，不写进规则集 YAML payload）。 */
  readonly defaultTarget: string
  /** JSON 序列化的 PersistedRuleEntry[]。 */
  readonly rules_json: string
  /** 创建时间（秒级 Unix 时间戳）。 */
  readonly created_at: UnixSeconds
  /** 最近更新时间（秒级 Unix 时间戳）。 */
  readonly updated_at: UnixSeconds
}

export const FLCLASH_DB_DDL = [
  "PRAGMA journal_mode = WAL;",
  "PRAGMA synchronous = NORMAL;",
  `CREATE TABLE IF NOT EXISTS ${APP_FLCLASH_STORAGE_LAYOUT.ruleSetsTable} (
    slug TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    default_target TEXT NOT NULL DEFAULT 'DIRECT',
    rules_json TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );`,
  `CREATE INDEX IF NOT EXISTS idx_flclash_rule_sets_updated ON ${APP_FLCLASH_STORAGE_LAYOUT.ruleSetsTable} (updated_at DESC);`,
] as const

/** 落盘策略声明：导出规则集文件时必须同目录临时文件 -> fsync -> rename，避免 Mihomo 读到半截文件。 */
export type AtomicWritePolicy = {
  readonly strategy: "temp-fsync-rename"
  readonly fileMode: 0o644
  readonly onCorruptedRead: "never-overwrite-return-error"
}

export const RULE_SET_FILE_WRITE_POLICY: AtomicWritePolicy = {
  strategy: "temp-fsync-rename",
  fileMode: 0o644,
  onCorruptedRead: "never-overwrite-return-error",
}
