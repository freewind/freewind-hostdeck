import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { hostname } from "node:os"
import path from "node:path"
import {
  APP_VERSION,
  DATA_DIR,
  LOGDUCK_QUEUE_DIR,
  LOGDUCK_URL,
} from "@server/env"
import { SHARD_MAX_ENTRIES, ShardQueue, type ShardSendResult } from "./queue"
import { currentTraceId } from "./trace"
import type { LogDuckLevel, LogDuckLogEntry } from "./types"

export const LOGDUCK_APP = "freewind-hostdeck"

const SEND_TIMEOUT_MS = 3_000
const IMAGE_UPLOAD_TIMEOUT_MS = 5_000
const MAX_IMAGES_PER_LOG = 10
const FLUSH_LIMIT_MS = 1_500
const MEMORY_BATCH_INTERVAL_MS = 5_000
const MESSAGE_LIMIT = 2_000
const STACK_LIMIT = 4_000

/** 日志里出现这些键名的值统一脱敏，避免把凭据打进集中日志。 */
const SECRET_KEY_PATTERN =
  /pass(word)?|secret|token|authorization|cookie|api[-_]?key/i

export type LogDuckImageInput = {
  buffer: Buffer
  filename?: string
  mimeType?: string
}

export type LogDuckOptions = {
  tag?: string
  traceId?: string
  durationMs?: number
  stack?: string
  images?: string[]
  extra?: Record<string, unknown>
}

export type SpanContext = {
  /** 累计工作量计数：items / db_queries / http_calls / fs_reads / cache_hits… */
  count: (key: string, delta?: number) => void
  add: (key: string, value: unknown) => void
}

export type SpanOptions = {
  tag?: string
  traceId?: string
  /** 高频轮询用：预算内不打 info，只在超出预算或出错时上报，避免日志本身成为噪音。 */
  onlyWhenSlow?: boolean
}

export type HeartbeatOptions = {
  intervalSec?: number
  enabled?: boolean
  host?: string
  status?: () => "ok" | "degraded" | "error"
  message?: () => string | undefined
  metrics: () => Record<string, unknown>
}

// 测试环境不启用上报：否则单测会往真实队列目录写文件、向真实 LogDuck 发请求。
const isTestEnv = process.env.NODE_ENV === "test" || Boolean(process.env.VITEST)
const enabled = LOGDUCK_URL.length > 0 && !isTestEnv
const processRole = (process.env.HOSTDECK_PROCESS_ROLE ?? "").trim()

const platform = (() => {
  if (process.platform === "darwin") return "macos"
  if (process.platform === "win32") return "windows"
  return process.platform
})()

const warnToStderr = (message: string): void => {
  process.stderr.write(`[hostdeck] [logduck] ${message}\n`)
}

const describe = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

const truncate = (value: string, limit: number): string =>
  value.length > limit ? `${value.slice(0, limit)}…` : value

const sanitizeValue = (value: unknown, depth: number): unknown => {
  if (depth > 3) return "[truncated]"
  if (typeof value === "string") return truncate(value, MESSAGE_LIMIT)
  if (value === null || typeof value !== "object") return value
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => sanitizeValue(item, depth + 1))
  }
  const result: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    result[key] = SECRET_KEY_PATTERN.test(key)
      ? "[redacted]"
      : sanitizeValue(item, depth + 1)
  }
  return result
}

const sanitizeExtra = (
  extra: Record<string, unknown>
): Record<string, unknown> => sanitizeValue(extra, 0) as Record<string, unknown>

const readOrCreateId = (file: string, make: () => string): string => {
  try {
    if (existsSync(file)) {
      const existing = readFileSync(file, "utf8").trim()
      if (existing) return existing
    }
    const value = make()
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, value, "utf8")
    return value
  } catch {
    return make()
  }
}

let cachedDeviceId: string | null = null
const deviceId = (): string => {
  cachedDeviceId ??= readOrCreateId(
    path.join(DATA_DIR, "logduck-device-id"),
    () => `dev_${randomBytes(8).toString("hex")}`
  )
  return cachedDeviceId
}

let cachedInstanceId: string | null = null
const instanceId = (): string => {
  cachedInstanceId ??= readOrCreateId(
    path.join(DATA_DIR, "logduck-instance-id"),
    () =>
      // 无 NODE_ENV 的 systemd/launchd 服务同样算正式实例，只有显式开发模式才带 dev。
      `${hostname()}-${process.env.NODE_ENV === "development" ? "dev" : "prod"}-${randomBytes(2).toString("hex")}`
  )
  return cachedInstanceId
}

const postLogs = async (
  entries: LogDuckLogEntry[]
): Promise<ShardSendResult> => {
  try {
    const response = await fetch(`${LOGDUCK_URL}/api/logs`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(entries),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    })
    if (response.ok) return "sent"
    if (response.status >= 400 && response.status < 500) return "drop"
    return "retry"
  } catch {
    return "retry"
  }
}

/**
 * 一次性子进程（task / query / mutation / validation）的内存攒批：
 * 这些进程并发且短命，不建磁盘队列，退出前限时发一次，失败即放弃。
 */
