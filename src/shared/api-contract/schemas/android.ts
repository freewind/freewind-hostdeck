import { z } from "@hono/zod-openapi"
import { DockerRestartPolicySchema } from "./docker"

export const AndroidSerialSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9._:-]+$/, "设备序列号格式不合法")

export const AndroidPackageNameSchema = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9_.]+$/, "包名仅支持字母、数字、点和下划线")

export const AndroidAdbStateSchema = z.enum([
  "device",
  "offline",
  "unauthorized",
  "recovery",
  "bootloader",
  "sideload",
  "other",
])

export const AndroidAdbTransportSchema = z.enum([
  "usb",
  "tcp",
  "emulator",
  "unknown",
])

export const AndroidAdbDeviceSchema = z.object({
  serial: z.string(),
  state: AndroidAdbStateSchema,
  rawState: z.string(),
  transport: AndroidAdbTransportSchema,
  model: z.string().nullable(),
  product: z.string().nullable(),
  device: z.string().nullable(),
  usb: z.string().nullable(),
  transportId: z.string().nullable(),
})

export const AndroidAdbDevicesResponseSchema = z.object({
  sampledAt: z.number(),
  adbInstalled: z.boolean(),
  adbPath: z.string().nullable(),
  adbVersion: z.string().nullable(),
  devices: z.array(AndroidAdbDeviceSchema),
})

export const AndroidAdbSerialQuerySchema = z.object({
  serial: AndroidSerialSchema,
})

export const AndroidAdbDeviceInfoSchema = z.object({
  serial: z.string(),
  sampledAt: z.number(),
  model: z.string().nullable(),
  brand: z.string().nullable(),
  manufacturer: z.string().nullable(),
  androidVersion: z.string().nullable(),
  sdkInt: z.string().nullable(),
  abi: z.string().nullable(),
  screenSize: z.string().nullable(),
  density: z.string().nullable(),
  batteryLevel: z.number().int().nullable(),
  ipAddress: z.string().nullable(),
})

export const AndroidFingerprintRiskSeveritySchema = z.enum([
  "high",
  "warn",
  "info",
])

export const AndroidFingerprintItemStatusSchema = z.enum([
  "ok",
  "restricted",
  "unavailable",
])

export const AndroidFingerprintItemSchema = z.object({
  key: z.string(),
  label: z.string(),
  value: z.string().nullable(),
  source: z.string(),
  status: AndroidFingerprintItemStatusSchema,
  risk: AndroidFingerprintRiskSeveritySchema.nullable(),
  note: z.string().nullable(),
})

export const AndroidFingerprintGroupSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  items: z.array(AndroidFingerprintItemSchema),
})

export const AndroidFingerprintRiskSchema = z.object({
  id: z.string(),
  severity: AndroidFingerprintRiskSeveritySchema,
  title: z.string(),
  detail: z.string(),
})

export const AndroidAdbFingerprintResponseSchema = z.object({
  serial: z.string(),
  sampledAt: z.number(),
  summary: z.object({
    highRiskCount: z.number().int(),
    warnCount: z.number().int(),
    infoCount: z.number().int(),
    readableCount: z.number().int(),
    unavailableCount: z.number().int(),
    restrictedCount: z.number().int(),
  }),
  risks: z.array(AndroidFingerprintRiskSchema),
  groups: z.array(AndroidFingerprintGroupSchema),
  limitations: z.array(z.string()),
})

export const AndroidAdbConnectionBodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("connect"),
    address: z
      .string()
      .min(1)
      .max(128)
      .regex(/^[A-Za-z0-9._:-]+$/, "地址格式应为 IP:端口 或主机名"),
  }),
  z.object({
    action: z.literal("disconnect"),
    address: AndroidSerialSchema,
  }),
  z.object({
    action: z.literal("tcpip"),
    serial: AndroidSerialSchema,
    port: z.number().int().min(1024).max(65535).default(5555),
  }),
  z.object({
    action: z.literal("restart-server"),
  }),
])

export const AndroidAdbShellBodySchema = z.object({
  serial: AndroidSerialSchema,
  command: z.string().min(1).max(2000),
  timeoutMs: z.number().int().min(1000).max(60_000).default(15_000),
})

