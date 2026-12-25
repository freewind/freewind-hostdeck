import { z } from "@hono/zod-openapi"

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

export const AndroidRedroidStartBodySchema = z.object({
  id: AndroidRedroidIdSchema,
  width: z.number().int().min(360).max(2160).default(720),
  height: z.number().int().min(640).max(3840).default(1280),
  dpi: z.number().int().min(120).max(640).default(320),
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
export type AndroidOverview = z.infer<typeof AndroidOverviewSchema>
