import { z } from "zod"

export const FlClashAvailabilityStateSchema = z.enum([
  "available",
  "controller_disabled",
  "unauthorized",
  "unavailable",
  "not_configured",
])

export const FlClashAvailabilitySchema = z.object({
  state: FlClashAvailabilityStateSchema,
  message: z.string().nullable(),
})

export const FlClashModeSchema = z.enum(["rule", "global", "direct"])

export const FlClashClientKindSchema = z.enum(["flclash", "mihomo"])

export const FlClashStatusSchema = z.object({
  sampledAt: z.number().int(),
  availability: FlClashAvailabilitySchema,
  /** 运行宿主类型：flclash 为桌面客户端托管，mihomo 为独立内核。 */
  clientKind: FlClashClientKindSchema,
  /** 控制接口发现来源说明（脱敏，绝不含 secret）。 */
  controllerTarget: z.string().nullable(),
  core: z.object({
    version: z.string().nullable(),
    meta: z.boolean().nullable(),
  }),
  config: z.object({
    mode: z.string().nullable(),
    tunEnabled: z.boolean().nullable(),
    mixedPort: z.number().int().nullable(),
    allowLan: z.boolean().nullable(),
  }),
  traffic: z.object({
    uploadRate: z.number().nonnegative().nullable(),
    downloadRate: z.number().nonnegative().nullable(),
    uploadTotal: z.number().nonnegative().nullable(),
    downloadTotal: z.number().nonnegative().nullable(),
  }),
  sections: z.object({
    core: FlClashAvailabilitySchema,
    config: FlClashAvailabilitySchema,
    traffic: FlClashAvailabilitySchema,
  }),
})

export const FlClashProxySchema = z.object({
  name: z.string(),
  type: z.string(),
  /** 所属 proxy-provider 名称；顶层内联节点或代理组时为 null。 */
  providerName: z.string().nullable(),
  alive: z.boolean().nullable(),
  selected: z.string().nullable(),
  /** 自动组（url-test / fallback 等）被手动固定（Pin）的节点名，未固定时为 null。 */
  fixed: z.string().nullable(),
  members: z.array(z.string()).max(1000),
  delays: z
    .array(
      z.object({
        time: z.string(),
        delay: z.number().nonnegative(),
      })
    )
    .max(32),
})

export const FlClashProxiesResponseSchema = z.object({
  sampledAt: z.number().int(),
  availability: FlClashAvailabilitySchema,
  proxies: z.array(FlClashProxySchema).max(2000),
})

export const SetFlClashModeBodySchema = z.object({
  mode: FlClashModeSchema,
})

export const SelectFlClashProxyBodySchema = z.object({
  group: z.string().trim().min(1).max(200),
  member: z.string().trim().min(1).max(200),
})

export const UnpinFlClashProxyBodySchema = z.object({
  group: z.string().trim().min(1).max(200),
})

export const TestFlClashProxyDelayBodySchema = z.object({
  /** 节点名或代理组名。 */
  name: z.string().trim().min(1).max(200),
  /** 是否按组测速（调用 /group/:name/delay）；false 时测单个节点。 */
  isGroup: z.boolean().default(false),
  /** 节点所属的 proxy-provider 名称；传入时直接走 /providers/proxies/:provider/:name/healthcheck。 */
  providerName: z.string().trim().min(1).max(200).optional(),
  url: z
    .string()
    .trim()
    .max(300)
    .refine((value) => /^https?:\/\/\S+$/i.test(value), {
      message: "测速地址必须以 http:// 或 https:// 开头",
    })
    .optional(),
  timeoutMs: z.number().int().min(500).max(15000).optional(),
})

export const TestFlClashProxyDelayResponseSchema = z.object({
  name: z.string(),
  isGroup: z.boolean(),
  delay: z.number().nonnegative().nullable(),
  /** 按组测速时返回各节点延迟映射。 */
  delays: z.record(z.string(), z.number().nonnegative()).optional(),
  message: z.string(),
})

export const FlClashConnectionSchema = z.object({
  id: z.string(),
  source: z.string().nullable(),
  destination: z.string().nullable(),
  network: z.string().nullable(),
  process: z.string().nullable(),
  upload: z.number().nonnegative(),
  download: z.number().nonnegative(),
  startedAt: z.string(),
  chains: z.array(z.string()).max(32),
  rule: z.string().nullable(),
  rulePayload: z.string().nullable(),
})