export const AndroidAdbShellResponseSchema = z.object({
  serial: z.string(),
  command: z.string(),
  exitCode: z.number().int().nullable(),
  stdout: z.string(),
  stderr: z.string(),
  durationMs: z.number().int(),
  truncated: z.boolean(),
})

export const AndroidAdbControlBodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("keyevent"),
    serial: AndroidSerialSchema,
    keycode: z
      .string()
      .min(1)
      .max(48)
      .regex(/^[A-Z0-9_]+$/, "无效按键码"),
  }),
  z.object({
    action: z.literal("text"),
    serial: AndroidSerialSchema,
    text: z.string().min(1).max(500),
  }),
  z.object({
    action: z.literal("reboot"),
    serial: AndroidSerialSchema,
    mode: z.enum(["system", "bootloader", "recovery"]).default("system"),
  }),
])

export const AndroidAdbScreenshotResponseSchema = z.object({
  serial: z.string(),
  mimeType: z.literal("image/png"),
  dataUrl: z.string(),
  bytes: z.number().int(),
  capturedAt: z.number(),
})

export const AndroidAdbPackagesQuerySchema = z.object({
  serial: AndroidSerialSchema,
  scope: z.enum(["third-party", "all"]).default("third-party"),
  query: z.string().max(120).optional(),
})

export const AndroidAdbPackagesResponseSchema = z.object({
  serial: z.string(),
  scope: z.enum(["third-party", "all"]),
  total: z.number().int(),
  packages: z.array(z.string()),
  labels: z.record(z.string(), z.string()).optional(),
})

export const AndroidAdbPackageActionBodySchema = z.object({
  serial: AndroidSerialSchema,
  packageName: AndroidPackageNameSchema,
  action: z.enum(["launch", "force-stop", "clear", "uninstall"]),
})

export const AndroidAdbBatchUninstallBodySchema = z.object({
  serial: AndroidSerialSchema,
  packageNames: z.array(AndroidPackageNameSchema).min(1),
})

export const AndroidAdbBatchUninstallItemResultSchema = z.object({
  packageName: z.string(),
  succeeded: z.boolean(),
  message: z.string(),
})

export const AndroidAdbBatchUninstallResponseSchema = z.object({
  serial: z.string(),
  total: z.number().int(),
  succeededCount: z.number().int(),
  failedCount: z.number().int(),
  results: z.array(AndroidAdbBatchUninstallItemResultSchema),
})

export const AndroidAdbInstallBodySchema = z.object({
  serial: AndroidSerialSchema,
  apkPath: z.string().min(1).max(1024),
  replace: z.boolean().default(true),
  grantPermissions: z.boolean().default(false),
})

export const AndroidAdbLogcatQuerySchema = z.object({
  serial: AndroidSerialSchema,
  lines: z.coerce.number().int().min(20).max(1000).default(200),
  level: z.enum(["V", "D", "I", "W", "E"]).default("I"),
  filter: z.string().max(120).optional(),
})

export const AndroidAdbLogcatResponseSchema = z.object({
  serial: z.string(),
  lines: z.number().int(),
  level: z.enum(["V", "D", "I", "W", "E"]),
  filter: z.string(),
  text: z.string(),
  truncated: z.boolean(),
})

export const AndroidAdbTransferBodySchema = z.discriminatedUnion("direction", [
  z.object({
    direction: z.literal("push"),
    serial: AndroidSerialSchema,
    localPath: z.string().min(1).max(1024),
    remotePath: z.string().min(1).max(1024),
  }),
  z.object({
    direction: z.literal("pull"),
    serial: AndroidSerialSchema,
    remotePath: z.string().min(1).max(1024),
    localPath: z.string().min(1).max(1024),
  }),
])

export const AndroidScrcpySessionSchema = z.object({
  pid: z.number().int(),
  serial: z.string().nullable(),
  elapsed: z.string(),
  rssBytes: z.number().int(),
  command: z.string(),
  logTarget: z.string().nullable(),
})

