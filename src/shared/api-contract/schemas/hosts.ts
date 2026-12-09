import { HOST_BEACON_APP, HOST_LIMITS } from "@shared/hosts"
import { z } from "zod"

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
})

export const UpdateLocalHostBodySchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(1, "主机名称不能为空")
    .max(HOST_LIMITS.maxNameLength),
})

export const RemoteHostSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  host: z.string(),
  port: z.number().int(),
  hasPassword: z.boolean(),
  source: HostSourceSchema,
  instanceId: z.string().nullable(),
  enabled: z.boolean(),
  position: z.number().int(),
  createdAt: z.number(),
  updatedAt: z.number(),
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
  password: z.string().max(HOST_LIMITS.maxPasswordLength).optional(),
  source: HostSourceSchema.default("manual"),
  instanceId: z.string().nullable().optional(),
  enabled: z.boolean().default(true),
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
  password: z.string().max(HOST_LIMITS.maxPasswordLength).optional(),
  enabled: z.boolean().optional(),
  position: z.number().int().min(0).optional(),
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
    password: z.string().max(HOST_LIMITS.maxPasswordLength).optional(),
    /** 编辑已有主机但未重新填写密码时，可传 hostId 复用已保存密码。 */
    existingHostId: z.string().trim().min(1).optional(),
  }),
])

export const HostTestResultSchema = z.object({
  reachable: z.boolean(),
  authenticated: z.boolean(),
  latencyMs: z.number().nullable(),
  instanceId: z.string().nullable(),
  displayName: z.string().nullable(),
  platform: z.string().nullable(),
  lanIp: z.string().nullable(),
  message: z.string(),
})

export const HostIdentityResponseSchema = z.object({
  instanceId: z.string(),
  displayName: z.string(),
  platform: z.string(),
  port: z.number().int(),
  lanIp: z.string().nullable(),
})
