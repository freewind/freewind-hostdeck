import { z } from "zod"

export const PROXY_EXIT_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/

export const ProxyExitProtocolSchema = z.enum(["socks5"])
export type ProxyExitProtocol = z.infer<typeof ProxyExitProtocolSchema>

export const ProxyExitIdParamsSchema = z.object({
  id: z
    .string()
    .regex(
      PROXY_EXIT_ID_PATTERN,
      "出口 ID 仅允许小写字母、数字与连字符（1–32 位）"
    ),
})

export const ProxyExitSchema = z.object({
  id: z.string(),
  name: z.string(),
  port: z.number().int().min(1024).max(65535),
  protocol: ProxyExitProtocolSchema,
  /** 对局域网暴露的完整代理地址（如 socks5://192.168.1.2:10001）。 */
  proxyUrl: z.string(),
  /** 当前底层代理引擎绑定的策略组名（Mihomo 模式下对应 listener.proxy）。 */
  engineTarget: z.string(),
  description: z.string(),
  /** 最近一次经由该出口本身（socks5h 远端 DNS）实测的真实出口信息。 */
  lastIp: z.string().nullable(),
  lastCountry: z.string().nullable(),
  lastCountryCode: z.string().nullable(),
  lastCity: z.string().nullable(),
  lastOrg: z.string().nullable(),
  lastCheckedAt: z.number().int().nullable(),
  lastError: z.string().nullable(),
  /** 最近一次经由该出口访问 Google 连通性测试的结果。 */
  lastCheckOk: z.boolean().nullable(),
  lastCheckLatencyMs: z.number().int().nullable(),
  lastCheckStatus: z.number().int().nullable(),
  lastCheckAt: z.number().int().nullable(),
  lastCheckError: z.string().nullable(),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
})
export type ProxyExit = z.infer<typeof ProxyExitSchema>

export const ProxyExitConflictSchema = z.object({
  ip: z.string(),
  exitIds: z.array(z.string()),
})
export type ProxyExitConflict = z.infer<typeof ProxyExitConflictSchema>

export const ProxyExitsOverviewSchema = z.object({
  exits: z.array(ProxyExitSchema),
  conflicts: z.array(ProxyExitConflictSchema),
  /** 当前宿主底层代理引擎可用的策略组名称，供下拉绑定防写错。 */
  availableTargets: z.array(z.string()),
  engineSupported: z.boolean(),
  publicHost: z.string(),
  activeProfileId: z.string().nullable(),
  activeProfileName: z.string().nullable(),
})
export type ProxyExitsOverview = z.infer<typeof ProxyExitsOverviewSchema>

export const UpsertProxyExitBodySchema = z.object({
  id: z
    .string()
    .trim()
    .regex(
      PROXY_EXIT_ID_PATTERN,
      "出口 ID 仅允许小写字母、数字与连字符（1–32 位）"
    ),
  name: z.string().trim().min(1, "请输入出口名称").max(64),
  port: z.number().int().min(1024, "端口需在 1024–65535 之间").max(65535),
  protocol: ProxyExitProtocolSchema.default("socks5"),
  engineTarget: z.string().trim().min(1, "请选择绑定的策略组").max(128),
  description: z.string().trim().max(300).default(""),
})
export type UpsertProxyExitBody = z.infer<typeof UpsertProxyExitBodySchema>

export const ProbeProxyExitsBodySchema = z.object({
  /** 不传或为空时探测全部出口。 */
  id: z.string().regex(PROXY_EXIT_ID_PATTERN).optional(),
})
export type ProbeProxyExitsBody = z.infer<typeof ProbeProxyExitsBodySchema>

export const ProxyExitProbeResultSchema = z.object({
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
export type ProxyExitProbeResult = z.infer<typeof ProxyExitProbeResultSchema>

export const ProbeProxyExitsResponseSchema = z.object({
  results: z.array(ProxyExitProbeResultSchema),
  conflicts: z.array(ProxyExitConflictSchema),
})
export type ProbeProxyExitsResponse = z.infer<
  typeof ProbeProxyExitsResponseSchema
>

export const CheckProxyExitsBodySchema = z.object({
  /** 不传或为空时测试全部出口。 */
  id: z.string().regex(PROXY_EXIT_ID_PATTERN).optional(),
})
export type CheckProxyExitsBody = z.infer<typeof CheckProxyExitsBodySchema>

export const ProxyExitCheckResultSchema = z.object({
  id: z.string(),
  ok: z.boolean(),
  targetUrl: z.string(),
  statusCode: z.number().int().nullable(),
  latencyMs: z.number().int().nullable(),
  checkedAt: z.number().int(),
  error: z.string().nullable(),
})
export type ProxyExitCheckResult = z.infer<typeof ProxyExitCheckResultSchema>

export const CheckProxyExitsResponseSchema = z.object({
  results: z.array(ProxyExitCheckResultSchema),
})
export type CheckProxyExitsResponse = z.infer<
  typeof CheckProxyExitsResponseSchema
>

export const ApplyProxyExitsResponseSchema = z.object({
  message: z.string(),
  listenerCount: z.number().int().nonnegative(),
  reloaded: z.boolean(),
  backupPath: z.string(),
  appliedAt: z.number().int(),
})
export type ApplyProxyExitsResponse = z.infer<
  typeof ApplyProxyExitsResponseSchema
>