class MemoryBatch {
  private entries: LogDuckLogEntry[] = []
  private timer: NodeJS.Timeout | null = null
  private flushing: Promise<void> | null = null

  push(entry: LogDuckLogEntry): void {
    this.entries.push(entry)
    if (entry.level === "error" || this.entries.length >= SHARD_MAX_ENTRIES) {
      void this.flush()
      return
    }
    if (!this.timer) {
      const timer = setTimeout(() => {
        this.timer = null
        void this.flush()
      }, MEMORY_BATCH_INTERVAL_MS)
      timer.unref()
      this.timer = timer
    }
  }

  flush(timeoutMs = FLUSH_LIMIT_MS): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    if (this.flushing) return this.flushing
    const batch = this.entries
    this.entries = []
    if (batch.length === 0) return Promise.resolve()
    const send = postLogs(batch).then(
      (result) => {
        if (result === "drop") warnToStderr("LogDuck 拒收日志批次，已丢弃")
      },
      () => warnToStderr("日志批次发送失败，已丢弃")
    )
    const limit = new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, timeoutMs)
      timer.unref()
    })
    const run = Promise.race([send, limit]).finally(() => {
      this.flushing = null
    })
    this.flushing = run
    return run
  }
}

let mainQueue: ShardQueue | null = null
let memoryBatch: MemoryBatch | null = null

const ensureMainQueue = (): ShardQueue => {
  if (mainQueue) return mainQueue
  mainQueue = new ShardQueue({
    dir: path.join(LOGDUCK_QUEUE_DIR, "server"),
    send: postLogs,
    onWarn: warnToStderr,
  })
  mainQueue.start()
  return mainQueue
}

const buildEntry = (
  level: LogDuckLevel,
  message: string,
  options: LogDuckOptions = {}
): LogDuckLogEntry => {
  const traceId =
    options.traceId ??
    currentTraceId() ??
    (processRole ? process.env.HOSTDECK_TRACE_ID || undefined : undefined)
  const extra: Record<string, unknown> = {
    ...(processRole ? { role: processRole } : {}),
    ...(options.extra ?? {}),
  }
  const entry: LogDuckLogEntry = {
    app: LOGDUCK_APP,
    version: APP_VERSION,
    platform,
    device_id: deviceId(),
    level,
    message: truncate(message, MESSAGE_LIMIT),
    timestamp: Date.now(),
  }
  if (options.tag) entry.tag = options.tag
  if (options.stack) entry.stack = truncate(options.stack, STACK_LIMIT)
  if (options.durationMs !== undefined) {
    entry.duration_ms = Math.max(0, Math.round(options.durationMs))
  }
  if (traceId) entry.trace_id = traceId
  if (options.images && options.images.length > 0) {
    entry.images = options.images.slice(0, MAX_IMAGES_PER_LOG)
  }
  if (Object.keys(extra).length > 0) entry.extra = sanitizeExtra(extra)
  return entry
}

const uploadImage = async (
  image: LogDuckImageInput
): Promise<string | null> => {
  if (!enabled || image.buffer.length === 0) return null
  try {
    const form = new FormData()
    const mimeType = image.mimeType ?? "image/png"
    const filename = image.filename ?? "screenshot.png"
    form.append(
      "file",
      new Blob([new Uint8Array(image.buffer)], { type: mimeType }),
      filename
    )
    const response = await fetch(`${LOGDUCK_URL}/api/images`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(IMAGE_UPLOAD_TIMEOUT_MS),
    })
    if (!response.ok) return null
    const data = (await response.json()) as { id?: unknown }
    return typeof data.id === "string" && data.id.trim() ? data.id.trim() : null
  } catch {
    return null
  }
}

/**
 * 异步上报带截图附件的日志（两步：POST /api/images -> POST /api/logs）。
 * 绝不阻塞主业务流程，也不向外抛异常；若图片上传失败，仍会保留文字日志。
 */
const emitWithImages = (
  level: LogDuckLevel,
  message: string,
  images: LogDuckImageInput[],
  options: Omit<LogDuckOptions, "images"> = {}
): void => {
  if (!enabled) return
  const entryBase = buildEntry(level, message, options)
  const limited = images
    .filter((img) => img.buffer.length > 0)
    .slice(0, MAX_IMAGES_PER_LOG)
  if (limited.length === 0) {
    emit(level, message, options)
    return
  }
  void (async () => {
    try {
      const uploadedIds = (await Promise.all(limited.map(uploadImage))).filter(
        (id): id is string => id !== null
      )
      const entry: LogDuckLogEntry =
        uploadedIds.length > 0
          ? { ...entryBase, images: uploadedIds }
          : entryBase
      const result = await postLogs([entry])
      if (result === "retry" && !processRole) {
        ensureMainQueue().enqueue(entry)
      } else if (result === "drop") {
        warnToStderr("LogDuck 拒收带图日志，已丢弃")
      }
    } catch (caught) {
      warnToStderr(`带图日志上报失败：${describe(caught)}`)
    }
  })()
}

