import type { LogDuckLevel, LogDuckLogInput } from "@shared/api-contract"
import {
  getWebDeviceId,
  LOGDUCK_APP,
  newTraceId,
  sendLogDuckLogs,
  sendLogDuckLogsBeacon,
  setRequestLogSink,
  webAppVersion,
} from "@shared/client-api"

const MEMORY_LIMIT = 20
const FLUSH_INTERVAL_MS = 5_000
const PENDING_STORAGE_KEY = "logduck_pending"
const PENDING_LIMIT = 200
const MESSAGE_LIMIT = 2_000
const STACK_LIMIT = 4_000
const SECRET_KEY_PATTERN =
  /pass(word)?|secret|token|authorization|cookie|api[-_]?key/i

export type WebLogOptions = {
  tag?: string
  traceId?: string
  durationMs?: number
  stack?: string
  extra?: Record<string, unknown>
}

export type WebSpanContext = {
  count: (key: string, delta?: number) => void
  add: (key: string, value: unknown) => void
}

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

let buffer: LogDuckLogInput[] = []
let flushTimer: ReturnType<typeof setTimeout> | null = null
let flushing = false

const currentUrl = (): string | undefined => {
  try {
    return `${window.location.pathname}${window.location.search}`
  } catch {
    return undefined
  }
}

const buildEntry = (
  level: LogDuckLevel,
  message: string,
  options: WebLogOptions = {}
): LogDuckLogInput => {
  const extra: Record<string, unknown> = { ...(options.extra ?? {}) }
  const url = currentUrl()
  if (url && extra.url === undefined) extra.url = url
  const entry: LogDuckLogInput = {
    app: LOGDUCK_APP,
    version: webAppVersion(),
    platform: "web",
    device_id: getWebDeviceId(),
    level,
    message: truncate(message, MESSAGE_LIMIT),
    timestamp: Date.now(),
  }
  if (options.tag) entry.tag = options.tag
  if (options.stack) entry.stack = truncate(options.stack, STACK_LIMIT)
  if (options.durationMs !== undefined) {
    entry.duration_ms = Math.max(0, Math.round(options.durationMs))
  }
  if (options.traceId) entry.trace_id = options.traceId
  if (Object.keys(extra).length > 0) {
    entry.extra = sanitizeValue(extra, 0) as Record<string, unknown>
  }
  return entry
}

