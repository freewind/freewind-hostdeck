import { z } from "zod"

/** 规则的两类匹配方式；页面筛选与编辑表单共用这份清单。 */
export const CADDY_MATCH_KINDS = ["host", "path"] as const
export const CaddyMatchKindSchema = z.enum(CADDY_MATCH_KINDS)

/** 从 Caddyfile 受管区域读取或编辑中的单条规则。 */
export const CaddyRuleSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(60),
  note: z.string().max(200),
  matchKind: CaddyMatchKindSchema,
  host: z.string().nullable(),
  pathPrefix: z.string().nullable(),
  stripPrefix: z.boolean(),
  upstream: z.string().min(1),
  enabled: z.boolean(),
  sortOrder: z.number().int().min(0),
})

/** 配置文件受管区域外尚未合并进来的 host/path 规则；只读展示。 */
export const CaddyExternalRuleSchema = z.object({
  id: z.string().min(1),
  matchKind: CaddyMatchKindSchema,
  host: z.string().nullable(),
  pathPrefix: z.string().nullable(),
  stripPrefix: z.boolean(),
  upstream: z.string().min(1),
  line: z.number().int().min(1),
})

/** 站点绑定的 TLS 证书信息：来自 Caddyfile 与证书 PEM 文件解析。 */
export const CaddyCertificateSchema = z.object({
  listen: z.array(z.string()),
  certFile: z.string().min(1),
  keyFile: z.string().nullable(),
  subject: z.string().nullable(),
  issuer: z.string().nullable(),
  subjectAltNames: z.array(z.string()),
  validFrom: z.string().nullable(),
  validTo: z.string().nullable(),
  fingerprint256: z.string().nullable(),
  serialNumber: z.string().nullable(),
  error: z.string().nullable(),
})

/** 规则编辑入参；跨字段一致性在服务端校验。 */
export const CaddyRuleInputSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().min(1).max(60),
  note: z.string().max(200).default(""),
  matchKind: CaddyMatchKindSchema,
  host: z.string().max(253).nullable(),
  pathPrefix: z.string().max(512).nullable(),
  stripPrefix: z.boolean(),
  upstream: z.string().min(1).max(253),
  enabled: z.boolean(),
})

/** 相对文件中现存规则的变化；用于应用确认弹窗汇总。 */
export const CaddyRuleChangesSchema = z.object({
  added: z.array(CaddyRuleSchema),
  updated: z.array(
    z.object({ before: CaddyRuleSchema, after: CaddyRuleSchema })
  ),
  removed: z.array(CaddyRuleSchema),
  enabled: z.array(CaddyRuleSchema),
  disabled: z.array(CaddyRuleSchema),
})

/** 进程、管理接口与配置文件的真实状态；每项独立，不合并成一个「正常」。 */
export const CaddyStatusSchema = z.object({
  processRunning: z.boolean(),
  version: z.string().nullable(),
  configFile: z.string(),
  binaryPath: z.string(),
  launchdLabel: z.string(),
  adminUrl: z.string(),
  adminReachable: z.boolean(),
  managedRegionPresent: z.boolean(),
  /** 本次读取时间（秒），页面据此标明数据新鲜度。 */
  readAt: z.number(),
})

export const CaddyRulesResponseSchema = z.object({
  status: CaddyStatusSchema,
  /** 直接从 Caddyfile 受管区域读取的规则。 */
  rules: z.array(CaddyRuleSchema),
  /** 受管区域外尚未合并的 host/path 规则。 */
  externalRules: z.array(CaddyExternalRuleSchema),
  /** Caddyfile 中各监听站点绑定的 TLS 证书详情。 */
  certificates: z.array(CaddyCertificateSchema),
  unsupportedLines: z.number().int().min(0),
  /** 解析失败样本，最多 20 条，用于页面提示。 */
  unsupportedSamples: z.array(z.string()).max(20),
  /** 完整 Caddyfile 原文，供「配置文件」标签页直接编辑。 */
  rawContent: z.string(),
  /** 读取时 Caddyfile 原文的 SHA-256 指纹，用于乐观并发冲突检测。 */
  fileFingerprint: z.string().min(1),
  /** 当前受管区域正文（不含标记行）。 */
  previewText: z.string(),
  /** 是否允许应用规则草稿；false 时 blockedReason 说明原因。 */
  writable: z.boolean(),
  blockedReason: z.string().nullable(),
})

export const CaddyValidateInputSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("rules"),
    rules: z.array(CaddyRuleInputSchema),
    expectedFingerprint: z.string().min(1).optional(),
  }),
  z.object({
    mode: z.literal("raw"),
    rawContent: z.string().max(1_000_000),
    expectedFingerprint: z.string().min(1).optional(),
  }),
])

export const CaddyValidateResultSchema = z.object({
  valid: z.boolean(),
  message: z.string(),
  errors: z.array(z.string()),
  previewText: z.string(),
})

/** 一次应用在数据库里的终态；unknown 表示无法核实，不得当成成功也不能重做。 */
export const CADDY_APPLY_STATUSES = ["success", "failed", "unknown"] as const
export const CaddyApplyStatusSchema = z.enum(CADDY_APPLY_STATUSES)

/** 一次应用的结果；verified 表示运行配置里已核实到本次规则。 */
export const CaddyApplyResultSchema = z.object({
  message: z.string(),
  versionId: z.string().min(1),
  appliedAt: z.number(),
  ruleCount: z.number().int().min(0),
  verified: z.boolean(),
  backupFile: z.string().nullable(),
})

/** 应用请求提交规则草稿或完整配置文件正文。 */
export const CaddyApplyInputSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("rules"),
    rules: z.array(CaddyRuleInputSchema),
    expectedFingerprint: z.string().min(1),
  }),
  z.object({
    mode: z.literal("raw"),
    rawContent: z.string().max(1_000_000),
    expectedFingerprint: z.string().min(1),
  }),
])

export const CADDY_SERVICE_ACTIONS = ["start", "stop", "restart"] as const
export const CaddyServiceActionSchema = z.object({
  action: z.enum(CADDY_SERVICE_ACTIONS),
})
