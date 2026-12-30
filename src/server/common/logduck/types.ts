export type LogDuckLevel = "debug" | "info" | "warn" | "error"

/** 与 LogDuck `LogInput` 对齐的单条日志；timestamp 是客户端毫秒时间戳。 */
export type LogDuckLogEntry = {
  app: string
  version: string
  platform: string
  device_id: string
  level: LogDuckLevel
  message: string
  timestamp: number
  tag?: string
  stack?: string
  duration_ms?: number
  trace_id?: string
  images?: string[]
  extra?: Record<string, unknown>
}
