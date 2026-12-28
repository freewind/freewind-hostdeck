import { z } from "zod"

export const PROXY_LINE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/

export const ProxyLineProtocolSchema = z.enum(["socks5"])
export type ProxyLineProtocol = z.infer<typeof ProxyLineProtocolSchema>

export const ProxyLineIdParamsSchema = z.object({
  id: z
    .string()
    .regex(
      PROXY_LINE_ID_PATTERN,
      "线路 ID 仅允许小写字母、数字与连字符（1–32 位）"
    ),
})

export const ProxyLineSchema = z.object({
  id: z.string(),
  name: z.string(),
  port: z.number().int().min(1024).max(65535),
  protocol: ProxyLineProtocolSchema,
  /** 对局域网暴露的完整代理地址（如 socks5://192.168.1.2:10001）。 */
  proxyUrl: z.string(),
  /** 当前底层代理引擎绑定的策略组名（Mihomo 模式下对应 listener.proxy）。 */
  engineTarget: z.string(),
  description: z.string(),
  /** 最近一次经由该线路本身（socks5h 远端 DNS）实测的真实出口信息。 */
  lastIp: z.string().nullable(),
  lastCountry: z.string().nullable(),
  lastCountryCode: z.string().nullable(),
  lastCity: z.string().nullable(),
  lastOrg: z.string().nullable(),
  lastCheckedAt: z.number().int().nullable(),
  lastError: z.string().nullable(),
  /** 最近一次经由该线路访问 Google 连通性测试的结果。 */
  lastCheckOk: z.boolean().nullable(),
  lastCheckLatencyMs: z.number().int().nullable(),
  lastCheckStatus: z.number().int().nullable(),
  lastCheckAt: z.number().int().nullable(),
  lastCheckError: z.string().nullable(),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
})
export type ProxyLine = z.infer<typeof ProxyLineSchema>

export const ProxyLineConflictSchema = z.object({
  ip: z.string(),
  lineIds: z.array(z.string()),
})
export type ProxyLineConflict = z.infer<typeof ProxyLineConflictSchema>

export const ProxyLinesOverviewSchema = z.object({
  lines: z.array(ProxyLineSchema),
  conflicts: z.array(ProxyLineConflictSchema),
  /** 当前宿主底层代理引擎可用的策略组名称，供下拉绑定防写错。 */
  availableTargets: z.array(z.string()),
  engineSupported: z.boolean(),
  publicHost: z.string(),
  activeProfileId: z.string().nullable(),
  activeProfileName: z.string().nullable(),
})
export type ProxyLinesOverview = z.infer<typeof ProxyLinesOverviewSchema>

export const UpsertProxyLineBodySchema = z.object({
  id: z
    .string()
    .trim()
    .regex(
      PROXY_LINE_ID_PATTERN,
      "线路 ID 仅允许小写字母、数字与连字符（1–32 位）"
    ),
  name: z.string().trim().min(1, "请输入线路名称").max(64),
  port: z.number().int().min(1024, "端口需在 1024–65535 之间").max(65535),
  protocol: ProxyLineProtocolSchema.default("socks5"),
  engineTarget: z.string().trim().min(1, "请选择绑定的策略组").max(128),
  description: z.string().trim().max(300).default(""),
})
export type UpsertProxyLineBody = z.infer<typeof UpsertProxyLineBodySchema>

export const ProbeProxyLinesBodySchema = z.object({
  /** 不传或为空时探测全部线路。 */
  id: z.string().regex(PROXY_LINE_ID_PATTERN).optional(),
})
export type ProbeProxyLinesBody = z.infer<typeof ProbeProxyLinesBodySchema>

export const ProxyLineProbeResultSchema = z.object({
  id: z.string(),
  ok: z.boolean(),
  ip: z.string().nullable(),
  country: z.string().nullable(),
  countryCode: z.string().nullable(),
  city: z.string().nullable(),
  org: z.string().nullable(),
  checkedAt: z.number().int(),
  error: z.string().nullable(),
})
export type ProxyLineProbeResult = z.infer<typeof ProxyLineProbeResultSchema>

export const ProbeProxyLinesResponseSchema = z.object({
  results: z.array(ProxyLineProbeResultSchema),
  conflicts: z.array(ProxyLineConflictSchema),
})
export type ProbeProxyLinesResponse = z.infer<
  typeof ProbeProxyLinesResponseSchema
>

export const CheckProxyLinesBodySchema = z.object({
  /** 不传或为空时测试全部线路。 */
  id: z.string().regex(PROXY_LINE_ID_PATTERN).optional(),
})
export type CheckProxyLinesBody = z.infer<typeof CheckProxyLinesBodySchema>

export const ProxyLineCheckResultSchema = z.object({
  id: z.string(),
  ok: z.boolean(),
  targetUrl: z.string(),
  statusCode: z.number().int().nullable(),
  latencyMs: z.number().int().nullable(),
  checkedAt: z.number().int(),
  error: z.string().nullable(),
})
export type ProxyLineCheckResult = z.infer<typeof ProxyLineCheckResultSchema>

export const CheckProxyLinesResponseSchema = z.object({
  results: z.array(ProxyLineCheckResultSchema),
})
export type CheckProxyLinesResponse = z.infer<
  typeof CheckProxyLinesResponseSchema
>

export const ApplyProxyLinesResponseSchema = z.object({
  message: z.string(),
  listenerCount: z.number().int().nonnegative(),
  reloaded: z.boolean(),
  backupPath: z.string(),
  appliedAt: z.number().int(),
})
export type ApplyProxyLinesResponse = z.infer<
  typeof ApplyProxyLinesResponseSchema
>
