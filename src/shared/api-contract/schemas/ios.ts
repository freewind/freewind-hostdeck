import { z } from "@hono/zod-openapi"

export const IosJailbreakTypeSchema = z.enum(["auto", "rootful", "rootless"])
export type IosJailbreakType = z.infer<typeof IosJailbreakTypeSchema>

export const IosVncEngineSchema = z.enum(["none", "trollvnc", "screendump"])
export type IosVncEngine = z.infer<typeof IosVncEngineSchema>

export const IosDeviceIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-zA-Z0-9._-]+$/, "设备 ID 仅支持字母、数字、点、下划线和连字符")

export const IosDeviceSchema = z.object({
  id: IosDeviceIdSchema,
  name: z.string().min(1).max(80),
  host: z.string().min(1).max(255),
  port: z.number().int().min(1).max(65535),
  username: z.string().min(1).max(64),
  sshAlias: z.string().max(80).nullable(),
  identityFile: z.string().max(512).nullable(),
  jailbreakType: IosJailbreakTypeSchema,
  vncEngine: IosVncEngineSchema,
  vncPort: z.number().int().min(1).max(65535).nullable(),
  vncWebPort: z.number().int().min(1).max(65535).nullable(),
  modelHint: z.string().max(64).nullable(),
  osHint: z.string().max(64).nullable(),
  notes: z.string().max(1000).nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
})
export type IosDevice = z.infer<typeof IosDeviceSchema>

export const IosDeviceInputSchema = z.object({
  id: IosDeviceIdSchema.optional(),
  name: z.string().trim().min(1, "请填写设备名称").max(80),
  host: z
    .string()
    .trim()
    .min(1, "请填写 IP 或主机名")
    .max(255)
    .regex(/^[a-zA-Z0-9.:_-]+$/, "主机地址格式不合法"),
  port: z.number().int().min(1).max(65535).default(22),
  username: z
    .string()
    .trim()
    .min(1, "请填写 SSH 用户名")
    .max(64)
    .regex(/^[a-zA-Z0-9._-]+$/, "用户名格式不合法")
    .default("root"),
  sshAlias: z
    .string()
    .trim()
    .max(80)
    .regex(/^[a-zA-Z0-9._-]*$/, "SSH 别名格式不合法")
    .nullable()
    .optional(),
  identityFile: z.string().trim().max(512).nullable().optional(),
  jailbreakType: IosJailbreakTypeSchema.default("auto"),
  vncEngine: IosVncEngineSchema.optional(),
  vncPort: z.number().int().min(1).max(65535).nullable().optional(),
  vncWebPort: z.number().int().min(1).max(65535).nullable().optional(),
  modelHint: z.string().trim().max(64).nullable().optional(),
  osHint: z.string().trim().max(64).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
})
export type IosDeviceInput = z.infer<typeof IosDeviceInputSchema>

export const IosDeviceUpdateSchema = IosDeviceInputSchema.omit({
  id: true,
}).partial()
export type IosDeviceUpdate = z.infer<typeof IosDeviceUpdateSchema>

export const IosDeviceIdParamSchema = z.object({
  id: IosDeviceIdSchema,
})

export const IosEnvironmentSchema = z.object({
  sshInstalled: z.boolean(),
  sshPath: z.string().nullable(),
  platform: z.string(),
  defaultKeyExists: z.boolean(),
  defaultKeyPath: z.string(),
  sshConfigExists: z.boolean(),
  sshConfigPath: z.string(),
})
export type IosEnvironment = z.infer<typeof IosEnvironmentSchema>

export const IosDevicesResponseSchema = z.object({
  environment: IosEnvironmentSchema,
  devices: z.array(IosDeviceSchema),
})
export type IosDevicesResponse = z.infer<typeof IosDevicesResponseSchema>

