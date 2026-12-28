import { z } from "zod"
import {
  FsIndexMountsResponseSchema,
  FsIndexSettingsSchema,
  FsIndexStatusSchema,
} from "./fs-index"
import { HardwareOverviewSchema } from "./hardware"
import {
  StoreAppSchema,
  StoreConfigSchema,
  StoreLocalStatusResponseSchema,
  StoreStorageStatusSchema,
} from "./store"
import { ToolsOverviewSchema } from "./tools"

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
    "expiry",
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
  hysteria2ServiceState: z.string().nullable().optional(),
  congestionControl: z.string().nullable().optional(),
  defaultQdisc: z.string().nullable().optional(),
  rmemMaxBytes: z.number().int().nullable().optional(),
  wmemMaxBytes: z.number().int().nullable().optional(),
  tcpRetransPercent: z.number().min(0).max(100).nullable().optional(),
  journaldUsageText: z.string().nullable().optional(),
  journaldMaxUse: z.string().nullable().optional(),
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
  /** 远端是否支持较新的 /api/wireguard/overview 接口；false 表示能力缺失。 */
  wireguardSupported: z.boolean().nullable(),
  /** 远端 /api/health 上报的版本号；null 表示旧版未上报。 */
  version: z.string().nullable(),
  /** 远端 /api/health 上报的构建时间（毫秒）；null 表示旧版未上报。 */
  builtAt: z.number().int().nullable(),
  /** 与控制端本机版本的对比结论。 */
  versionStatus: z.enum(["match", "outdated", "newer", "mismatch"]).nullable(),
  security: GlobalHostSecuritySummarySchema.nullable(),
  /** 仅针对该主机单次探测的非致命警告。 */
  warnings: z.array(z.string()),
  /** 主机到期时间戳（毫秒）；null 表示无到期。 */
  expiresAt: z.number().int().nullable(),
  /** 自定义图标标识与颜色标识。 */
  icon: z.string().nullable(),
  iconColor: z.string().nullable(),
})