export const AndroidScrcpyStatusSchema = z.object({
  sampledAt: z.number(),
  scrcpyInstalled: z.boolean(),
  scrcpyPath: z.string().nullable(),
  scrcpyVersion: z.string().nullable(),
  adbInstalled: z.boolean(),
  devices: z.array(AndroidAdbDeviceSchema),
  sessions: z.array(AndroidScrcpySessionSchema),
  logTargets: z.array(z.string()),
})

export const AndroidScrcpyStartBodySchema = z.object({
  serial: AndroidSerialSchema.optional(),
  stayAwake: z.boolean().default(true),
  turnScreenOff: z.boolean().default(false),
  noAudio: z.boolean().default(false),
  powerOffOnClose: z.boolean().default(false),
  alwaysOnTop: z.boolean().default(false),
  windowBorderless: z.boolean().default(false),
  maxSize: z.number().int().min(320).max(4096).nullable().default(null),
  maxFps: z.number().int().min(1).max(120).nullable().default(null),
  videoBitRate: z
    .string()
    .regex(/^\d+[KMG]?$/i, "码率格式例如 4M、8M、2000K")
    .nullable()
    .default(null),
  videoCodec: z
    .enum(["h264", "h265", "av1", "vp8", "vp9"])
    .nullable()
    .default(null),
  // 默认使用 uhid 物理键盘模拟，避免 macOS 无 NumLock 导致小键盘输入乱序。
  keyboard: z.enum(["sdk", "uhid", "aoa"]).nullable().default("uhid"),
  windowTitle: z.string().max(80).nullable().default(null),
  extraArgs: z.string().max(400).default(""),
})

export const AndroidScrcpyStartResponseSchema = z.object({
  message: z.string(),
  pid: z.number().int(),
  serial: z.string().nullable(),
  command: z.string(),
  logTarget: z.string(),
})

export const AndroidScrcpyStopBodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("stop"),
    pid: z.number().int().positive(),
    force: z.boolean().default(false),
  }),
  z.object({
    action: z.literal("stop-all"),
    force: z.boolean().default(false),
  }),
])

export const AndroidScrcpyLogsQuerySchema = z.object({
  target: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[A-Za-z0-9._-]+$/, "日志标识格式不合法"),
  lines: z.coerce.number().int().min(10).max(500).default(160),
})

export const AndroidAvdNameSchema = z
  .string()
  .min(1)
  .max(48)
  .regex(/^[A-Za-z0-9_.-]+$/, "AVD 名称仅支持字母、数字、点、下划线和连字符")

export const AndroidAvdItemSchema = z.object({
  name: z.string(),
  displayName: z.string(),
  apiLevel: z.string().nullable(),
  abi: z.string().nullable(),
  systemImage: z.string().nullable(),
  cores: z.number().int().nullable(),
  ramMb: z.number().int().nullable(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  dpi: z.number().int().nullable(),
  gpuMode: z.string().nullable(),
  running: z.boolean(),
  serial: z.string().nullable(),
  port: z.number().int().nullable(),
  bootCompleted: z.boolean(),
  pid: z.number().int().nullable(),
  rssBytes: z.number().int().nullable(),
})

export const AndroidAvdsResponseSchema = z.object({
  sampledAt: z.number(),
  emulatorInstalled: z.boolean(),
  adbInstalled: z.boolean(),
  accelAvailable: z.boolean(),
  accelDetail: z.string(),
  availableSystemImages: z.array(z.string()),
  avds: z.array(AndroidAvdItemSchema),
})

export const AndroidAvdCreateBodySchema = z.object({
  name: AndroidAvdNameSchema,
  cores: z.number().int().min(1).max(8).default(2),
  ramMb: z.number().int().min(1024).max(8192).default(1536),
  width: z.number().int().min(360).max(2160).default(720),
  height: z.number().int().min(640).max(3840).default(1280),
  dpi: z.number().int().min(120).max(640).default(320),
  systemImage: z.string().min(1).max(200).optional(),
})

export const AndroidAvdActionBodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("start"),
    name: AndroidAvdNameSchema,
    port: z.number().int().min(5554).max(5680).optional(),
    headless: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("stop"),
    name: AndroidAvdNameSchema,
  }),
  z.object({
    action: z.literal("stop-all"),
  }),
])