export const FlClashConnectionsResponseSchema = z.object({
  sampledAt: z.number().int(),
  availability: FlClashAvailabilitySchema,
  total: z.number().int().nonnegative(),
  truncated: z.boolean(),
  limit: z.number().int().positive().optional(),
  connections: z.array(FlClashConnectionSchema).max(200),
})

export const CloseFlClashConnectionParamsSchema = z.object({
  id: z.string().min(1).max(256),
})

/* ---------- FlClash 订阅源（proxy-providers + database.sqlite 只读） ---------- */

export const FlClashProviderNodeSchema = z.object({
  name: z.string(),
  type: z.string(),
  server: z.string(),
  port: z.number().int().nullable(),
  duplicateOf: z.number().int().positive().nullable(),
})

export const FlClashSubscriptionInfoSchema = z.object({
  /** 已上传字节数。 */
  upload: z.number().int().nonnegative(),
  /** 已下载字节数。 */
  download: z.number().int().nonnegative(),
  /** 订阅总量字节数；0 表示未提供。 */
  total: z.number().int().nonnegative(),
  /** 到期时间（秒级）；0 或缺失时归一化为 null。 */
  expire: z.number().int().nullable(),
})

export const FlClashProviderSchema = z.object({
  /** profile 文件 stem（如 385019718030856192），作为读取原文的唯一查证键。 */
  id: z.string(),
  name: z.string(),
  /** proxy-providers 中的配置类型（如 http / file），未挂载或内联时为 null。 */
  providerType: z.string().nullable(),
  /** 是否支持通过运行中 Mihomo 控制接口远程拉取更新（inRuntimeConfig && http）。 */
  updatable: z.boolean(),
  url: z.string().nullable(),
  /** 最近更新时间（秒级），来自 database.sqlite 或文件 mtime。 */
  updatedAt: z.number().int().nullable(),
  /** 是否在当前运行时 config.yaml 的 proxy-providers 中启用。 */
  inRuntimeConfig: z.boolean(),
  /** 引用该订阅源的代理组名称列表。 */
  usedByGroups: z.array(z.string()).max(100),
  nodeCount: z.number().int().nonnegative(),
  nodes: z.array(FlClashProviderNodeSchema).max(300),
  nodesTruncated: z.boolean(),
  /** 订阅流量与到期信息；控制接口、宿主数据库均未提供时为 null。 */
  subscriptionInfo: FlClashSubscriptionInfoSchema.nullable(),
})

export const FlClashProvidersResponseSchema = z.object({
  dataDir: z.string(),
  clientKind: FlClashClientKindSchema,
  sampledAt: z.number().int(),
  providers: z.array(FlClashProviderSchema).max(200),
})

export const UpdateFlClashProvidersBodySchema = z.object({
  /** 指定要更新的订阅 ID；省略时更新全部可远程拉取的 HTTP 订阅。 */
  id: z.string().trim().min(1).max(128).optional(),
})

export const FlClashProviderUpdateResultSchema = z.object({
  id: z.string(),
  name: z.string(),
  success: z.boolean(),
  nodeCount: z.number().int().nonnegative().nullable(),
  updatedAt: z.number().int().nullable(),
  message: z.string(),
})

export const UpdateFlClashProvidersResponseSchema = z.object({
  message: z.string(),
  updatedCount: z.number().int().nonnegative(),
  failedCount: z.number().int().nonnegative(),
  results: z.array(FlClashProviderUpdateResultSchema).max(200),
})

export const FlClashProviderFileQuerySchema = z.object({
  id: z.string().min(1).max(128),
})

export const FlClashProviderFileSchema = z.object({
  path: z.string(),
  name: z.string(),
  size: z.number().int().nonnegative(),
  truncated: z.boolean(),
  content: z.string(),
})

/* ---------- 当前生效分流与配置概览（只读 config.yaml） ---------- */

export const FlClashEffectiveGroupSchema = z.object({
  name: z.string(),
  type: z.string(),
  use: z.array(z.string()).max(100),
  proxies: z.array(z.string()).max(300),
  filter: z.string().nullable(),
  excludeFilter: z.string().nullable(),
  url: z.string().nullable(),
  interval: z.number().int().nullable(),
  tolerance: z.number().int().nullable(),
  /** 根据 use + filter 实时匹配到的节点预览。 */
  matchedCount: z.number().int().nonnegative(),
  matchedPreview: z.array(z.string()).max(50),
})