const readPending = (): LogDuckLogInput[] => {
  try {
    const raw = window.localStorage.getItem(PENDING_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? (parsed as LogDuckLogInput[]) : []
  } catch {
    return []
  }
}

const writePending = (entries: LogDuckLogInput[]): void => {
  try {
    if (entries.length === 0) {
      window.localStorage.removeItem(PENDING_STORAGE_KEY)
      return
    }
    window.localStorage.setItem(PENDING_STORAGE_KEY, JSON.stringify(entries))
  } catch {
    // 写不了 localStorage 就放弃兜底，绝不影响页面。
  }
}

/** 断网兜底：上限 200 条，超出时优先保留 warn / error。 */
const storePending = (entries: LogDuckLogInput[]): void => {
  if (entries.length === 0) return
  const merged = [...readPending(), ...entries]
  if (merged.length <= PENDING_LIMIT) {
    writePending(merged)
    return
  }
  const important = merged.filter(
    (item) => item.level === "error" || item.level === "warn"
  )
  const rest = merged.filter(
    (item) => item.level !== "error" && item.level !== "warn"
  )
  const keptImportant = important.slice(-PENDING_LIMIT)
  const remaining = PENDING_LIMIT - keptImportant.length
  const keptRest = remaining > 0 ? rest.slice(-remaining) : []
  writePending(
    [...merged].filter(
      (item) => keptImportant.includes(item) || keptRest.includes(item)
    )
  )
}

const sendBatch = async (): Promise<void> => {
  if (flushing || buffer.length === 0) return
  flushing = true
  const batch = buffer
  buffer = []
  if (flushTimer) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  try {
    const ok = await sendLogDuckLogs(batch)
    if (!ok) storePending(batch)
  } finally {
    flushing = false
  }
}

const scheduleFlush = (): void => {
  if (flushTimer) return
  flushTimer = setTimeout(() => {
    flushTimer = null
    void sendBatch()
  }, FLUSH_INTERVAL_MS)
}

const push = (entry: LogDuckLogInput): void => {
  buffer.push(entry)
  if (entry.level === "error" || buffer.length >= MEMORY_LIMIT) {
    void sendBatch()
    return
  }
  scheduleFlush()
}

const emit = (
  level: LogDuckLevel,
  message: string,
  options?: WebLogOptions
): void => {
  try {
    push(buildEntry(level, message, options))
  } catch {
    // 日志构造失败静默丢弃，绝不影响业务。
  }
}

const info = (message: string, options?: WebLogOptions): void =>
  emit("info", message, options)
const warn = (message: string, options?: WebLogOptions): void =>
  emit("warn", message, options)
const error = (message: string, options?: WebLogOptions): void =>
  emit("error", message, options)

/** 页面隐藏 / 卸载时用 sendBeacon 立即甩出剩余日志与断网兜底。 */
const flushOnHide = (): void => {
  const remaining = [...readPending(), ...buffer]
  buffer = []
  if (flushTimer) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  if (remaining.length === 0) return
  const sent = sendLogDuckLogsBeacon(remaining)
  if (sent) {
    writePending([])
  } else {
    storePending(remaining)
  }
}

/** 断网恢复后补传本地兜底并清空。 */
const drainPending = async (): Promise<void> => {
  const pending = readPending()
  if (pending.length === 0) return
  const ok = await sendLogDuckLogs(pending)
  if (ok) writePending([])
}

const span = async <T>(
  op: string,
  budgetMs: number,
  fn: (ctx: WebSpanContext) => T | Promise<T>,
  options: { tag?: string; traceId?: string } = {}
): Promise<T> => {
  const started = performance.now()
  const extra: Record<string, unknown> = {}
  const ctx: WebSpanContext = {
    count(key, delta = 1) {
      const previous = extra[key]
      extra[key] = (typeof previous === "number" ? previous : 0) + delta
    },
    add(key, value) {
      extra[key] = value
    },
  }
  const traceId = options.traceId ?? newTraceId()
  try {
    const value = await fn(ctx)
    const durationMs = Math.round(performance.now() - started)
    const exceeded = durationMs > budgetMs
    emit(exceeded ? "warn" : "info", op, {
      tag: options.tag ?? "perf",
      traceId,
      durationMs,
      extra: { ...extra, budget_ms: budgetMs },
    })
    return value
  } catch (caught) {
    const durationMs = Math.round(performance.now() - started)
    emit("error", op, {
      tag: options.tag ?? "perf",
      traceId,
      durationMs,
      stack: caught instanceof Error ? caught.stack : undefined,
      extra: {
        ...extra,
        budget_ms: budgetMs,
        error: caught instanceof Error ? caught.message : String(caught),
      },
    })
    throw caught
  }
}

export const reportErrorBoundary = (
  error: unknown,
  componentStack: string | null | undefined,
  context?: { host?: string; feature?: string }
): void => {
  const message =
    error instanceof Error ? error.message : String(error ?? "未知错误")
  const extra: Record<string, unknown> = {}
  if (componentStack) extra.component_stack = componentStack
  if (context?.host) extra.host = context.host
  if (context?.feature) extra.feature = context.feature
  emit("error", `渲染异常：${message}`, {
    tag: "error",
    stack: error instanceof Error ? error.stack : undefined,
    extra: Object.keys(extra).length > 0 ? extra : undefined,
  })
}

let hooksInstalled = false

/** 3 个钩子 + 请求层接入 + 页面生命周期：error、unhandledrejection、pagehide/visibility、online。 */
const installGlobalErrorHooks = (): void => {
  if (hooksInstalled || typeof window === "undefined") return
  hooksInstalled = true
  setRequestLogSink((level, message, extra, options) => {
    emit(level, message, {
      tag: options.tag,
      traceId: options.traceId,
      durationMs: options.durationMs,
      extra,
    })
  })
  window.addEventListener("error", (event) => {
    emit("error", `未捕获错误：${event.message || "脚本错误"}`, {
      tag: "error",
      stack: event.error instanceof Error ? event.error.stack : undefined,
      extra: {
        filename: event.filename,
        lineno: event.lineno,
        colno: event.colno,
      },
    })
  })
  window.addEventListener("unhandledrejection", (event) => {
    const reason: unknown = event.reason
    emit("error", `未处理的 Promise 拒绝：${reasonText(reason)}`, {
      tag: "error",
      stack: reason instanceof Error ? reason.stack : undefined,
    })
  })
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushOnHide()
  })
  window.addEventListener("pagehide", flushOnHide)
  window.addEventListener("online", () => {
    void drainPending()
  })
  void drainPending()
}

const reasonText = (reason: unknown): string =>
  reason instanceof Error ? reason.message : String(reason ?? "未知原因")

export const logduck = {
  app: LOGDUCK_APP,
  newTraceId,
  info,
  warn,
  error,
  span,
  reportErrorBoundary,
  installGlobalErrorHooks,
  flush: sendBatch,
  flushOnHide,
  drainPending,
}