export const IosDeviceProbeResultSchema = z.object({
  id: z.string(),
  online: z.boolean(),
  latencyMs: z.number().nullable(),
  hostname: z.string().nullable(),
  model: z.string().nullable(),
  iosVersion: z.string().nullable(),
  jailbreakType: z.enum(["rootful", "rootless", "unknown"]),
  batteryPercent: z.number().nullable(),
  isCharging: z.boolean().nullable(),
  error: z.string().nullable(),
  checkedAt: z.number(),
})
export type IosDeviceProbeResult = z.infer<typeof IosDeviceProbeResultSchema>

export const IosProbeAllResponseSchema = z.object({
  checkedAt: z.number(),
  results: z.array(IosDeviceProbeResultSchema),
})
export type IosProbeAllResponse = z.infer<typeof IosProbeAllResponseSchema>

export const IosBatteryInfoSchema = z.object({
  currentCapacity: z.number().nullable(),
  maxCapacity: z.number().nullable(),
  rawCurrentCapacityMah: z.number().nullable(),
  rawMaxCapacityMah: z.number().nullable(),
  designCapacityMah: z.number().nullable(),
  healthPercent: z.number().nullable(),
  cycleCount: z.number().nullable(),
  voltageMv: z.number().nullable(),
  isCharging: z.boolean().nullable(),
  externalConnected: z.boolean().nullable(),
  adapterWatts: z.number().nullable(),
})
export type IosBatteryInfo = z.infer<typeof IosBatteryInfoSchema>

export const IosMemoryInfoSchema = z.object({
  totalBytes: z.number().nullable(),
  pageSizeBytes: z.number().nullable(),
  freeBytes: z.number().nullable(),
  activeBytes: z.number().nullable(),
  inactiveBytes: z.number().nullable(),
  wiredBytes: z.number().nullable(),
  compressedBytes: z.number().nullable(),
  usedBytes: z.number().nullable(),
  usedPercent: z.number().nullable(),
})
export type IosMemoryInfo = z.infer<typeof IosMemoryInfoSchema>

export const IosDiskMountSchema = z.object({
  filesystem: z.string(),
  size: z.string(),
  used: z.string(),
  avail: z.string(),
  capacity: z.string(),
  capacityPercent: z.number().nullable(),
  mountPoint: z.string(),
})
export type IosDiskMount = z.infer<typeof IosDiskMountSchema>

export const IosDeviceInfoSchema = z.object({
  deviceId: z.string(),
  sampledAt: z.number(),
  latencyMs: z.number(),
  hostname: z.string().nullable(),
  deviceName: z.string().nullable(),
  productType: z.string().nullable(),
  modelNumber: z.string().nullable(),
  regionInfo: z.string().nullable(),
  productName: z.string().nullable(),
  iosVersion: z.string().nullable(),
  buildVersion: z.string().nullable(),
  kernelVersion: z.string().nullable(),
  jailbreakType: z.enum(["rootful", "rootless"]),
  jailbreakRoot: z.string(),
  cpuCores: z.number().int().nullable(),
  uptime: z.string().nullable(),
  loadAverage: z.string().nullable(),
  serialNumber: z.string().nullable(),
  udid: z.string().nullable(),
  ecid: z.string().nullable(),
  bluetoothAddress: z.string().nullable(),
  battery: IosBatteryInfoSchema,
  memory: IosMemoryInfoSchema,
  disks: z.array(IosDiskMountSchema),
  capabilities: z.object({
    uiopen: z.boolean(),
    uialert: z.boolean(),
    sbreload: z.boolean(),
    ldrestart: z.boolean(),
    uicache: z.boolean(),
    reboot: z.boolean(),
    jbctl: z.boolean(),
    apt: z.boolean(),
    dpkg: z.boolean(),
    launchctl: z.boolean(),
    mgask: z.boolean(),
    ioreg: z.boolean(),
    ifconfig: z.boolean(),
    netstat: z.boolean(),
    route: z.boolean(),
    arp: z.boolean(),
    plutil: z.boolean(),
    sqlite3: z.boolean(),
    curl: z.boolean(),
    jq: z.boolean(),
    zip: z.boolean(),
    unzip: z.boolean(),
  }),
  installedPackageCount: z.number().int().nullable(),
  aptSourcesDir: z.string(),
  crashLogCount: z.number().int().nullable(),
})
export type IosDeviceInfo = z.infer<typeof IosDeviceInfoSchema>

