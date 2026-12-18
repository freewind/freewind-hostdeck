import { z } from "zod"

export const LogDuckLevelSchema = z.enum(["debug", "info", "warn", "error"])

/** 与 LogDuck `LogInput` 对齐的单条日志结构（web → 同源代理 → LogDuck）。 */
export const LogDuckLogInputSchema = z.object({
  app: z.string().min(1),
  version: z.string().optional(),
  platform: z.string().optional(),
  device_id: z.string().optional(),
  level: LogDuckLevelSchema,
  tag: z.string().optional(),
  message: z.string().min(1),
  stack: z.string().optional(),
  duration_ms: z.number().int().nonnegative().optional(),
  trace_id: z.string().optional(),
  extra: z.record(z.string(), z.unknown()).optional(),
  timestamp: z.number().int().nonnegative().optional(),
})

/** 单条或整批（浏览器内存攒批上限 20~100 条）。 */
export const LogDuckLogBatchSchema = z.union([
  LogDuckLogInputSchema,
  z.array(LogDuckLogInputSchema).min(1).max(200),
])

export type LogDuckLevel = z.infer<typeof LogDuckLevelSchema>
export type LogDuckLogInput = z.infer<typeof LogDuckLogInputSchema>