export const FlClashEffectiveRuleSchema = z.object({
  raw: z.string(),
  type: z.string(),
  value: z.string(),
  target: z.string(),
  noResolve: z.boolean(),
})

export const FlClashRoutingResponseSchema = z.object({
  configPath: z.string(),
  sampledAt: z.number().int(),
  matchTarget: z.string().nullable(),
  ruleProviders: z.array(
    z.object({
      name: z.string(),
      type: z.string(),
      behavior: z.string().nullable(),
      format: z.string().nullable(),
      path: z.string().nullable(),
      url: z.string().nullable(),
    })
  ),
  groups: z.array(FlClashEffectiveGroupSchema).max(200),
  rules: z.array(FlClashEffectiveRuleSchema).max(10000),
  targetCounts: z.array(
    z.object({
      target: z.string(),
      count: z.number().int().nonnegative(),
    })
  ),
})

export const FlClashRuntimeConfigSchema = z.object({
  path: z.string(),
  size: z.number().int().nonnegative(),
  modified: z.number().int().nonnegative(),
  truncated: z.boolean(),
  /** secret 字段已脱敏替换。 */
  content: z.string(),
})

/* ---------- 可复用规则集（本应用 settings.sqlite3 + 导出 YAML） ---------- */

export const FlClashRuleTypeSchema = z.enum([
  "DOMAIN",
  "DOMAIN-SUFFIX",
  "DOMAIN-KEYWORD",
  "GEOSITE",
  "IP-CIDR",
  "IP-CIDR6",
  "GEOIP",
  "PROCESS-NAME",
])

export const FlClashRuleEntrySchema = z.object({
  type: FlClashRuleTypeSchema,
  value: z.string().min(1).max(256),
  noResolve: z.boolean().optional(),
  note: z.string().max(120).optional(),
})

export const FlClashRuleSetSlugParamsSchema = z.object({
  slug: z
    .string()
    .trim()
    .regex(/^[a-z0-9][a-z0-9-]{0,47}$/, {
      message: "规则集标识仅支持小写字母、数字和连字符（1~48 字符）",
    }),
})

export const FlClashRuleSetSchema = z.object({
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  defaultTarget: z.string(),
  rules: z.array(FlClashRuleEntrySchema).max(3000),
  localFilePath: z.string(),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
})

export const FlClashRuleSetsResponseSchema = z.object({
  ruleSetsDir: z.string(),
  hasLegacyMergeConfig: z.boolean(),
  legacyCustomRuleCount: z.number().int().nonnegative(),
  ruleSets: z.array(FlClashRuleSetSchema).max(64),
})

export const UpsertFlClashRuleSetBodySchema = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(200).default(""),
  defaultTarget: z.string().trim().min(1).max(60).default("DIRECT"),
  rules: z.array(FlClashRuleEntrySchema).max(3000),
})

export const ImportFlClashRuleSetBodySchema = z.discriminatedUnion("source", [
  z.object({
    source: z.literal("runtimeConfig"),
    /** 从 config.yaml 导入哪个出口目标下的规则（如 "AI美国"、"DIRECT"、"REJECT"）。 */
    targetFilter: z.string().trim().min(1).max(60),
    slug: z
      .string()
      .trim()
      .regex(/^[a-z0-9][a-z0-9-]{0,47}$/),
    name: z.string().trim().min(1).max(60),
    description: z.string().trim().max(200).default(""),
    defaultTarget: z.string().trim().min(1).max(60).default("DIRECT"),
    /** 为 true 时把导入规则并入同名已有规则集并去重；false 时覆盖。 */
    mergeExisting: z.boolean().default(true),
  }),
  z.object({
    source: z.literal("legacyMerge"),
    /** 按旧 clash_merge_config 的出口分组导入（可选，留空按出口自动拆成多个规则集）。 */
    mergeExisting: z.boolean().default(true),
  }),
])

export const ImportFlClashRuleSetResponseSchema = z.object({
  message: z.string(),
  importedSlugs: z.array(z.string()),
  importedCount: z.number().int().nonnegative(),
})