export const IosCommandExecutionSchema = z.object({
  command: z.string(),
  exitCode: z.number().int().nullable(),
  stdout: z.string(),
  stderr: z.string(),
  durationMs: z.number(),
  truncated: z.boolean(),
  timedOut: z.boolean(),
  executedAt: z.number(),
})
export type IosCommandExecution = z.infer<typeof IosCommandExecutionSchema>

export const IosCommandBodySchema = z.object({
  command: z.string().trim().min(1, "请输入命令").max(4000),
  timeoutSec: z.number().int().min(3).max(120).default(25),
})
export type IosCommandBody = z.infer<typeof IosCommandBodySchema>

export const IosCommandHistoryItemSchema = z.object({
  id: z.number().int(),
  deviceId: z.string(),
  command: z.string(),
  exitCode: z.number().int().nullable(),
  durationMs: z.number(),
  timedOut: z.boolean(),
  executedAt: z.number(),
})
export type IosCommandHistoryItem = z.infer<typeof IosCommandHistoryItemSchema>

export const IosCommandHistoryResponseSchema = z.object({
  items: z.array(IosCommandHistoryItemSchema),
})
export type IosCommandHistoryResponse = z.infer<
  typeof IosCommandHistoryResponseSchema
>

export const IosControlActionKindSchema = z.enum([
  "sbreload",
  "uicache",
  "ldrestart",
  "reboot",
  "trustcache-info",
  "open-url",
  "open-bundle",
  "open-app-path",
  "uialert",
  "debug-pid",
])
export type IosControlActionKind = z.infer<typeof IosControlActionKindSchema>

export const IosControlActionBodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("sbreload") }),
  z.object({ action: z.literal("uicache") }),
  z.object({ action: z.literal("ldrestart") }),
  z.object({ action: z.literal("reboot") }),
  z.object({ action: z.literal("trustcache-info") }),
  z.object({
    action: z.literal("open-url"),
    url: z.string().trim().min(1, "请输入 URL 或 Scheme").max(1000),
  }),
  z.object({
    action: z.literal("open-bundle"),
    bundleId: z.string().trim().min(1, "请输入 Bundle ID").max(255),
  }),
  z.object({
    action: z.literal("open-app-path"),
    appPath: z.string().trim().min(1).max(1024),
  }),
  z.object({
    action: z.literal("uialert"),
    title: z.string().trim().min(1, "请输入弹窗标题").max(200),
    body: z.string().trim().max(1000).optional(),
    primaryButton: z.string().trim().max(64).optional(),
    secondaryButton: z.string().trim().max(64).optional(),
    timeoutSec: z.number().int().min(1).max(300).optional(),
  }),
  z.object({
    action: z.literal("debug-pid"),
    pid: z.number().int().positive().max(999999),
  }),
])
export type IosControlActionBody = z.infer<typeof IosControlActionBodySchema>

export const IosControlActionResponseSchema = z.object({
  action: IosControlActionKindSchema,
  message: z.string(),
  output: z.string(),
  exitCode: z.number().int().nullable(),
  durationMs: z.number(),
})
export type IosControlActionResponse = z.infer<
  typeof IosControlActionResponseSchema
>

export const IosAppScopeSchema = z.enum(["user", "jailbreak", "system"])
export type IosAppScope = z.infer<typeof IosAppScopeSchema>

export const IosInstalledAppSchema = z.object({
  name: z.string(),
  bundleId: z.string().nullable(),
  version: z.string().nullable(),
  appPath: z.string(),
  scope: IosAppScopeSchema,
})
export type IosInstalledApp = z.infer<typeof IosInstalledAppSchema>

