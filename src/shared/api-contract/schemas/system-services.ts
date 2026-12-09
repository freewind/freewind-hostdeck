import { z } from "zod"

export const ServiceDomainSchema = z.enum(["user", "global", "system"])

export const ServiceStateSchema = z.enum([
  "running",
  "stopped",
  "failed",
  "disabled",
])

/** 一条 launchd 服务：plist 元数据 + 运行时状态。 */
export const SystemServiceSchema = z.object({
  label: z.string(),
  domain: ServiceDomainSchema,
  filePath: z.string(),
  /** plist 文件是否还在原处（卸载后为 false） */
  exists: z.boolean(),
  loaded: z.boolean(),
  disabled: z.boolean(),
  state: ServiceStateSchema,
  pid: z.number().nullable(),
  lastExitCode: z.number().nullable(),
  startedAt: z.number().nullable(),
  program: z.string(),
  args: z.array(z.string()),
  runAtLoad: z.boolean(),
  keepAlive: z.boolean(),
  startInterval: z.number().nullable(),
  workingDirectory: z.string().nullable(),
  stdoutPath: z.string().nullable(),
  stderrPath: z.string().nullable(),
  environment: z.record(z.string(), z.string()),
  processType: z.string().nullable(),
  throttleInterval: z.number().nullable(),
  /** 位于系统目录、需要 root 才能改动的服务 */
  requiresRoot: z.boolean(),
  /** 当前监听的 TCP 端口（按 PID 关联，未运行或无法获取时为空数组）。 */
  listeningPorts: z.array(z.number().int().positive()).default([]),
  /** plist 原文 */
  plist: z.string(),
})

export const ServicesResponseSchema = z.object({
  services: z.array(SystemServiceSchema),
  /** 读取过程中跳过的 plist 及原因 */
  skipped: z.array(z.object({ path: z.string(), reason: z.string() })),
})

/** 同域内可存在多个共用同一 Label 的 plist，通过单个文件名精准定位具体文件（拒绝路径片段）。 */
export const ServicePlistFileNameSchema = z
  .string()
  .min(6)
  .max(255)
  .refine(
    (value) =>
      value.endsWith(".plist") &&
      value !== ".plist" &&
      value !== "." &&
      value !== ".." &&
      !value.includes("/") &&
      !value.includes("\\") &&
      !value.includes("\0"),
    "plist 文件名非法"
  )

export const ServiceTargetQuerySchema = z.object({
  label: z
    .string()
    .min(1)
    .max(255)
    .regex(/^[A-Za-z0-9._@-]+$/, "服务标识包含非法字符"),
  domain: ServiceDomainSchema,
  fileName: ServicePlistFileNameSchema.optional(),
})

export const ServiceTargetBodySchema = z.object({
  label: z
    .string()
    .min(1)
    .max(255)
    .regex(/^[A-Za-z0-9._@-]+$/, "服务标识包含非法字符"),
  domain: ServiceDomainSchema,
  fileName: ServicePlistFileNameSchema.optional(),
})

export const ServiceEnabledBodySchema = ServiceTargetBodySchema.extend({
  disabled: z.boolean(),
})

export const ServiceLogStreamSchema = z.enum(["stderr", "stdout"])

export const ServiceLogsQuerySchema = ServiceTargetQuerySchema.extend({
  stream: ServiceLogStreamSchema.default("stderr"),
  lines: z.coerce.number().int().min(10).max(1000).default(200),
})

export const ServiceLogsResponseSchema = z.object({
  label: z.string(),
  domain: ServiceDomainSchema,
  stream: ServiceLogStreamSchema,
  /** plist 中声明的日志文件路径；未配置时为 null。 */
  path: z.string().nullable(),
  exists: z.boolean(),
  size: z.number().int().nonnegative(),
  /** 文件最近修改时间（秒级时间戳）。 */
  modified: z.number().int().nonnegative().nullable(),
  truncated: z.boolean(),
  content: z.string(),
})
