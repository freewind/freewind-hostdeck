import { z } from "zod"

export const GLOBAL_DISK_WARN_PERCENT = 80
export const GLOBAL_DISK_CRITICAL_PERCENT = 90

export const GlobalAlertSeveritySchema = z.enum(["critical", "warning", "info"])

export const GlobalAlertActionSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("unban_fail2ban"),
    jail: z.string(),
    ip: z.string(),
  }),
  z.object({
    kind: z.literal("restart_xray"),
  }),
  z.object({
    kind: z.literal("restart_wireguard"),
    name: z.string(),
  }),
])

export const GlobalAlertSchema = z.object({
  id: z.string(),
  hostId: z.string(),
  hostName: z.string(),
  severity: GlobalAlertSeveritySchema,
  category: z.enum([
    "offline",
    "disk",
    "service",
    "fail2ban",
    "ssh",
    "version",
  ]),
  title: z.string(),
  detail: z.string(),
  /** 点击「前往处理」时跳转的单机功能页标识。 */
  targetFeature: z.string(),
  action: GlobalAlertActionSchema.nullable(),
})

export const GlobalHostDiskSchema = z.object({
  hostId: z.string(),
  hostName: z.string(),
  name: z.string(),
  mount: z.string(),
  totalBytes: z.number().nonnegative(),
  usedBytes: z.number().nonnegative(),
  freeBytes: z.number().nonnegative(),
  usedPercent: z.number().min(0).max(100),
  level: z.enum(["ok", "warn", "critical"]),
})

export const GlobalHostSecuritySummarySchema = z.object({
  wireguardInterfaces: z.number().int().nonnegative(),
  wireguardActive: z.number().int().nonnegative(),
  wireguardPeersOnline: z.number().int().nonnegative(),
  wireguardPeersTotal: z.number().int().nonnegative(),
  xrayServiceState: z.string().nullable(),
  fail2banServiceState: z.string().nullable(),
  fail2banBannedCount: z.number().int().nonnegative(),
  fail2banBannedIps: z.array(
    z.object({
      jail: z.string(),
      ip: z.string(),
    })
  ),
  sshPasswordAuth: z.string().nullable(),
  sshPermitRootLogin: z.string().nullable(),
  nftablesServiceState: z.string().nullable(),
  ipForwardEnabled: z.boolean().nullable(),
})

export const GlobalHostSnapshotSchema = z.object({
  id: z.string(),
  name: z.string(),
  isLocal: z.boolean(),
  hostAddress: z.string().nullable(),
  reachable: z.boolean(),
  latencyMs: z.number().nonnegative().nullable(),
  error: z.string().nullable(),
  platform: z.string().nullable(),
  osVersion: z.string().nullable(),
  model: z.string().nullable(),
  uptimeSeconds: z.number().nonnegative().nullable(),
  cpuLoad1: z.number().nonnegative().nullable(),
  cpuCoreCount: z.number().int().nonnegative().nullable(),
  memoryTotalBytes: z.number().nonnegative().nullable(),
  memoryUsedBytes: z.number().nonnegative().nullable(),
  memoryUsedPercent: z.number().min(0).max(100).nullable(),
  memoryPressureLevel: z.enum(["ok", "warn", "high"]).nullable(),
  networkDownloadRate: z.number().nonnegative().nullable(),
  networkUploadRate: z.number().nonnegative().nullable(),
  disks: z.array(GlobalHostDiskSchema),
  /** 最紧张的那块挂载盘使用率；无磁盘数据时为 null。 */
  maxDiskUsedPercent: z.number().min(0).max(100).nullable(),
  /** 远端是否支持较新的 /api/wireguard/overview 接口；false 表示版本较旧。 */
  wireguardSupported: z.boolean().nullable(),
  security: GlobalHostSecuritySummarySchema.nullable(),
  /** 仅针对该主机单次探测的非致命警告。 */
  warnings: z.array(z.string()),
})

export const GlobalOverviewSummarySchema = z.object({
  totalHosts: z.number().int().nonnegative(),
  onlineHosts: z.number().int().nonnegative(),
  offlineHosts: z.number().int().nonnegative(),
  outdatedHosts: z.number().int().nonnegative(),
  totalDiskBytes: z.number().nonnegative(),
  usedDiskBytes: z.number().nonnegative(),
  freeDiskBytes: z.number().nonnegative(),
  maxDiskUsedPercent: z.number().min(0).max(100).nullable(),
  totalBannedIps: z.number().int().nonnegative(),
  criticalAlerts: z.number().int().nonnegative(),
  warningAlerts: z.number().int().nonnegative(),
  infoAlerts: z.number().int().nonnegative(),
})

export const GlobalOverviewSchema = z.object({
  sampledAt: z.number().int(),
  diskWarnPercent: z.number().int(),
  diskCriticalPercent: z.number().int(),
  summary: GlobalOverviewSummarySchema,
  hosts: z.array(GlobalHostSnapshotSchema),
  disks: z.array(GlobalHostDiskSchema),
  alerts: z.array(GlobalAlertSchema),
})