export const IosAppsResponseSchema = z.object({
  sampledAt: z.number(),
  jailbreakType: z.enum(["rootful", "rootless"]),
  apps: z.array(IosInstalledAppSchema),
})
export type IosAppsResponse = z.infer<typeof IosAppsResponseSchema>

export const IosPackageSchema = z.object({
  name: z.string(),
  version: z.string(),
  status: z.string(),
  section: z.string().nullable(),
  summary: z.string().nullable(),
})
export type IosPackage = z.infer<typeof IosPackageSchema>

export const IosPackagesQuerySchema = z.object({
  query: z.string().max(120).optional(),
})

export const IosPackagesResponseSchema = z.object({
  sampledAt: z.number(),
  totalInstalled: z.number().int(),
  packages: z.array(IosPackageSchema),
})
export type IosPackagesResponse = z.infer<typeof IosPackagesResponseSchema>

export const IosPackageSearchItemSchema = z.object({
  name: z.string(),
  summary: z.string(),
})
export type IosPackageSearchItem = z.infer<typeof IosPackageSearchItemSchema>

export const IosPackageSearchResponseSchema = z.object({
  query: z.string(),
  items: z.array(IosPackageSearchItemSchema),
})
export type IosPackageSearchResponse = z.infer<
  typeof IosPackageSearchResponseSchema
>

export const IosPackageNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9+._-]*$/, "包名格式不合法")

export const IosPackageActionBodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("update") }),
  z.object({ action: z.literal("upgrade") }),
  z.object({ action: z.literal("install"), packageName: IosPackageNameSchema }),
  z.object({ action: z.literal("remove"), packageName: IosPackageNameSchema }),
  z.object({ action: z.literal("info"), packageName: IosPackageNameSchema }),
  z.object({
    action: z.literal("install-deb"),
    debPath: z.string().trim().min(1).max(1024),
  }),
])
export type IosPackageActionBody = z.infer<typeof IosPackageActionBodySchema>

export const IosAptSourceFileSchema = z.object({
  name: z.string(),
  path: z.string(),
  content: z.string(),
})
export type IosAptSourceFile = z.infer<typeof IosAptSourceFileSchema>

export const IosAptPolicyEntrySchema = z.object({
  priority: z.number().int().nullable(),
  uri: z.string(),
  suite: z.string().nullable(),
  origin: z.string().nullable(),
  label: z.string().nullable(),
})
export type IosAptPolicyEntry = z.infer<typeof IosAptPolicyEntrySchema>

export const IosAptSourcesResponseSchema = z.object({
  sourcesDir: z.string(),
  files: z.array(IosAptSourceFileSchema),
  policy: z.array(IosAptPolicyEntrySchema),
})
export type IosAptSourcesResponse = z.infer<typeof IosAptSourcesResponseSchema>

export const IosAptSourceSaveBodySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(
      /^[a-zA-Z0-9._-]+\.(sources|list)$/,
      "文件名须以 .sources 或 .list 结尾"
    ),
  content: z.string().max(100_000),
})
export type IosAptSourceSaveBody = z.infer<typeof IosAptSourceSaveBodySchema>

export const IosProcessSchema = z.object({
  pid: z.number().int(),
  ppid: z.number().int().nullable(),
  cpuPercent: z.number().nullable(),
  memPercent: z.number().nullable(),
  elapsed: z.string().nullable(),
  command: z.string(),
})
export type IosProcess = z.infer<typeof IosProcessSchema>

export const IosProcessesResponseSchema = z.object({
  sampledAt: z.number(),
  processes: z.array(IosProcessSchema),
})
export type IosProcessesResponse = z.infer<typeof IosProcessesResponseSchema>

export const IosProcessKillBodySchema = z.object({
  pid: z.number().int().positive().max(999999),
  signal: z.enum(["TERM", "KILL"]).default("TERM"),
})
export type IosProcessKillBody = z.infer<typeof IosProcessKillBodySchema>

