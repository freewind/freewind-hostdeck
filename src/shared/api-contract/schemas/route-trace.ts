import { z } from "../openapi"

export const ROUTE_TRACE_ENGINES = [
  "nexttrace",
  "mtr",
  "traceroute",
  "traceroute6",
] as const
export type RouteTraceEngine = (typeof ROUTE_TRACE_ENGINES)[number]

export const ROUTE_TRACE_MODES = ["trace", "mtr"] as const
export type RouteTraceMode = (typeof ROUTE_TRACE_MODES)[number]

export const ROUTE_TRACE_PROTOCOLS = ["icmp", "tcp", "udp"] as const
export type RouteTraceProtocol = (typeof ROUTE_TRACE_PROTOCOLS)[number]

export const ROUTE_TRACE_TARGET_GROUPS = [
  "internal",
  "domestic",
  "global",
] as const
export type RouteTraceTargetGroup = (typeof ROUTE_TRACE_TARGET_GROUPS)[number]

export const ROUTE_TRACE_SEGMENT_KINDS = [
  "lan",
  "tunnel",
  "domestic",
  "exit",
  "international",
  "target",
  "unknown",
] as const
export type RouteTraceSegmentKind = (typeof ROUTE_TRACE_SEGMENT_KINDS)[number]

export const ROUTE_TRACE_QUALITY_VALUES = [
  "premium",
  "optimized",
  "standard",
  "neutral",
] as const
export type RouteTraceQuality = (typeof ROUTE_TRACE_QUALITY_VALUES)[number]

export const RouteTraceEngineInfoSchema = z.object({
  id: z.enum(ROUTE_TRACE_ENGINES),
  label: z.string(),
  available: z.boolean(),
  path: z.string().nullable(),
  supportsMtr: z.boolean(),
  supportsTcpUdp: z.boolean(),
  supportsBuiltInGeo: z.boolean(),
  installHint: z.string(),
})

export type RouteTraceEngineInfo = z.infer<typeof RouteTraceEngineInfoSchema>

export const RouteTraceQuickTargetSchema = z.object({
  id: z.string(),
  label: z.string(),
  target: z.string(),
  group: z.enum(ROUTE_TRACE_TARGET_GROUPS),
  description: z.string(),
  /** 若目标对应已登记的 HostDeck 主机，填入 hostId 以支持一键双向互测。 */
  hostId: z.string().nullable(),
  /** 若为互测目标，填入回程测当前主机应使用的地址（如有）。 */
  isGateway: z.boolean().optional(),
})

export type RouteTraceQuickTarget = z.infer<typeof RouteTraceQuickTargetSchema>

export const RouteTraceExitInfoSchema = z.object({
  ip: z.string().nullable(),
  country: z.string().nullable(),
  countryCode: z.string().nullable(),
  region: z.string().nullable(),
  city: z.string().nullable(),
  asn: z.string().nullable(),
  org: z.string().nullable(),
  isp: z.string().nullable(),
  lineTag: z
    .object({
      label: z.string(),
      glossaryId: z.string(),
      quality: z.enum(ROUTE_TRACE_QUALITY_VALUES),
    })
    .nullable(),
  checkedAt: z.number(),
  error: z.string().nullable(),
})

export type RouteTraceExitInfo = z.infer<typeof RouteTraceExitInfoSchema>

export const RouteTraceOverviewSchema = z.object({
  hostname: z.string(),
  platform: z.string(),
  primaryEngine: z.enum(ROUTE_TRACE_ENGINES).nullable(),
  engines: z.array(RouteTraceEngineInfoSchema),
  defaultGateways: z.array(z.string()),
  dnsServers: z.array(z.string()),
  tunnelInterfaces: z.array(z.string()),
  localIps: z.array(z.string()),
  quickTargets: z.array(RouteTraceQuickTargetSchema),
  cachedExit: RouteTraceExitInfoSchema.nullable(),
  note: z.string().nullable(),
})

export type RouteTraceOverview = z.infer<typeof RouteTraceOverviewSchema>

export const RouteTraceRunBodySchema = z.object({
  target: z.string().trim().min(1).max(255),
  mode: z.enum(ROUTE_TRACE_MODES).default("trace"),
  protocol: z.enum(ROUTE_TRACE_PROTOCOLS).default("icmp"),
  port: z.number().int().min(1).max(65535).optional(),
  maxHops: z.number().int().min(1).max(40).default(24),
  count: z.number().int().min(1).max(20).default(6),
})

export type RouteTraceRunBody = z.infer<typeof RouteTraceRunBodySchema>

