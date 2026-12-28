import {
  HOST_BEACON_APP,
  HOST_ICON_COLOR_KEYS,
  HOST_ICON_KEYS,
  HOST_LIMITS,
  HOST_NETWORK_KINDS,
} from "@shared/hosts"
import { z } from "zod"

export const HostIconKeySchema = z.enum(HOST_ICON_KEYS)
export const HostIconColorSchema = z.enum(HOST_ICON_COLOR_KEYS)
export const HostNetworkKindSchema = z.enum(HOST_NETWORK_KINDS)

export const HostSourceSchema = z.enum(["manual", "lan"])

export const HostInterfaceOptionSchema = z.object({
  interfaceName: z.string(),
  address: z.string(),
  recommended: z.boolean(),
})

export const LocalHostInfoSchema = z.object({
  id: z.literal("local"),
  instanceId: z.string(),
  displayName: z.string(),
  listenHost: z.string(),
  port: z.number().int(),
  primaryIp: z.string().nullable(),
  interfaces: z.array(HostInterfaceOptionSchema),
  expiresAt: z.number().int().nullable(),
  icon: HostIconKeySchema.nullable(),
  iconColor: HostIconColorSchema.nullable(),
  networkKind: HostNetworkKindSchema.nullable(),
})

export const UpdateLocalHostBodySchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(1, "主机名称不能为空")
    .max(HOST_LIMITS.maxNameLength),
  expiresAt: z.number().int().nullable().optional(),
  icon: HostIconKeySchema.nullable().optional(),
  iconColor: HostIconColorSchema.nullable().optional(),
  networkKind: HostNetworkKindSchema.nullable().optional(),
})

export const RemoteHostSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  host: z.string(),
  port: z.number().int(),
  source: HostSourceSchema,
  instanceId: z.string().nullable(),
  enabled: z.boolean(),
  position: z.number().int(),
  createdAt: z.number(),
  updatedAt: z.number(),
  expiresAt: z.number().int().nullable(),
  icon: HostIconKeySchema.nullable(),
  iconColor: HostIconColorSchema.nullable(),
  networkKind: HostNetworkKindSchema.nullable(),
})

export const DiscoveredHostItemSchema = z.object({
  instanceId: z.string(),
  name: z.string(),
  ip: z.string(),
  port: z.number().int(),
  platform: z.string().nullable(),
  alreadyAddedHostId: z.string().nullable(),
  lastSeenAt: z.number(),
})

export const HostsOverviewResponseSchema = z.object({
  local: LocalHostInfoSchema,
  hosts: z.array(RemoteHostSummarySchema),
  /** 全局统一主机顺序键（含本机 instanceId 与远程 host 稳定键）。 */
  hostOrder: z.array(z.string()).default([]),
  discovered: z.array(DiscoveredHostItemSchema),
  scannedSubnets: z.array(z.string()),
  lastScannedAt: z.number().nullable(),
})

export const HostsDiscoverResponseSchema = z.object({
  discovered: z.array(DiscoveredHostItemSchema),
  scannedSubnets: z.array(z.string()),
  scannedAt: z.number(),
})

export const HostBeaconResponseSchema = z.object({
  app: z.literal(HOST_BEACON_APP),
  instanceId: z.string(),
  displayName: z.string(),
  platform: z.string(),
  runtimeToken: z.string(),
})

export const CreateHostBodySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "请输入主机名称")
    .max(HOST_LIMITS.maxNameLength),
  host: z
    .string()
    .trim()
    .min(1, "请输入主机 IP 或域名")
    .max(HOST_LIMITS.maxHostLength),
  port: z.number().int().min(HOST_LIMITS.minPort).max(HOST_LIMITS.maxPort),
  source: HostSourceSchema.default("manual"),
  instanceId: z.string().nullable().optional(),
  enabled: z.boolean().default(true),
  expiresAt: z.number().int().nullable().optional(),
  icon: HostIconKeySchema.nullable().optional(),
  iconColor: HostIconColorSchema.nullable().optional(),
  networkKind: HostNetworkKindSchema.nullable().optional(),
})