export const IosServiceSchema = z.object({
  pid: z.number().int().nullable(),
  status: z.number().int().nullable(),
  label: z.string(),
})
export type IosService = z.infer<typeof IosServiceSchema>

export const IosServicesResponseSchema = z.object({
  sampledAt: z.number(),
  services: z.array(IosServiceSchema),
})
export type IosServicesResponse = z.infer<typeof IosServicesResponseSchema>

export const IosServiceActionBodySchema = z.object({
  label: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .regex(/^[a-zA-Z0-9._:@/-]+$/, "服务名格式不合法"),
  action: z.enum(["start", "stop"]),
})
export type IosServiceActionBody = z.infer<typeof IosServiceActionBodySchema>

export const IosCrashLogItemSchema = z.object({
  name: z.string(),
  path: z.string(),
  sizeBytes: z.number().nullable(),
  modifiedAt: z.string().nullable(),
})
export type IosCrashLogItem = z.infer<typeof IosCrashLogItemSchema>

export const IosCrashLogsResponseSchema = z.object({
  dir: z.string(),
  logs: z.array(IosCrashLogItemSchema),
})
export type IosCrashLogsResponse = z.infer<typeof IosCrashLogsResponseSchema>

export const IosFileEntrySchema = z.object({
  name: z.string(),
  path: z.string(),
  kind: z.enum(["directory", "file", "symlink", "other"]),
  sizeBytes: z.number().nullable(),
  modifiedAt: z.number().nullable(),
  mode: z.string().nullable(),
})
export type IosFileEntry = z.infer<typeof IosFileEntrySchema>

export const IosFileListQuerySchema = z.object({
  path: z.string().default("/var/mobile"),
})

export const IosFileListResponseSchema = z.object({
  path: z.string(),
  parentPath: z.string().nullable(),
  entries: z.array(IosFileEntrySchema),
})
export type IosFileListResponse = z.infer<typeof IosFileListResponseSchema>

export const IosFilePathQuerySchema = z.object({
  path: z.string().min(1).max(2048),
})

export const IosFileContentResponseSchema = z.object({
  path: z.string(),
  sizeBytes: z.number(),
  content: z.string(),
  isBinary: z.boolean(),
  truncated: z.boolean(),
})
export type IosFileContentResponse = z.infer<
  typeof IosFileContentResponseSchema
>

export const IosFileWriteBodySchema = z.object({
  path: z.string().trim().min(1).max(2048),
  content: z.string().max(1024 * 1024),
})
export type IosFileWriteBody = z.infer<typeof IosFileWriteBodySchema>

export const IosFileActionBodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("mkdir"),
    path: z.string().trim().min(1).max(2048),
  }),
  z.object({
    action: z.literal("rename"),
    fromPath: z.string().trim().min(1).max(2048),
    toPath: z.string().trim().min(1).max(2048),
  }),
  z.object({
    action: z.literal("delete"),
    path: z.string().trim().min(1).max(2048),
  }),
])
export type IosFileActionBody = z.infer<typeof IosFileActionBodySchema>

// ── VNC 远程屏幕控制 ──────────────────────────────────────────────────
export const IosVncStatusSchema = z.object({
  deviceId: z.string(),
  checkedAt: z.number(),
  engine: IosVncEngineSchema,
  rfbPort: z.number().int().nullable(),
  webPort: z.number().int().nullable(),
  webUrl: z.string().nullable(),
  tcpReachable: z.boolean(),
  rfbBanner: z.string().nullable(),
  latencyMs: z.number().nullable(),
  processPid: z.number().int().nullable(),
  processCommand: z.string().nullable(),
  launchdLabel: z.string().nullable(),
  launchdRunning: z.boolean(),
  error: z.string().nullable(),
})
export type IosVncStatus = z.infer<typeof IosVncStatusSchema>