const emit = (
  level: LogDuckLevel,
  message: string,
  options?: LogDuckOptions
): void => {
  if (!enabled) return
  try {
    const entry = buildEntry(level, message, options)
    if (processRole) {
      memoryBatch ??= new MemoryBatch()
      memoryBatch.push(entry)
      return
    }
    ensureMainQueue().enqueue(entry)
  } catch (error) {
    warnToStderr(`构造日志失败：${describe(error)}`)
  }
}

const info = (message: string, options?: LogDuckOptions): void =>
  emit("info", message, options)
const warn = (message: string, options?: LogDuckOptions): void =>
  emit("warn", message, options)
const error = (message: string, options?: LogDuckOptions): void =>
  emit("error", message, options)
const debug = (message: string, options?: LogDuckOptions): void =>
  emit("debug", message, options)

/**
 * 性能埋点：一次操作只打一条汇总日志，超自带预算升 warn。
 * 禁止在循环里逐条打；工作量与子调用计数放进 extra 供排查 N+1。
 */
const span = async <T>(
  op: string,
  budgetMs: number,
  fn: (ctx: SpanContext) => T | Promise<T>,
  options: SpanOptions = {}
): Promise<T> => {
  const started = performance.now()
  const extra: Record<string, unknown> = {}
  const ctx: SpanContext = {
    count(key, delta = 1) {
      const previous = extra[key]
      extra[key] = (typeof previous === "number" ? previous : 0) + delta
    },
    add(key, value) {
      extra[key] = value
    },
  }
  try {
    const value = await fn(ctx)
    const durationMs = Math.round(performance.now() - started)
    const exceeded = durationMs > budgetMs
    if (!options.onlyWhenSlow || exceeded) {
      emit(exceeded ? "warn" : "info", op, {
        tag: options.tag ?? "perf",
        traceId: options.traceId,
        durationMs,
        extra: { ...extra, budget_ms: budgetMs },
      })
    }
    return value
  } catch (caught) {
    const durationMs = Math.round(performance.now() - started)
    emit("error", op, {
      tag: options.tag ?? "perf",
      traceId: options.traceId,
      durationMs,
      stack: caught instanceof Error ? caught.stack : undefined,
      extra: {
        ...extra,
        budget_ms: budgetMs,
        error: describe(caught),
      },
    })
    throw caught
  }
}

/**
 * 心跳：按 (app, instance_id) 覆盖最新快照，断网不补传。
 * 由服务端主进程调用，并注入防泄漏指标（内存、句柄、积压、连接数）。
 */
const startHeartbeat = (options: HeartbeatOptions): (() => void) => {
  if (!enabled || options.enabled === false) return () => {}
  const intervalSec = options.intervalSec ?? 60
  const startedAt = Date.now()
  let stopped = false
  const send = async (): Promise<void> => {
    if (stopped) return
    try {
      const message = options.message?.()
      const body = {
        app: LOGDUCK_APP,
        instance_id: instanceId(),
        version: APP_VERSION,
        platform,
        host: options.host ?? hostname(),
        status: options.status?.() ?? "ok",
        interval_sec: intervalSec,
        uptime_sec: Math.round((Date.now() - startedAt) / 1000),
        ...(message ? { message } : {}),
        metrics: options.metrics(),
      }
      await fetch(`${LOGDUCK_URL}/api/heartbeat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      })
    } catch {
      // 心跳失败不重试：下一周期覆盖最新快照即可。
    }
  }
  void send()
  const timer = setInterval(() => {
    void send()
  }, intervalSec * 1000)
  timer.unref()
  return () => {
    stopped = true
    clearInterval(timer)
  }
}

const flush = async (timeoutMs = FLUSH_LIMIT_MS): Promise<void> => {
  if (!enabled) return
  if (processRole) {
    await memoryBatch?.flush(timeoutMs)
    return
  }
  await mainQueue?.flush(timeoutMs)
}

const shutdown = async (timeoutMs = FLUSH_LIMIT_MS): Promise<void> => {
  if (!enabled) return
  mainQueue?.stop()
  await mainQueue?.flush(timeoutMs)
}

const pendingCount = (): number => mainQueue?.pendingCount() ?? 0

/** 一次性子进程的环境：标注角色与父级 trace_id，让子进程日志可归因。 */
export const workerProcessEnv = (
  role: string,
  base: NodeJS.ProcessEnv = process.env
): NodeJS.ProcessEnv => {
  const traceId = currentTraceId() ?? base.HOSTDECK_TRACE_ID
  return {
    ...base,
    HOSTDECK_PROCESS_ROLE: role,
    ...(traceId ? { HOSTDECK_TRACE_ID: traceId } : {}),
  }
}

export const logduck = {
  app: LOGDUCK_APP,
  isEnabled: () => enabled,
  instanceId,
  pendingCount,
  info,
  warn,
  error,
  debug,
  emitWithImages,
  uploadImage,
  span,
  startHeartbeat,
  flush,
  shutdown,
}
