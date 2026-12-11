import type { McpBridgeLogEntry, McpBridgeLogLevel } from "@shared/api-contract"

export type Logger = {
  info(line: string): void
  warn(line: string): void
  error(line: string): void
}

export const silent: Logger = {
  info() {},
  warn() {},
  error() {},
}

export function tagged(log: Logger, tag: string): Logger {
  return {
    info: (line) => log.info(`${tag} ${line}`),
    warn: (line) => log.warn(`${tag} ${line}`),
    error: (line) => log.error(`${tag} ${line}`),
  }
}

export function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/** Collapses whitespace to single spaces and trims to `max` characters, for one-line logs. */
export function oneLine(s: string, max = 300): string {
  const t = s.replace(/\s+/g, " ").trim()
  return t.length <= max ? t : `${t.slice(0, max)}…`
}

/** Renders tool arguments compactly: long strings show only their start and length. */
export function short(value: unknown, maxStr = 200): string {
  const seen = new WeakSet<object>()
  const text = JSON.stringify(value, (_k, v: unknown) => {
    if (typeof v === "string" && v.length > maxStr) {
      return `${v.slice(0, maxStr)}… (${v.length} chars)`
    }
    if (typeof v === "object" && v !== null) {
      if (seen.has(v)) return "[circular]"
      seen.add(v)
    }
    return v
  })
  return oneLine(text ?? String(value), 600)
}

const MAX_LOG_ENTRIES = 300

/** 内存环形日志缓冲：同时支持在服务端终端输出与管理页实时查看。 */
export class BridgeLogBuffer implements Logger {
  private entries: McpBridgeLogEntry[] = []
  private nextId = 1
  private readonly echoToConsole: boolean

  constructor(echoToConsole = true) {
    this.echoToConsole = echoToConsole
  }

  private push(level: McpBridgeLogLevel, line: string): void {
    const match = /^(#\d+)\s+([\s\S]*)$/.exec(line)
    const tag = match ? match[1] : null
    const msg = match ? match[2] : line
    const entry: McpBridgeLogEntry = {
      id: this.nextId++,
      timestamp: Date.now(),
      level,
      tag,
      message: msg,
    }
    this.entries.push(entry)
    if (this.entries.length > MAX_LOG_ENTRIES) {
      this.entries.splice(0, this.entries.length - MAX_LOG_ENTRIES)
    }
    if (this.echoToConsole) {
      const prefix = `[mcp-bridge] ${level.toUpperCase().padEnd(5)}`
      if (level === "error") console.error(`${prefix} ${line}`)
      else if (level === "warn") console.warn(`${prefix} ${line}`)
      else console.log(`${prefix} ${line}`)
    }
  }

  info(line: string): void {
    this.push("info", line)
  }

  warn(line: string): void {
    this.push("warn", line)
  }

  error(line: string): void {
    this.push("error", line)
  }

  list(): McpBridgeLogEntry[] {
    return [...this.entries]
  }

  clear(): void {
    this.entries = []
  }
}