export const UpdateHostBodySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "请输入主机名称")
    .max(HOST_LIMITS.maxNameLength)
    .optional(),
  host: z
    .string()
    .trim()
    .min(1, "请输入主机 IP 或域名")
    .max(HOST_LIMITS.maxHostLength)
    .optional(),
  port: z
    .number()
    .int()
    .min(HOST_LIMITS.minPort)
    .max(HOST_LIMITS.maxPort)
    .optional(),
  /** 传 undefined 保留原密码；传空串可清空密码；传非空串则更新密码。 */
  enabled: z.boolean().optional(),
  position: z.number().int().min(0).optional(),
  expiresAt: z.number().int().nullable().optional(),
  icon: HostIconKeySchema.nullable().optional(),
  iconColor: HostIconColorSchema.nullable().optional(),
  networkKind: HostNetworkKindSchema.nullable().optional(),
})

export const HostIdPathParamsSchema = z.object({
  hostId: z.string().trim().min(1),
})

export const TestHostBodySchema = z.union([
  z.object({
    hostId: z.string().trim().min(1),
  }),
  z.object({
    host: z
      .string()
      .trim()
      .min(1, "请输入主机 IP 或域名")
      .max(HOST_LIMITS.maxHostLength),
    port: z.number().int().min(HOST_LIMITS.minPort).max(HOST_LIMITS.maxPort),
  }),
])

export const HostTestResultSchema = z.object({
  reachable: z.boolean(),
  latencyMs: z.number().nullable(),
  instanceId: z.string().nullable(),
  displayName: z.string().nullable(),
  platform: z.string().nullable(),
  lanIp: z.string().nullable(),
  message: z.string(),
})

export const HostStatusItemSchema = z.object({
  id: z.string(),
  reachable: z.boolean(),
  latencyMs: z.number().nullable(),
  platform: z.string().nullable(),
})

export const HostsStatusResponseSchema = z.object({
  checkedAt: z.number(),
  localPlatform: z.string(),
  hosts: z.array(HostStatusItemSchema),
})

export const HostIdentityResponseSchema = z.object({
  instanceId: z.string(),
  displayName: z.string(),
  platform: z.string(),
  port: z.number().int(),
  lanIp: z.string().nullable(),
})

export const UpdateHostOrderBodySchema = z.object({
  /** 全局统一顺序键（优先 instanceId，缺失时回退 host:port）。 */
  order: z.array(z.string().min(1)).max(HOST_LIMITS.maxRemoteHosts + 8),
  /** 由其他节点同步写入时为 true，避免广播死循环。 */
  fromSync: z.boolean().optional(),
})

export const UpdateHostOrderResponseSchema = z.object({
  order: z.array(z.string()),
  syncedHosts: z.array(z.string()),
  failedHosts: z.array(
    z.object({
      name: z.string(),
      reason: z.string(),
    })
  ),
})

export const HostSyncItemSchema = z.object({
  host: z.string().min(1).max(HOST_LIMITS.maxHostLength),
  port: z.number().int().min(HOST_LIMITS.minPort).max(HOST_LIMITS.maxPort),
  name: z.string().trim().min(1).max(HOST_LIMITS.maxNameLength),
  source: HostSourceSchema,
  instanceId: z.string().nullable().default(null),
  enabled: z.boolean(),
  position: z.number().int().min(0),
  expiresAt: z.number().int().nullable(),
  icon: HostIconKeySchema.nullable(),
  iconColor: HostIconColorSchema.nullable(),
  networkKind: HostNetworkKindSchema.nullable(),
})

export const HostSyncSnapshotSchema = z.object({
  version: z.number().int().min(0),
  /** 本机最近一次主机配置变更时间（毫秒）；同步应用后沿用源端时间，避免显得比源端更新。 */
  updatedAt: z.number().int().min(0),
  /** 对规范化后的 hosts 与 hostOrder 计算的 SHA-256 摘要（不含 version/updatedAt）。 */
  digest: z.string().min(1),
  hosts: z.array(HostSyncItemSchema),
  /** 按 host:port 存储的统一主机顺序。 */
  hostOrder: z.array(z.string().min(1)).max(HOST_LIMITS.maxRemoteHosts + 8),
})

export const PutHostSyncBodySchema = z.object({
  snapshot: HostSyncSnapshotSchema,
  /** 乐观锁基线：目标主机当前配置 digest 必须等于此值，否则 409 拒绝覆盖。 */
  expectedDigest: z.string().min(1),
})

export const PutHostSyncResponseSchema = z.object({
  applied: z.boolean(),
  version: z.number().int().min(0),
  digest: z.string(),
  previousDigest: z.string(),
})