export const AndroidLogsQuerySchema = z.object({
  lines: z.coerce.number().int().min(10).max(500).default(120),
})

export const AndroidAvdLogsQuerySchema = AndroidLogsQuerySchema.extend({
  name: AndroidAvdNameSchema,
})

export const AndroidLogsResponseSchema = z.object({
  target: z.string(),
  text: z.string(),
  truncated: z.boolean(),
})

export const AndroidRedroidIdSchema = z.coerce.number().int().min(1).max(10)

export const AndroidRedroidVmStatusSchema = z.object({
  limaInstalled: z.boolean(),
  vmName: z.string(),
  exists: z.boolean(),
  running: z.boolean(),
  status: z.string(),
  vmType: z.string().nullable(),
  cpus: z.number().int().nullable(),
  memoryTotalBytes: z.number().int().nullable(),
  memoryUsedBytes: z.number().int().nullable(),
  memoryAvailableBytes: z.number().int().nullable(),
  diskBytes: z.number().int().nullable(),
  dockerReady: z.boolean(),
  binderReady: z.boolean(),
  binderDevices: z.array(z.string()),
  imageInstalled: z.boolean(),
  imageName: z.string(),
  /** macOS LaunchAgent（com.freewind.lima.redroid）开机自启状态；非 macOS 为 null。 */
  autoStart: z.boolean().nullable(),
})

export const AndroidRedroidContainerSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  status: z.string(),
  state: z.string(),
  running: z.boolean(),
  port: z.number().int(),
  adbAddress: z.string(),
  adbConnected: z.boolean(),
  bootCompleted: z.boolean(),
  memoryUsageText: z.string().nullable(),
  cpuPercent: z.string().nullable(),
  resolution: z.string().nullable(),
  restartPolicy: DockerRestartPolicySchema,
  scrcpyCommand: z.string(),
  adbCommand: z.string(),
})

export const AndroidRedroidResponseSchema = z.object({
  sampledAt: z.number(),
  scrcpyInstalled: z.boolean(),
  adbInstalled: z.boolean(),
  vm: AndroidRedroidVmStatusSchema,
  containers: z.array(AndroidRedroidContainerSchema),
})

export const AndroidRedroidVmActionBodySchema = z.object({
  action: z.enum(["start", "stop"]),
})

export const AndroidRedroidVmAutoStartBodySchema = z.object({
  enabled: z.boolean(),
})

export const AndroidRedroidStartBodySchema = z.object({
  id: AndroidRedroidIdSchema,
  width: z.number().int().min(360).max(2160).default(720),
  height: z.number().int().min(640).max(3840).default(1280),
  dpi: z.number().int().min(120).max(640).default(320),
  autoStart: z.boolean().optional(),
})

export const AndroidRedroidRestartPolicyBodySchema = z.object({
  id: AndroidRedroidIdSchema,
  restartPolicy: DockerRestartPolicySchema,
})

export const AndroidRedroidActionBodySchema = z.object({
  action: z.enum(["stop", "remove"]),
  id: AndroidRedroidIdSchema,
})

export const AndroidRedroidViewBodySchema = z.object({
  id: AndroidRedroidIdSchema,
})

export const AndroidRedroidLogsQuerySchema = AndroidLogsQuerySchema.extend({
  id: AndroidRedroidIdSchema,
})

export const AndroidQuickActionIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/, "动作 ID 格式不合法")

export const AndroidQuickActionStepStatusSchema = z.enum([
  "pending",
  "running",
  "succeeded",
  "skipped",
  "needs_attention",
  "failed",
])

export const AndroidQuickActionStepSchema = z.object({
  id: z.string(),
  label: z.string(),
  status: AndroidQuickActionStepStatusSchema,
  detail: z.string().nullable(),
  startedAt: z.number().nullable(),
  finishedAt: z.number().nullable(),
})

export const AndroidQuickActionRunStatusSchema = z.enum([
  "running",
  "completed",
  "needs_attention",
  "failed",
  "unknown",
])

