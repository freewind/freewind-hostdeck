import { z } from "zod"

export const ScheduleTriggerTypeSchema = z.enum(["cron", "interval"])

export const ScheduleRunStatusSchema = z.enum([
  "running",
  "succeeded",
  "failed",
  "timed_out",
  "skipped",
])

export const ScheduleTriggerSourceSchema = z.enum(["scheduled", "manual"])

export const ScheduleJobSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  enabled: z.boolean(),
  triggerType: ScheduleTriggerTypeSchema,
  cronExpr: z.string().nullable(),
  intervalSeconds: z.number().int().nullable(),
  /** 中文可读的触发规则说明（服务端计算，前后端一致）。 */
  scheduleLabel: z.string(),
  command: z.string(),
  workingDirectory: z.string(),
  timeoutSeconds: z.number().int(),
  allowOverlap: z.boolean(),
  /** 正在执行中的运行数量（用于展示运行中徽标与防重复触发）。 */
  runningCount: z.number().int().nonnegative(),
  nextRunAt: z.number().int().nullable(),
  lastRunAt: z.number().int().nullable(),
  lastStatus: ScheduleRunStatusSchema.nullable(),
  lastExitCode: z.number().int().nullable(),
  lastDurationMs: z.number().int().nullable(),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
})

export const ScheduleJobListResponseSchema = z.object({
  jobs: z.array(ScheduleJobSchema),
  /** 调度器当前是否处于运行状态（开发中间件或未启动常驻定时器时为 false）。 */
  schedulerActive: z.boolean(),
  now: z.number().int(),
})

export const ScheduleJobInputBaseSchema = z.object({
  name: z.string().trim().min(1, "请填写任务名称").max(120, "任务名称过长"),
  description: z.string().trim().max(500).default(""),
  enabled: z.boolean().default(true),
  triggerType: ScheduleTriggerTypeSchema,
  cronExpr: z.string().trim().max(120).nullable().default(null),
  intervalSeconds: z
    .number()
    .int()
    .min(10, "间隔至少 10 秒")
    .max(31_536_000)
    .nullable()
    .default(null),
  command: z
    .string()
    .trim()
    .min(1, "请填写要执行的命令")
    .max(10_000, "命令过长"),
  workingDirectory: z.string().trim().max(1024).default(""),
  timeoutSeconds: z
    .number()
    .int()
    .min(1, "超时至少 1 秒")
    .max(86_400, "超时最多 24 小时")
    .default(300),
  allowOverlap: z.boolean().default(false),
})

export const CreateScheduleJobBodySchema =
  ScheduleJobInputBaseSchema.superRefine((data, ctx) => {
    if (data.triggerType === "cron" && !data.cronExpr) {
      ctx.addIssue({
        code: "custom",
        path: ["cronExpr"],
        message: "请填写 Cron 表达式",
      })
    }
    if (data.triggerType === "interval" && data.intervalSeconds === null) {
      ctx.addIssue({
        code: "custom",
        path: ["intervalSeconds"],
        message: "请填写固定间隔秒数",
      })
    }
  })

export const UpdateScheduleJobBodySchema = ScheduleJobInputBaseSchema.partial()

export const ScheduleIdParamsSchema = z.object({
  id: z.string().min(1).max(120),
})

export const ScheduleRunIdParamsSchema = z.object({
  runId: z.string().min(1).max(120),
})

export const ScheduleRunSummarySchema = z.object({
  id: z.string(),
  jobId: z.string(),
  jobName: z.string(),
  triggerSource: ScheduleTriggerSourceSchema,
  status: ScheduleRunStatusSchema,
  startedAt: z.number().int(),
  finishedAt: z.number().int().nullable(),
  durationMs: z.number().int().nullable(),
  exitCode: z.number().int().nullable(),
  errorMessage: z.string().nullable(),
  truncated: z.boolean(),
})

export const ScheduleRunDetailSchema = ScheduleRunSummarySchema.extend({
  stdout: z.string(),
  stderr: z.string(),
})

export const ScheduleRunsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
})

export const ScheduleRunsResponseSchema = z.object({
  runs: z.array(ScheduleRunSummarySchema),
})

export const ScheduleRunAcceptedSchema = z.object({
  run: ScheduleRunSummarySchema,
})

export const SchedulePreviewBodySchema = z.object({
  triggerType: ScheduleTriggerTypeSchema,
  cronExpr: z.string().trim().max(120).nullable().optional(),
  intervalSeconds: z
    .number()
    .int()
    .min(10)
    .max(31_536_000)
    .nullable()
    .optional(),
  count: z.number().int().min(1).max(10).default(5),
})

export const SchedulePreviewResponseSchema = z.object({
  valid: z.boolean(),
  description: z.string(),
  error: z.string().nullable(),
  nextRuns: z.array(z.number().int()),
})

/** 系统定时任务：Crontab 条目。 */
export const SystemCrontabEntrySchema = z.object({
  /** 原文中的 0-based 行号，用于在界面定位与切换注释。 */
  lineIndex: z.number().int().nonnegative(),
  raw: z.string(),
  enabled: z.boolean(),
  schedule: z.string(),
  command: z.string(),
  description: z.string(),
  valid: z.boolean(),
  nextRuns: z.array(z.number().int()),
})

export const SystemCrontabSchema = z.object({
  supported: z.boolean(),
  raw: z.string(),
  entries: z.array(SystemCrontabEntrySchema),
  envLines: z.array(z.string()),
  error: z.string().nullable(),
})

export const SystemLaunchdScheduleSchema = z.object({
  label: z.string(),
  domain: z.enum(["user", "global", "system"]),
  filePath: z.string(),
  requiresRoot: z.boolean(),
  loaded: z.boolean(),
  disabled: z.boolean(),
  state: z.enum(["running", "stopped", "failed", "disabled"]),
  pid: z.number().int().nullable(),
  lastExitCode: z.number().int().nullable(),
  program: z.string(),
  args: z.array(z.string()),
  startInterval: z.number().nullable(),
  hasCalendarInterval: z.boolean(),
  scheduleLabel: z.string(),
  hasLogs: z.boolean(),
})

export const SystemTimerSchema = z.object({
  unit: z.string(),
  activates: z.string(),
  nextRunAt: z.number().int().nullable(),
  lastRunAt: z.number().int().nullable(),
  rawNext: z.string(),
  rawLast: z.string(),
})

export const SystemSchedulesResponseSchema = z.object({
  platform: z.string(),
  crontab: SystemCrontabSchema,
  launchd: z.array(SystemLaunchdScheduleSchema),
  systemdTimers: z.array(SystemTimerSchema),
  systemdError: z.string().nullable(),
  now: z.number().int(),
})

export const UpdateSystemCrontabBodySchema = z.object({
  raw: z.string().max(200_000, "Crontab 内容过长"),
})

export const RunSystemCrontabBodySchema = z.object({
  command: z.string().trim().min(1, "命令不能为空").max(10_000),
  timeoutSeconds: z.number().int().min(1).max(300).default(60),
})

export const RunSystemCrontabResponseSchema = z.object({
  command: z.string(),
  exitCode: z.number().int().nullable(),
  timedOut: z.boolean(),
  durationMs: z.number().int().nonnegative(),
  stdout: z.string(),
  stderr: z.string(),
  truncated: z.boolean(),
})