/* ---------- GEO 规则数据库 ---------- */

export const FlClashGeositeDomainSchema = z.object({
  type: z.enum(["plain", "rootdomain", "full", "regex"]),
  value: z.string(),
  attributes: z.array(z.string()).max(10),
})

export const FlClashGeositeCategorySchema = z.object({
  code: z.string(),
  count: z.number().int().nonnegative(),
  preview: z.array(FlClashGeositeDomainSchema).max(100),
})

export const FlClashGeositeSchema = z.object({
  path: z.string(),
  size: z.number().int().nonnegative(),
  modified: z.number().int().nonnegative(),
  totalCategories: z.number().int().nonnegative(),
  totalDomains: z.number().int().nonnegative(),
  categories: z.array(FlClashGeositeCategorySchema).max(4000),
})

export const FlClashGeoipCategorySchema = z.object({
  code: z.string(),
  count: z.number().int().nonnegative(),
  preview: z.array(z.string()).max(100),
})

export const FlClashGeoipSchema = z.object({
  path: z.string(),
  size: z.number().int().nonnegative(),
  modified: z.number().int().nonnegative(),
  totalCategories: z.number().int().nonnegative(),
  totalCidrs: z.number().int().nonnegative(),
  categories: z.array(FlClashGeoipCategorySchema).max(4000),
})

export const FlClashLanSubscriptionSchema = z.object({
  enabled: z.boolean(),
  subscriptionPath: z.string().nullable(),
  allowLan: z.boolean().nullable(),
  proxyPort: z.number().int().nullable(),
  proxyType: z.enum(["socks5", "http"]).nullable(),
  nodeName: z.string(),
  sampleYaml: z.string(),
  updatedAt: z.number().int().nullable(),
})

export const UpdateFlClashLanSubscriptionBodySchema = z.object({
  action: z.enum(["enable", "disable", "rotate"]),
})

export const FlClashMmdbMetaSchema = z.object({
  databaseType: z.string(),
  buildTime: z.number().int().nonnegative(),
  nodeCount: z.number().int().nonnegative(),
  recordSize: z.number().int().nonnegative(),
  ipVersion: z.number().int().nonnegative(),
  languages: z.array(z.string()).max(20),
})

export const FlClashMmdbGroupSchema = z.object({
  key: z.string(),
  label: z.string(),
  count: z.number().int().nonnegative(),
  preview: z.array(z.string()).max(100),
})

export const FlClashMmdbSchema = z.object({
  path: z.string(),
  size: z.number().int().nonnegative(),
  modified: z.number().int().nonnegative(),
  meta: FlClashMmdbMetaSchema,
  totalNetworks: z.number().int().nonnegative(),
  totalGroups: z.number().int().nonnegative(),
  groups: z.array(FlClashMmdbGroupSchema).max(2000),
})

/* ---------- Mihomo 可插拔配置组装与方案切换 ---------- */

export const FlClashProxyGroupTypeSchema = z.enum([
  "url-test",
  "select",
  "fallback",
  "load-balance",
])