export const AndroidQuickActionSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  redroidId: AndroidRedroidIdSchema,
  width: z.number().int().min(360).max(2160),
  height: z.number().int().min(640).max(3840),
  dpi: z.number().int().min(120).max(640),
  packageName: AndroidPackageNameSchema,
  activity: z.string(),
  openScrcpy: z.boolean(),
  autoLogin: z.boolean(),
  username: z.string(),
  password: z.string(),
  autoAgree: z.boolean(),
  autoSubmit: z.boolean(),
  createdAt: z.number(),
  updatedAt: z.number(),
})

export const AndroidQuickActionUpsertBodySchema = z.object({
  name: z.string().trim().min(1, "请填写动作名称").max(60),
  description: z.string().trim().max(240).default(""),
  redroidId: z.number().int().min(1).max(10).default(1),
  width: z.number().int().min(360).max(2160).default(720),
  height: z.number().int().min(640).max(3840).default(1280),
  dpi: z.number().int().min(120).max(640).default(320),
  packageName: AndroidPackageNameSchema,
  activity: z
    .string()
    .trim()
    .max(200)
    .regex(/^[A-Za-z0-9_./$]*$/, "Activity 格式不合法")
    .default(""),
  openScrcpy: z.boolean().default(true),
  autoLogin: z.boolean().default(false),
  username: z.string().trim().max(128).default(""),
  password: z.string().max(128).default(""),
  autoAgree: z.boolean().default(true),
  autoSubmit: z.boolean().default(true),
})

export const AndroidQuickActionIdParamSchema = z.object({
  id: AndroidQuickActionIdSchema,
})

export const AndroidQuickActionRunSchema = z.object({
  id: z.string(),
  actionId: z.string(),
  actionName: z.string(),
  redroidId: z.number().int(),
  packageName: z.string(),
  adbAddress: z.string(),
  status: AndroidQuickActionRunStatusSchema,
  summary: z.string(),
  steps: z.array(AndroidQuickActionStepSchema),
  startedAt: z.number(),
  finishedAt: z.number().nullable(),
})

export const AndroidQuickActionsResponseSchema = z.object({
  sampledAt: z.number(),
  actions: z.array(AndroidQuickActionSchema),
})

export const AndroidQuickActionResponseSchema = z.object({
  action: AndroidQuickActionSchema,
})

export const AndroidQuickActionRunResponseSchema = z.object({
  run: AndroidQuickActionRunSchema,
})

export const AndroidQuickActionRunsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

export const AndroidQuickActionRunsResponseSchema = z.object({
  sampledAt: z.number(),
  runs: z.array(AndroidQuickActionRunSchema),
})

export const AndroidOverviewSchema = z.object({
  sampledAt: z.number(),
  platform: z.string(),
  hvSupport: z.boolean(),
  tools: z.object({
    emulator: z.boolean(),
    adb: z.boolean(),
    avdmanager: z.boolean(),
    scrcpy: z.boolean(),
    limactl: z.boolean(),
  }),
  accelAvailable: z.boolean(),
  accelDetail: z.string(),
  adbSummary: z.object({
    total: z.number().int(),
    online: z.number().int(),
    unauthorized: z.number().int(),
    offline: z.number().int(),
    usb: z.number().int(),
    tcp: z.number().int(),
    emulator: z.number().int(),
  }),
  scrcpySummary: z.object({
    activeSessions: z.number().int(),
    version: z.string().nullable(),
  }),
  avdSummary: z.object({
    total: z.number().int(),
    running: z.number().int(),
    totalRssBytes: z.number().int(),
    apiLevels: z.array(z.string()),
    ramRangeMb: z.string().nullable(),
  }),
  redroidSummary: z.object({
    vmExists: z.boolean(),
    vmRunning: z.boolean(),
    binderReady: z.boolean(),
    dockerReady: z.boolean(),
    totalContainers: z.number().int(),
    runningContainers: z.number().int(),
    memoryUsedBytes: z.number().int().nullable(),
    memoryTotalBytes: z.number().int().nullable(),
    imageName: z.string(),
    imageInstalled: z.boolean(),
    cpus: z.number().int().nullable(),
  }),
})