export const GlobalOverviewSummarySchema = z.object({
  totalHosts: z.number().int().nonnegative(),
  onlineHosts: z.number().int().nonnegative(),
  offlineHosts: z.number().int().nonnegative(),
  outdatedHosts: z.number().int().nonnegative(),
  expiringSoonHosts: z.number().int().nonnegative(),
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

export const GlobalHardwareHostSchema = z.object({
  id: z.string(),
  name: z.string(),
  isLocal: z.boolean(),
  hostAddress: z.string().nullable(),
  reachable: z.boolean(),
  error: z.string().nullable(),
  hardware: HardwareOverviewSchema.nullable(),
})

export const GlobalHardwareResponseSchema = z.object({
  sampledAt: z.number().int(),
  hosts: z.array(GlobalHardwareHostSchema),
})

export const GlobalPortEntrySchema = z.object({
  port: z.number().int().positive(),
  protocol: z.enum(["TCP", "UDP"]),
  processName: z.string(),
  address: z.string(),
  /** true 表示监听全网卡（* / 0.0.0.0 / ::），false 表示仅本机或指定 IP。 */
  exposed: z.boolean(),
})

export const GlobalPortsHostSchema = z.object({
  id: z.string(),
  name: z.string(),
  isLocal: z.boolean(),
  hostAddress: z.string().nullable(),
  reachable: z.boolean(),
  error: z.string().nullable(),
  ports: z.array(GlobalPortEntrySchema),
})

export const GlobalPortsResponseSchema = z.object({
  sampledAt: z.number().int(),
  hosts: z.array(GlobalPortsHostSchema),
})

export const GlobalServiceEntrySchema = z.object({
  /** 归一化后的简名（如去掉 .service 后缀），方便跨机同排对比。 */
  key: z.string(),
  label: z.string(),
  domain: z.enum(["user", "global", "system"]),
  state: z.enum(["running", "stopped", "failed", "disabled"]),
  loaded: z.boolean(),
  listeningPorts: z.array(z.number().int().positive()),
})

export const GlobalServicesHostSchema = z.object({
  id: z.string(),
  name: z.string(),
  isLocal: z.boolean(),
  hostAddress: z.string().nullable(),
  reachable: z.boolean(),
  error: z.string().nullable(),
  services: z.array(GlobalServiceEntrySchema),
})

export const GlobalServicesResponseSchema = z.object({
  sampledAt: z.number().int(),
  hosts: z.array(GlobalServicesHostSchema),
})

export const GlobalNetworkInterfaceSummarySchema = z.object({
  name: z.string(),
  mac: z.string().nullable(),
  state: z.string().nullable(),
  mtu: z.number().nullable(),
  ipv4: z.array(z.string()),
  ipv6: z.array(z.string()),
})

export const GlobalNetworkHostSchema = z.object({
  id: z.string(),
  name: z.string(),
  isLocal: z.boolean(),
  hostAddress: z.string().nullable(),
  reachable: z.boolean(),
  error: z.string().nullable(),
  platform: z.string().nullable(),
  backend: z.string().nullable(),
  hostname: z.string().nullable(),
  defaultGateways: z.array(z.string()),
  dnsServers: z.array(z.string()),
  dnsSearch: z.array(z.string()),
  tunnelInterfaces: z.array(z.string()),
  interfaces: z.array(GlobalNetworkInterfaceSummarySchema),
})

export const GlobalNetworkResponseSchema = z.object({
  sampledAt: z.number().int(),
  hosts: z.array(GlobalNetworkHostSchema),
})

export const GlobalFeatureEntrySchema = z.object({
  key: z.string(),
  label: z.string(),
  available: z.boolean(),
  enabled: z.boolean(),
  reason: z.string().nullable(),
})

export const GlobalFeaturesHostSchema = z.object({
  id: z.string(),
  name: z.string(),
  isLocal: z.boolean(),
  hostAddress: z.string().nullable(),
  reachable: z.boolean(),
  error: z.string().nullable(),
  osLabel: z.string().nullable(),
  platform: z.string().nullable(),
  homeDir: z.string().nullable(),
  features: z.array(GlobalFeatureEntrySchema),
})

export const GlobalFeaturesResponseSchema = z.object({
  sampledAt: z.number().int(),
  hosts: z.array(GlobalFeaturesHostSchema),
})

export const GlobalFsIndexHostSchema = z.object({
  id: z.string(),
  name: z.string(),
  isLocal: z.boolean(),
  hostAddress: z.string().nullable(),
  reachable: z.boolean(),
  error: z.string().nullable(),
  status: FsIndexStatusSchema.nullable(),
  settings: FsIndexSettingsSchema.nullable(),
  mounts: FsIndexMountsResponseSchema.nullable(),
  warnings: z.array(z.string()),
})

export const GlobalFsIndexResponseSchema = z.object({
  sampledAt: z.number().int(),
  hosts: z.array(GlobalFsIndexHostSchema),
})

export const GlobalToolsHostSchema = z.object({
  id: z.string(),
  name: z.string(),
  isLocal: z.boolean(),
  hostAddress: z.string().nullable(),
  reachable: z.boolean(),
  error: z.string().nullable(),
  overview: ToolsOverviewSchema.nullable(),
})

export const GlobalToolsResponseSchema = z.object({
  sampledAt: z.number().int(),
  hosts: z.array(GlobalToolsHostSchema),
})

export const GlobalStoreHostSchema = z.object({
  id: z.string(),
  name: z.string(),
  isLocal: z.boolean(),
  hostAddress: z.string().nullable(),
  reachable: z.boolean(),
  error: z.string().nullable(),
  sourceMode: z.enum(["local", "remote", "unconfigured"]).nullable(),
  sourceUrl: z.string().nullable(),
  config: StoreConfigSchema.nullable(),
  storageStatus: StoreStorageStatusSchema.nullable(),
  localStatus: StoreLocalStatusResponseSchema.nullable(),
  warnings: z.array(z.string()),
})

export const GlobalStoreResponseSchema = z.object({
  sampledAt: z.number().int(),
  sourceHostId: z.string().nullable(),
  sourceUrl: z.string().nullable(),
  storageStatus: StoreStorageStatusSchema.nullable(),
  apps: z.array(StoreAppSchema),
  hosts: z.array(GlobalStoreHostSchema),
})

export const GlobalSpeedtestBodySchema = z.object({
  /** 发起测速的源主机 ID（默认 local）。 */
  sourceHostId: z.string().min(1).default("local"),
  /** 目标主机 ID。 */
  targetHostId: z.string().min(1),
  /** 单向传输字节数（默认 100 MiB）。 */
  bytes: z
    .number()
    .int()
    .min(1024 * 1024)
    .max(512 * 1024 * 1024)
    .default(100 * 1024 * 1024),
  /** HTTP Ping 采样次数。 */
  pingCount: z.number().int().min(1).max(20).default(5),
  /** true 时仅执行 Ping，跳过上传/下载传输。 */
  pingOnly: z.boolean().default(false),
})

export const SpeedtestTransferSchema = z.object({
  bytes: z.number().int().nonnegative(),
  durationMs: z.number().nonnegative(),
  mbps: z.number().nonnegative(),
  mBytesPerSec: z.number().nonnegative(),
})

export const GlobalSpeedtestResultSchema = z.object({
  testedAt: z.number().int(),
  sourceHostId: z.string(),
  sourceName: z.string(),
  targetHostId: z.string(),
  targetName: z.string(),
  targetAddress: z.string(),
  pingSamplesMs: z.array(z.number().nonnegative()),
  pingMinMs: z.number().nonnegative().nullable(),
  pingAvgMs: z.number().nonnegative().nullable(),
  pingMaxMs: z.number().nonnegative().nullable(),
  download: SpeedtestTransferSchema.nullable(),
  upload: SpeedtestTransferSchema.nullable(),
  error: z.string().nullable(),
})

export const SelfDeployRuntimeModeSchema = z.enum(["bundle", "source"])

export const SelfDeployRestartMethodSchema = z.enum([
  "launchd",
  "systemd-exit",
  "process-exit",
  "none",
])

export const SelfDeployBuildTargetSchema = z.enum(["single", "android", "all"])

export const SelfDeployBuildBodySchema = z.object({
  target: SelfDeployBuildTargetSchema.default("single"),
})

export const SelfDeployTargetKindSchema = z.enum(["single", "android"])

export const SelfDeployNodeInfoSchema = z.object({
  /** 进程当前运行的版本号。 */
  version: z.string(),
  /** 进程当前运行版本的构建时间戳（毫秒）；未注入时为 null。 */
  builtAt: z.number().int().nullable(),
  platform: z.string(),
  runtimeMode: SelfDeployRuntimeModeSchema,
  /** 单文件包路径（bundle 模式为自身 js 文件，source 模式为 dist-router/hostdeck.mjs）。 */
  bundlePath: z.string(),
  bundleAvailable: z.boolean(),
  bundleSize: z.number().int().nonnegative().nullable(),
  bundleMtimeMs: z.number().nonnegative().nullable(),
  bundleSha256: z.string().nullable(),
  /** 单文件包自身记录的版本号（bundle 模式下等于 version；source 模式下读 sidecar meta）。 */
  bundleVersion: z.string().nullable(),
  /** 单文件包自身记录的构建时间（毫秒）。 */
  bundleBuiltAt: z.number().int().nullable(),
  /** 是否可在该主机执行单文件打包（仅源码仓库主机）。 */
  canBuildBundle: z.boolean(),
  /** 是否接受在线覆盖并重启（仅 bundle 运行主机且文件可写，或具备 Root/Shizuku 的 Android 节点）。 */
  canReceiveBundle: z.boolean(),
  /** 重启机制说明。 */
  restartMethod: SelfDeployRestartMethodSchema,
  /** 是否已检测到 systemd 托管环境（INVOCATION_ID）。 */
  managedBySupervisor: z.boolean(),
  /** 是否可在该主机编译 Android APK（源码仓库主机且检测到 Gradle 与 android 子工程）。 */
  canBuildAndroid: z.boolean().default(false),
  androidApkAvailable: z.boolean().default(false),
  androidApkSize: z.number().int().nonnegative().nullable().default(null),
  androidApkMtimeMs: z.number().nonnegative().nullable().default(null),
  androidApkSha256: z.string().nullable().default(null),
  androidApkVersion: z.string().nullable().default(null),
  androidApkBuiltAt: z.number().int().nullable().default(null),
})

export const GlobalSelfDeployHostSchema = z.object({
  id: z.string(),
  name: z.string(),
  isLocal: z.boolean(),
  hostAddress: z.string().nullable(),
  reachable: z.boolean(),
  /** 是否支持自部署接口（旧版本无 /api/self-deploy/info 时为 false）。 */
  supported: z.boolean(),
  error: z.string().nullable(),
  /** 即使不支持自部署，若 /api/health 可达也会填上运行版本与构建时间。 */
  version: z.string().nullable(),
  builtAt: z.number().int().nullable(),
  info: SelfDeployNodeInfoSchema.nullable(),
  /** 该节点单文件信息通过哪台中转节点获取（null 表示直连）。 */
  relayOrigin: z.string().nullable(),
  /** 自定义图标标识与颜色标识。 */
  icon: z.string().nullable(),
  iconColor: z.string().nullable(),
})

export const GlobalSelfDeployResponseSchema = z.object({
  sampledAt: z.number().int(),
  hosts: z.array(GlobalSelfDeployHostSchema),
})

export const GlobalSelfDeploySyncBodySchema = z.object({
  /** 源主机 ID（local 或远程主机 ID）。 */
  sourceHostId: z.string().min(1),
  /** 目标主机 ID 列表，不能包含源主机。 */
  targetHostIds: z.array(z.string().min(1)).min(1),
  /** 同步替换完成后是否触发目标主机重启（默认 true）。 */
  restart: z.boolean().default(true),
})

export const SelfDeployTargetStatusSchema = z.enum([
  "pending",
  "downloading",
  "uploading",
  "restarting",
  "verifying",
  "succeeded",
  "failed",
  "unknown",
])

export const SelfDeployTargetProgressSchema = z.object({
  hostId: z.string(),
  hostName: z.string(),
  isLocal: z.boolean(),
  kind: SelfDeployTargetKindSchema.default("single"),
  status: SelfDeployTargetStatusSchema,
  bytesSent: z.number().int().nonnegative(),
  totalBytes: z.number().int().nonnegative().nullable(),
  message: z.string().nullable(),
  error: z.string().nullable(),
  verifiedVersion: z.string().nullable(),
  verifiedBuiltAt: z.number().int().nullable(),
  startedAt: z.number().int().nullable(),
  finishedAt: z.number().int().nullable(),
})

export const SelfDeployJobStatusSchema = z.enum([
  "running",
  "succeeded",
  "partial",
  "failed",
])

export const SelfDeployJobSchema = z.object({
  jobId: z.string(),
  status: SelfDeployJobStatusSchema,
  phase: z.enum(["staging", "deploying", "done"]),
  sourceHostId: z.string(),
  sourceHostName: z.string(),
  sourceVersion: z.string().nullable(),
  sourceBuiltAt: z.number().int().nullable(),
  bundleSha256: z.string().nullable(),
  bundleSize: z.number().int().nonnegative().nullable(),
  restart: z.boolean(),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
  finishedAt: z.number().int().nullable(),
  error: z.string().nullable(),
  targets: z.array(SelfDeployTargetProgressSchema),
})

export const SelfDeployJobNullableSchema = z.object({
  job: SelfDeployJobSchema.nullable(),
})

export const GlobalDataSyncItemKeySchema = z.enum([
  "password-vault",
  "host-config",
  "downloads-index",
  "accounts",
])

export const GlobalDataSyncItemStatusSchema = z.enum([
  "synced",
  "partial",
  "diverged",
  "empty",
])

export const GlobalDataSyncHostNodeSchema = z.object({
  id: z.string(),
  name: z.string(),
  isLocal: z.boolean(),
  hostAddress: z.string().nullable(),
  reachable: z.boolean(),
  supported: z.boolean(),
  error: z.string().nullable(),
  relayOrigin: z.string().nullable(),
  exists: z.boolean(),
  fileName: z.string().nullable(),
  etag: z.string().nullable(),
  size: z.number().int().nonnegative(),
  summary: z.string().nullable().default(null),
  updatedAt: z.string().nullable(),
  icon: z.string().nullable(),
  iconColor: z.string().nullable(),
})

export const GlobalDataSyncItemSchema = z.object({
  key: GlobalDataSyncItemKeySchema,
  label: z.string(),
  description: z.string(),
  fileName: z.string(),
  status: GlobalDataSyncItemStatusSchema,
  /** 仅在存在明确最新唯一版本时给出推荐源主机 ID；同时间多版本分叉时为 null。 */
  recommendedSourceHostId: z.string().nullable(),
  hosts: z.array(GlobalDataSyncHostNodeSchema),
})

export const GlobalDataSyncResponseSchema = z.object({
  sampledAt: z.number().int(),
  items: z.array(GlobalDataSyncItemSchema),
})

export const GlobalDataSyncExecuteBodySchema = z.object({
  itemKey: GlobalDataSyncItemKeySchema,
  sourceHostId: z.string().min(1),
  targetHostIds: z.array(z.string().min(1)).min(1),
  /** 确认同步时看到的源主机 ETag，用于防止确认后源端变化导致同步错误数据。 */
  expectedSourceEtag: z.string().min(1),
  /** 确认同步时看到的各目标主机 ETag（null 表示缺失 -> If-Match: none）。 */
  targetExpectedEtags: z.record(z.string(), z.string().nullable()),
})

export const GlobalDataSyncTargetOutcomeSchema = z.enum([
  "succeeded",
  "skipped",
  "conflict",
  "failed",
  "unknown",
])

export const GlobalDataSyncTargetResultSchema = z.object({
  hostId: z.string(),
  hostName: z.string(),
  isLocal: z.boolean(),
  outcome: GlobalDataSyncTargetOutcomeSchema,
  previousEtag: z.string().nullable(),
  verifiedEtag: z.string().nullable(),
  backedUp: z.boolean(),
  message: z.string(),
})

export const GlobalDataSyncExecuteResultSchema = z.object({
  itemKey: GlobalDataSyncItemKeySchema,
  sourceHostId: z.string(),
  sourceHostName: z.string(),
  sourceEtag: z.string(),
  sourceSize: z.number().int().nonnegative(),
  status: z.enum(["succeeded", "partial", "failed"]),
  startedAt: z.number().int(),
  finishedAt: z.number().int(),
  targets: z.array(GlobalDataSyncTargetResultSchema),
})

export const GlobalMenuLayoutSchema = z.object({
  pinned: z.array(z.string()),
  other: z.array(z.string()),
  updatedAt: z.number().int().nonnegative(),
})

export const GlobalMenuLayoutResponseSchema = z.object({
  layout: GlobalMenuLayoutSchema,
})

export const UpdateGlobalMenuLayoutBodySchema = z.object({
  pinned: z.array(z.string()),
  other: z.array(z.string()),
  /** 由其他节点同步写入时为 true，避免广播死循环。 */
  fromSync: z.boolean().optional(),
})

export const GlobalMenuLayoutSyncFailureSchema = z.object({
  hostId: z.string(),
  name: z.string(),
  reason: z.string(),
})

export const UpdateGlobalMenuLayoutResponseSchema = z.object({
  layout: GlobalMenuLayoutSchema,
  syncedHosts: z.array(z.string()),
  failedHosts: z.array(GlobalMenuLayoutSyncFailureSchema),
})
