import { z } from "@hono/zod-openapi"

export const PiDaemonHealthSchema = z.object({
  ok: z.boolean(),
  pid: z.number().int().min(1),
  processCount: z.number().int().min(0),
})

/** launchd 视角下的服务运行态；plist 是否存在与是否加载分别给出，便于区分未安装与未启动。 */
export const PiDaemonServiceStateSchema = z.object({
  label: z.string(),
  plistPath: z.string(),
  plistExists: z.boolean(),
  loaded: z.boolean(),
  running: z.boolean(),
  pid: z.number().int().min(1).nullable(),
  lastExitCode: z.number().int().nullable(),
})

export const PiDaemonStatusSchema = z.object({
  baseUrl: z.string(),
  port: z.number().int().min(0),
  reachable: z.boolean(),
  error: z.string().nullable(),
  health: PiDaemonHealthSchema.nullable(),
  service: PiDaemonServiceStateSchema,
})

/** 托管进程对外暴露的字段：不含 bridgeToken 与 extraEnv，避免把凭据带进页面。 */
export const PiDaemonProcessInfoSchema = z.object({
  id: z.string(),
  pid: z.number().int().min(1).nullable(),
  cwd: z.string(),
  sessionId: z.string(),
  sessionFile: z.string(),
  bridgePort: z.number().int().min(1).nullable(),
  /** 进程启动时间（毫秒级时间戳）。 */
  startedAt: z.number().int().min(0),
  alive: z.boolean(),
  exitReason: z.string().nullable(),
  seq: z.number().int().min(0),
})

export const PiDaemonProcessListSchema = z.object({
  processes: z.array(PiDaemonProcessInfoSchema),
})

export const PiDaemonBufferedEventSchema = z.object({
  seq: z.number().int().min(0),
  event: z.record(z.string(), z.unknown()),
})

export const PiDaemonProcessDetailSchema = z.object({
  process: PiDaemonProcessInfoSchema,
  latestStatuses: z.array(z.record(z.string(), z.unknown())),
  turnEvents: z.array(PiDaemonBufferedEventSchema),
})

export const PiDaemonProcessParamsSchema = z.object({
  id: z.string().trim().min(1).max(200),
})

export const PI_DAEMON_RPC_METHODS = [
  "getState",
  "getSessionStats",
  "getAvailableModels",
  "getAvailableThinkingLevels",
  "getCommands",
  "compact",
  "setSessionName",
  "setModel",
  "setThinkingLevel",
] as const

export const PiDaemonRpcMethodSchema = z.enum(PI_DAEMON_RPC_METHODS)

export const PiDaemonRpcBodySchema = z.object({
  method: PiDaemonRpcMethodSchema,
  args: z.array(z.unknown()).max(4).default([]),
})

export const PiDaemonRpcResultSchema = z.object({
  method: PiDaemonRpcMethodSchema,
  data: z.unknown().nullable(),
})

export const PI_DAEMON_SERVICE_ACTIONS = ["start", "stop", "restart"] as const

export const PiDaemonServiceActionSchema = z.object({
  action: z.enum(PI_DAEMON_SERVICE_ACTIONS),
})

/** daemon SSE 事件（传输例外，仅用于前端刷新缓存与展示，不是真相来源）。 */
export const PiDaemonSseEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("process_started"),
    process: PiDaemonProcessInfoSchema,
  }),
  z.object({
    type: z.literal("process_updated"),
    process: PiDaemonProcessInfoSchema,
  }),
  z.object({
    type: z.literal("process_exited"),
    processId: z.string(),
    sessionId: z.string(),
    reason: z.string(),
    at: z.number().int(),
  }),
  z.object({
    type: z.literal("pi_event"),
    processId: z.string(),
    sessionId: z.string(),
    seq: z.number().int(),
    event: z.record(z.string(), z.unknown()),
  }),
])