export type AndroidAdbState = z.infer<typeof AndroidAdbStateSchema>
export type AndroidAdbTransport = z.infer<typeof AndroidAdbTransportSchema>
export type AndroidAdbDevice = z.infer<typeof AndroidAdbDeviceSchema>
export type AndroidAdbDevicesResponse = z.infer<
  typeof AndroidAdbDevicesResponseSchema
>
export type AndroidAdbDeviceInfo = z.infer<typeof AndroidAdbDeviceInfoSchema>
export type AndroidFingerprintRiskSeverity = z.infer<
  typeof AndroidFingerprintRiskSeveritySchema
>
export type AndroidFingerprintItemStatus = z.infer<
  typeof AndroidFingerprintItemStatusSchema
>
export type AndroidFingerprintItem = z.infer<
  typeof AndroidFingerprintItemSchema
>
export type AndroidFingerprintGroup = z.infer<
  typeof AndroidFingerprintGroupSchema
>
export type AndroidFingerprintRisk = z.infer<
  typeof AndroidFingerprintRiskSchema
>
export type AndroidAdbFingerprintResponse = z.infer<
  typeof AndroidAdbFingerprintResponseSchema
>
export type AndroidAdbConnectionBody = z.infer<
  typeof AndroidAdbConnectionBodySchema
>
export type AndroidAdbShellBody = z.infer<typeof AndroidAdbShellBodySchema>
export type AndroidAdbShellResponse = z.infer<
  typeof AndroidAdbShellResponseSchema
>
export type AndroidAdbControlBody = z.infer<typeof AndroidAdbControlBodySchema>
export type AndroidAdbScreenshotResponse = z.infer<
  typeof AndroidAdbScreenshotResponseSchema
>
export type AndroidAdbPackagesQuery = z.infer<
  typeof AndroidAdbPackagesQuerySchema
>
export type AndroidAdbPackagesResponse = z.infer<
  typeof AndroidAdbPackagesResponseSchema
>
export type AndroidAdbPackageActionBody = z.infer<
  typeof AndroidAdbPackageActionBodySchema
>
export type AndroidAdbBatchUninstallBody = z.infer<
  typeof AndroidAdbBatchUninstallBodySchema
>
export type AndroidAdbBatchUninstallItemResult = z.infer<
  typeof AndroidAdbBatchUninstallItemResultSchema
>
export type AndroidAdbBatchUninstallResponse = z.infer<
  typeof AndroidAdbBatchUninstallResponseSchema
>
export type AndroidAdbInstallBody = z.infer<typeof AndroidAdbInstallBodySchema>
export type AndroidAdbLogcatQuery = z.infer<typeof AndroidAdbLogcatQuerySchema>
export type AndroidAdbLogcatResponse = z.infer<
  typeof AndroidAdbLogcatResponseSchema
>
export type AndroidAdbTransferBody = z.infer<
  typeof AndroidAdbTransferBodySchema
>
export type AndroidScrcpySession = z.infer<typeof AndroidScrcpySessionSchema>
export type AndroidScrcpyStatus = z.infer<typeof AndroidScrcpyStatusSchema>
export type AndroidScrcpyStartBody = z.infer<
  typeof AndroidScrcpyStartBodySchema
>
export type AndroidScrcpyStartResponse = z.infer<
  typeof AndroidScrcpyStartResponseSchema
>
export type AndroidScrcpyStopBody = z.infer<typeof AndroidScrcpyStopBodySchema>
export type AndroidAvdItem = z.infer<typeof AndroidAvdItemSchema>
export type AndroidAvdsResponse = z.infer<typeof AndroidAvdsResponseSchema>
export type AndroidAvdCreateBody = z.infer<typeof AndroidAvdCreateBodySchema>
export type AndroidAvdActionBody = z.infer<typeof AndroidAvdActionBodySchema>
export type AndroidLogsResponse = z.infer<typeof AndroidLogsResponseSchema>
export type AndroidRedroidVmStatus = z.infer<
  typeof AndroidRedroidVmStatusSchema
>
export type AndroidRedroidContainer = z.infer<
  typeof AndroidRedroidContainerSchema
>
export type AndroidRedroidResponse = z.infer<
  typeof AndroidRedroidResponseSchema