export const IosVncActionBodySchema = z.object({
  action: z.enum(["start", "stop", "restart"]),
})
export type IosVncActionBody = z.infer<typeof IosVncActionBodySchema>

// ── 网络与监听端口（network-cmds）────────────────────────────────────
export const IosNetworkInterfaceSchema = z.object({
  name: z.string(),
  flags: z.string().nullable(),
  mtu: z.number().int().nullable(),
  mac: z.string().nullable(),
  ipv4: z.array(z.string()),
  ipv6: z.array(z.string()),
  status: z.string().nullable(),
})
export type IosNetworkInterface = z.infer<typeof IosNetworkInterfaceSchema>

export const IosNetworkSocketSchema = z.object({
  proto: z.string(),
  localAddress: z.string(),
  foreignAddress: z.string(),
  state: z.string(),
})
export type IosNetworkSocket = z.infer<typeof IosNetworkSocketSchema>

export const IosRouteEntrySchema = z.object({
  destination: z.string(),
  gateway: z.string(),
  flags: z.string(),
  iface: z.string(),
})
export type IosRouteEntry = z.infer<typeof IosRouteEntrySchema>

export const IosArpEntrySchema = z.object({
  ip: z.string(),
  mac: z.string(),
  iface: z.string(),
  permanent: z.boolean(),
})
export type IosArpEntry = z.infer<typeof IosArpEntrySchema>

export const IosNetworkOverviewSchema = z.object({
  deviceId: z.string(),
  sampledAt: z.number(),
  defaultGateway: z.string().nullable(),
  defaultInterface: z.string().nullable(),
  interfaces: z.array(IosNetworkInterfaceSchema),
  sockets: z.array(IosNetworkSocketSchema),
  routes: z.array(IosRouteEntrySchema),
  arpEntries: z.array(IosArpEntrySchema),
})
export type IosNetworkOverview = z.infer<typeof IosNetworkOverviewSchema>

// ── 文件增强：plist / sqlite3 / zip / tar ─────────────────────────────
export const IosPlistPreviewQuerySchema = z.object({
  path: z.string().min(1).max(2048),
  format: z.enum(["json", "xml", "text"]).default("json"),
})
export const IosPlistPreviewResponseSchema = z.object({
  path: z.string(),
  format: z.enum(["json", "xml", "text"]),
  content: z.string(),
  truncated: z.boolean(),
})
export type IosPlistPreviewResponse = z.infer<
  typeof IosPlistPreviewResponseSchema
>

export const IosSqliteTablesResponseSchema = z.object({
  path: z.string(),
  tables: z.array(z.string()),
})
export type IosSqliteTablesResponse = z.infer<
  typeof IosSqliteTablesResponseSchema
>

export const IosSqliteQuerySchema = z.object({
  path: z.string().min(1).max(2048),
  table: z
    .string()
    .trim()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z0-9_$-]+$/, "表名格式不合法"),
  limit: z.coerce.number().int().min(1).max(200).default(50),
})
export const IosSqliteQueryResponseSchema = z.object({
  path: z.string(),
  table: z.string(),
  columns: z.array(z.string()),
  rows: z.array(z.record(z.string(), z.unknown())),
  totalCount: z.number().int().nullable(),
  truncated: z.boolean(),
})
export type IosSqliteQueryResponse = z.infer<
  typeof IosSqliteQueryResponseSchema
>

export const IosFileArchiveBodySchema = z.object({
  path: z.string().trim().min(1).max(2048),
  format: z.enum(["zip", "tar.gz"]).default("zip"),
  outputPath: z.string().trim().max(2048).optional(),
})
export type IosFileArchiveBody = z.infer<typeof IosFileArchiveBodySchema>

export const IosFileExtractBodySchema = z.object({
  path: z.string().trim().min(1).max(2048),
  destDir: z.string().trim().max(2048).optional(),
})
export type IosFileExtractBody = z.infer<typeof IosFileExtractBodySchema>