export const RouteTraceHopTagSchema = z.object({
  label: z.string(),
  glossaryId: z.string(),
  quality: z.enum(ROUTE_TRACE_QUALITY_VALUES),
})

export const RouteTraceHopBranchSchema = z.object({
  ip: z.string(),
  hostname: z.string().nullable(),
  country: z.string().nullable(),
  countryCode: z.string().nullable(),
  city: z.string().nullable(),
  asn: z.string().nullable(),
  org: z.string().nullable(),
  hostLabel: z.string().nullable(),
  tag: RouteTraceHopTagSchema.nullable(),
})

export type RouteTraceHopBranch = z.infer<typeof RouteTraceHopBranchSchema>

export const RouteTraceHopSchema = z.object({
  hop: z.number().int().min(1),
  /** 是否全部探测超时（* * *）。 */
  timeout: z.boolean(),
  /** 该跳经过的所有 IP（超过 1 个即存在 ECMP 多路径负载均衡）。 */
  branches: z.array(RouteTraceHopBranchSchema),
  /** 原始单次或轮询 RTT 采样（ms）。 */
  rttsMs: z.array(z.number()),
  avgMs: z.number().nullable(),
  minMs: z.number().nullable(),
  maxMs: z.number().nullable(),
  jitterMs: z.number().nullable(),
  lossPct: z.number().nullable(),
  /** 若中间跳丢包或超时，而终点正常到达，标为 true（ICMP 限速假丢包）。 */
  likelyRateLimited: z.boolean(),
  segmentKind: z.enum(ROUTE_TRACE_SEGMENT_KINDS),
  /** 指向的百科词条 ID（点标签可就地展开解释）。 */
  glossaryIds: z.array(z.string()),
})

export type RouteTraceHop = z.infer<typeof RouteTraceHopSchema>

export const RouteTraceSegmentSchema = z.object({
  kind: z.enum(ROUTE_TRACE_SEGMENT_KINDS),
  label: z.string(),
  startHop: z.number().int(),
  endHop: z.number().int(),
  hopCount: z.number().int(),
  avgMs: z.number().nullable(),
  detail: z.string(),
  quality: z.enum(ROUTE_TRACE_QUALITY_VALUES),
  glossaryId: z.string().nullable(),
})

export type RouteTraceSegment = z.infer<typeof RouteTraceSegmentSchema>

export const RouteTraceSummarySchema = z.object({
  headline: z.string(),
  lineLabels: z.array(RouteTraceHopTagSchema),
  reachedTarget: z.boolean(),
  totalHops: z.number().int(),
  finalLatencyMs: z.number().nullable(),
  finalLossPct: z.number().nullable(),
  suspectedDetour: z.boolean(),
  detourReason: z.string().nullable(),
  hasEcmp: z.boolean(),
  rateLimitedHopCount: z.number().int(),
  segments: z.array(RouteTraceSegmentSchema),
  scope: z.enum(["internal", "domestic", "international", "unknown"]),
})

export type RouteTraceSummary = z.infer<typeof RouteTraceSummarySchema>

export const RouteTraceResultSchema = z.object({
  id: z.string(),
  sourceHostname: z.string(),
  target: z.string(),
  resolvedIp: z.string().nullable(),
  mode: z.enum(ROUTE_TRACE_MODES),
  protocol: z.enum(ROUTE_TRACE_PROTOCOLS),
  engine: z.enum(ROUTE_TRACE_ENGINES),
  durationMs: z.number(),
  executedAt: z.number(),
  mapUrl: z.string().nullable(),
  hops: z.array(RouteTraceHopSchema),
  summary: RouteTraceSummarySchema,
  warning: z.string().nullable(),
})

export type RouteTraceResult = z.infer<typeof RouteTraceResultSchema>

export const RouteTraceHistoryResponseSchema = z.object({
  items: z.array(RouteTraceResultSchema),
})

export type RouteTraceHistoryResponse = z.infer<
  typeof RouteTraceHistoryResponseSchema
>

export const ProbeRouteTraceExitBodySchema = z.object({
  refresh: z.boolean().optional(),
})

export type ProbeRouteTraceExitBody = z.infer<
  typeof ProbeRouteTraceExitBodySchema
>

export const ProbeRouteTraceExitResponseSchema = z.object({
  ipv4: RouteTraceExitInfoSchema.nullable(),
  ipv6: RouteTraceExitInfoSchema.nullable(),
})

export type ProbeRouteTraceExitResponse = z.infer<
  typeof ProbeRouteTraceExitResponseSchema
>