export const FlClashSubscriptionSchema = z.object({
  id: z.string().min(1).max(64),
  url: z.string().min(1).max(2048),
  interval: z.number().int().min(60).max(604800),
  filter: z.string(),
  excludeFilter: z.string(),
  healthCheckEnabled: z.boolean(),
  healthCheckUrl: z.string(),
  healthCheckInterval: z.number().int().min(30).max(86400),
  filePath: z.string(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
})

export const UpsertFlClashSubscriptionBodySchema = z.object({
  originalId: z.string().trim().min(1).max(64).optional(),
  id: z.string().trim().min(1).max(64),
  url: z.string().trim().url().max(2048),
  interval: z.number().int().min(60).max(604800).default(3600),
  filter: z.string().trim().max(500).default(""),
  excludeFilter: z.string().trim().max(500).default(""),
  healthCheckEnabled: z.boolean().default(true),
  healthCheckUrl: z
    .string()
    .trim()
    .max(500)
    .default("https://www.gstatic.com/generate_204"),
  healthCheckInterval: z.number().int().min(30).max(86400).default(600),
  filePath: z.string().trim().max(500).default(""),
})

export const FlClashSubscriptionIdQuerySchema = z.object({
  id: z.string().trim().min(1).max(64),
})

export const FlClashProxyGroupSchema = z.object({
  name: z.string().min(1).max(64),
  type: FlClashProxyGroupTypeSchema,
  use: z.array(z.string()),
  proxies: z.array(z.string()),
  filter: z.string(),
  excludeFilter: z.string(),
  url: z.string(),
  interval: z.number().int().min(30).max(86400),
  tolerance: z.number().int().min(0).max(5000).nullable(),
  lazy: z.boolean(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
})

export const UpsertFlClashProxyGroupBodySchema = z.object({
  originalName: z.string().trim().min(1).max(64).optional(),
  name: z.string().trim().min(1).max(64),
  type: FlClashProxyGroupTypeSchema.default("url-test"),
  use: z.array(z.string().trim().min(1).max(64)).max(100).default([]),
  proxies: z.array(z.string().trim().min(1).max(64)).max(100).default([]),
  filter: z.string().trim().max(500).default(""),
  excludeFilter: z.string().trim().max(500).default(""),
  url: z
    .string()
    .trim()
    .max(500)
    .default("https://www.gstatic.com/generate_204"),
  interval: z.number().int().min(30).max(86400).default(300),
  tolerance: z.number().int().min(0).max(5000).nullable().default(50),
  lazy: z.boolean().default(false),
})

export const FlClashProxyGroupNameQuerySchema = z.object({
  name: z.string().trim().min(1).max(64),
})

export const FlClashProfileRuleBindingSchema = z.object({
  slug: z.string().min(1).max(48),
  target: z.string().nullable(),
})

export const FlClashProfileSchema = z.object({
  id: z.string().min(1).max(48),
  name: z.string().min(1).max(60),
  description: z.string(),
  subscriptionIds: z.array(z.string()),
  proxyGroupNames: z.array(z.string()),
  ruleSetBindings: z.array(FlClashProfileRuleBindingSchema),
  matchTarget: z.string().min(1).max(64),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
  lastAppliedAt: z.number().int().nonnegative().nullable(),
})

export const UpsertFlClashProfileBodySchema = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(200).default(""),
  subscriptionIds: z.array(z.string().trim().min(1).max(64)).max(100),
  proxyGroupNames: z.array(z.string().trim().min(1).max(64)).max(100),
  ruleSetBindings: z
    .array(
      z.object({
        slug: z
          .string()
          .trim()
          .regex(/^[a-z0-9][a-z0-9-]{0,47}$/),
        target: z.string().trim().min(1).max(64).nullable().optional(),
      })
    )
    .max(100),
  matchTarget: z.string().trim().min(1).max(64),
})

export const FlClashProfileIdParamsSchema = z.object({
  id: z
    .string()
    .trim()
    .regex(/^[a-z0-9][a-z0-9-]{0,47}$/, {
      message: "方案标识仅支持小写字母、数字和连字符（1~48 字符）",
    }),
})

export const FlClashBuilderOverviewSchema = z.object({
  clientKind: FlClashClientKindSchema,
  configPath: z.string(),
  writable: z.boolean(),
  activeProfileId: z.string().nullable(),
  lastAppliedAt: z.number().int().nonnegative().nullable(),
  lastBackupPath: z.string().nullable(),
  subscriptions: z.array(FlClashSubscriptionSchema),
  proxyGroups: z.array(FlClashProxyGroupSchema),
  ruleSets: z.array(FlClashRuleSetSchema),
  profiles: z.array(FlClashProfileSchema),
})

export const FlClashBuilderImportResponseSchema = z.object({
  message: z.string(),
  importedSubscriptions: z.number().int().nonnegative(),
  importedGroups: z.number().int().nonnegative(),
  importedRuleSets: z.number().int().nonnegative(),
  profileId: z.string(),
})

export const FlClashProfilePreviewSchema = z.object({
  profileId: z.string(),
  profileName: z.string(),
  providerCount: z.number().int().nonnegative(),
  groupCount: z.number().int().nonnegative(),
  ruleCount: z.number().int().nonnegative(),
  warnings: z.array(z.string()),
  previewYaml: z.string(),
})

export const FlClashProfileApplyResponseSchema = z.object({
  message: z.string(),
  profileId: z.string(),
  configPath: z.string(),
  backupPath: z.string(),
  reloaded: z.boolean(),
  appliedAt: z.number().int().nonnegative(),
})