>
export type AndroidRedroidVmActionBody = z.infer<
  typeof AndroidRedroidVmActionBodySchema
>
export type AndroidRedroidStartBody = z.infer<
  typeof AndroidRedroidStartBodySchema
>
export type AndroidRedroidActionBody = z.infer<
  typeof AndroidRedroidActionBodySchema
>
export type AndroidRedroidViewBody = z.infer<
  typeof AndroidRedroidViewBodySchema
>
export type AndroidRedroidVmAutoStartBody = z.infer<
  typeof AndroidRedroidVmAutoStartBodySchema
>
export type AndroidRedroidRestartPolicyBody = z.infer<
  typeof AndroidRedroidRestartPolicyBodySchema
>
export type AndroidOverview = z.infer<typeof AndroidOverviewSchema>
export type AndroidQuickActionStepStatus = z.infer<
  typeof AndroidQuickActionStepStatusSchema
>
export type AndroidQuickActionStep = z.infer<
  typeof AndroidQuickActionStepSchema
>
export type AndroidQuickActionRunStatus = z.infer<
  typeof AndroidQuickActionRunStatusSchema
>
export type AndroidQuickAction = z.infer<typeof AndroidQuickActionSchema>
export type AndroidQuickActionUpsertBody = z.infer<
  typeof AndroidQuickActionUpsertBodySchema
>
export type AndroidQuickActionRun = z.infer<typeof AndroidQuickActionRunSchema>
export type AndroidQuickActionsResponse = z.infer<
  typeof AndroidQuickActionsResponseSchema
>
export type AndroidQuickActionResponse = z.infer<
  typeof AndroidQuickActionResponseSchema
>
export type AndroidQuickActionRunResponse = z.infer<
  typeof AndroidQuickActionRunResponseSchema
>
export const AndroidImeEditorActionSchema = z.enum([
  "default",
  "newline",
  "done",
  "go",
  "next",
  "search",
  "send",
  "previous",
])

export const AndroidImeStatusSchema = z.object({
  available: z.boolean(),
  imeId: z.string(),
  enabled: z.boolean(),
  active: z.boolean(),
  serviceConnected: z.boolean(),
  inputReady: z.boolean(),
  canAutoSwitch: z.boolean(),
  currentImeId: z.string().nullable(),
  previousImeId: z.string().nullable(),
  focusedPackage: z.string().nullable(),
})

export const AndroidImeTargetSchema = z.object({
  serial: AndroidSerialSchema.optional(),
  agentUrl: z.string().url().max(256).optional(),
})

export const AndroidImeStatusQuerySchema = AndroidImeTargetSchema

export const AndroidImeSwitchBodySchema = AndroidImeTargetSchema.extend({
  action: z.enum(["enable", "restore"]),
})

export const AndroidImeInputBodySchema = AndroidImeTargetSchema.extend({
  text: z.string().max(4000).optional(),
  clearFirst: z.boolean().default(false),
  deleteCount: z.number().int().min(0).max(500).default(0),
  keycode: z
    .union([z.number().int().positive(), z.string().min(1).max(48)])
    .optional(),
  metaState: z.number().int().min(0).default(0),
  editorAction: AndroidImeEditorActionSchema.optional(),
  autoSwitch: z.boolean().default(true),
  restoreAfter: z.boolean().default(false),
})

export const AndroidImeActionResponseSchema = z.object({
  message: z.string(),
  switched: z.boolean(),
  restored: z.boolean(),
  status: AndroidImeStatusSchema,
})

export type AndroidImeEditorAction = z.infer<
  typeof AndroidImeEditorActionSchema
>
export type AndroidImeStatus = z.infer<typeof AndroidImeStatusSchema>
export type AndroidImeStatusQuery = z.infer<typeof AndroidImeStatusQuerySchema>
export type AndroidImeSwitchBody = z.infer<typeof AndroidImeSwitchBodySchema>
export type AndroidImeInputBody = z.infer<typeof AndroidImeInputBodySchema>
export type AndroidImeActionResponse = z.infer<
  typeof AndroidImeActionResponseSchema
>

export type AndroidQuickActionRunsResponse = z.infer<
  typeof AndroidQuickActionRunsResponseSchema
>
