import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
} from "node:fs"
import path from "node:path"
import type { LogDuckLogEntry } from "./types"

/** 单片最多 100 条，正好一次批量 POST。 */
export const SHARD_MAX_ENTRIES = 100
/** 失败退避：10s → 30s → 60s → 5min。 */
export const SHARD_RETRY_BACKOFF_MS = [10_000, 30_000, 60_000, 300_000] as const

const SHARD_MAX_FILES = 50
const SHARD_MAX_BYTES = 5 * 1024 * 1024
const CURRENT_FILE = "current.jsonl"
const PENDING_PREFIX = "pending-"

export type ShardSendResult = "sent" | "retry" | "drop"

export type ShardQueueOptions = {
  dir: string
  send: (entries: LogDuckLogEntry[]) => Promise<ShardSendResult>
  onWarn?: (message: string) => void
  /** 测试注入时间与周期，生产走默认值。 */
  now?: () => number
  rotateIntervalMs?: number
  sendGapMs?: number
  maxFiles?: number
  maxBytes?: number
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    timer.unref()
  })

const describe = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/**
 * 服务端主进程的 JSONL 分片队列。
 *
 * 每条日志先 append 到 `current.jsonl`；满 100 条 / 定时 / 出现 error / 退出时
 * 原子 rename 成 `pending-*.jsonl`，上传器按文件名升序整片发送、成功即删。
 * 绝不清空正在写的文件，崩溃时靠 rename 保留已落盘内容。
 */
export class ShardQueue {
  private readonly dir: string
  private readonly send: (
    entries: LogDuckLogEntry[]
  ) => Promise<ShardSendResult>
  private readonly onWarn: (message: string) => void
  private readonly now: () => number
  private readonly rotateIntervalMs: number
  private readonly sendGapMs: number
  private readonly maxFiles: number
  private readonly maxBytes: number
  private lines = 0
  private seq = 0
  private rotateTimer: NodeJS.Timeout | null = null
  private retryTimer: NodeJS.Timeout | null = null
  private uploading = false
  private draining: Promise<void> | null = null
  private retryStep = 0
  private nextAttemptAt = 0

  constructor(options: ShardQueueOptions) {
    this.dir = options.dir
    this.send = options.send
    this.onWarn = options.onWarn ?? (() => {})
    this.now = options.now ?? Date.now
    this.rotateIntervalMs = options.rotateIntervalMs ?? 5_000
    this.sendGapMs = options.sendGapMs ?? 200
    this.maxFiles = options.maxFiles ?? SHARD_MAX_FILES
    this.maxBytes = options.maxBytes ?? SHARD_MAX_BYTES
    mkdirSync(this.dir, { recursive: true })
  }

  /** 启动上传器：先把上次残留的 current.jsonl 归档为待传分片，避免崩溃丢日志。 */
  start(): void {
    try {
      this.rotateIfNeeded()
    } catch (error) {
      this.warn(`归档上次残留日志失败：${describe(error)}`)
    }
    this.rotateTimer = setInterval(() => {
      if (this.lines > 0) this.rotate()
    }, this.rotateIntervalMs)
    this.rotateTimer.unref()
    this.triggerDrain()
  }

  enqueue(entry: LogDuckLogEntry): void {
    try {
      appendFileSync(this.currentPath(), `${JSON.stringify(entry)}\n`, "utf8")
      this.lines += 1
    } catch (error) {
      this.warn(`写入日志队列失败：${describe(error)}`)
      return
    }
    if (entry.level === "error" || this.lines >= SHARD_MAX_ENTRIES)
      this.rotate()
  }

  pendingCount(): number {
    try {
      return this.listPending().length
    } catch {
      return 0
    }
  }

  /** 切分当前片并尽力上传；退出前调用，超时不无限等。 */
  async flush(timeoutMs: number): Promise<void> {
    try {
      this.rotateIfNeeded()
    } catch (error) {
      this.warn(`切分日志队列失败：${describe(error)}`)
    }
    this.nextAttemptAt = 0
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.retryTimer = null
    await Promise.race([this.drain(), sleep(timeoutMs)])
  }

  stop(): void {
    if (this.rotateTimer) clearInterval(this.rotateTimer)
    this.rotateTimer = null
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.retryTimer = null
    try {
      this.rotateIfNeeded()
    } catch (error) {
      this.warn(`退出切分日志队列失败：${describe(error)}`)
    }
  }

  private currentPath(): string {
    return path.join(this.dir, CURRENT_FILE)
  }

  private listPending(): string[] {
    return readdirSync(this.dir)
      .filter(
        (name) => name.startsWith(PENDING_PREFIX) && name.endsWith(".jsonl")
      )
      .sort()
  }

  private warn(message: string): void {
    this.onWarn(message)
  }

  private rotate(): void {
    try {
      this.rotateIfNeeded()
    } catch (error) {
      this.warn(`切分日志队列失败：${describe(error)}`)
    }
    this.triggerDrain()
  }

  private rotateIfNeeded(): void {
    const current = this.currentPath()
    if (!existsSync(current)) {
      this.lines = 0
      return
    }
    if (statSync(current).size === 0) {
      this.lines = 0
      return
    }
    this.seq = (this.seq + 1) % 10_000
    const stamp = String(this.now()).padStart(13, "0")
    const target = path.join(
      this.dir,
      `${PENDING_PREFIX}${stamp}-${String(this.seq).padStart(4, "0")}.jsonl`
    )
    renameSync(current, target)
    this.lines = 0
    this.enforceCap()
  }

  /** 目录超过 50 片或 5MB 时丢最老的分片，防止无限堆积。 */
  private enforceCap(): void {
    const pending = this.listPending().map((name) => {
      const size = statSync(path.join(this.dir, name)).size
      return { name, size }
    })
    let total = pending.reduce((sum, item) => sum + item.size, 0)
    while (pending.length > this.maxFiles || total > this.maxBytes) {
      const oldest = pending.shift()
      if (!oldest) break
      total -= oldest.size
      this.remove(path.join(this.dir, oldest.name))
      this.warn(`日志队列超出容量上限，丢弃最老分片 ${oldest.name}`)
    }
  }

  private remove(filePath: string): void {
    try {
      unlinkSync(filePath)
    } catch (error) {
      this.warn(`删除日志分片失败：${describe(error)}`)
    }
  }

  private triggerDrain(): void {
    void this.drain()
  }

  private drain(): Promise<void> {
    // 已有上传在跑时链上一个新检查：否则本次新切出的分片会漏传给上一轮的 in-flight drain。
    if (this.draining) return this.draining.then(() => this.drain())
    this.uploading = true
    this.draining = this.runDrain().finally(() => {
      this.uploading = false
      this.draining = null
    })
    return this.draining
  }

  private async runDrain(): Promise<void> {
    if (this.now() < this.nextAttemptAt) {
      this.scheduleRetry()
      return
    }
    const files = this.listPending()
    for (const name of files) {
      if (this.now() < this.nextAttemptAt) {
        this.scheduleRetry()
        return
      }
      const filePath = path.join(this.dir, name)
      const entries = this.readEntries(filePath)
      if (entries === null) {
        this.warn(`日志分片无法解析，已丢弃 ${name}`)
        this.remove(filePath)
        continue
      }
      if (entries.length === 0) {
        this.remove(filePath)
        continue
      }
      const result = await this.send(entries)
      if (result === "sent") {
        this.remove(filePath)
        this.retryStep = 0
        this.nextAttemptAt = 0
        if (this.sendGapMs > 0) await sleep(this.sendGapMs)
        continue
      }
      if (result === "drop") {
        this.warn(`LogDuck 拒收整片，已丢弃 ${name}`)
        this.remove(filePath)
        continue
      }
      const delay =
        SHARD_RETRY_BACKOFF_MS[
          Math.min(this.retryStep, SHARD_RETRY_BACKOFF_MS.length - 1)
        ] ?? 300_000
      this.retryStep = Math.min(
        this.retryStep + 1,
        SHARD_RETRY_BACKOFF_MS.length - 1
      )
      this.nextAttemptAt = this.now() + delay
      this.scheduleRetry()
      return
    }
  }

  private scheduleRetry(): void {
    if (this.retryTimer) return
    const delay = Math.max(0, this.nextAttemptAt - this.now())
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      this.triggerDrain()
    }, delay)
    this.retryTimer.unref()
  }

  /** 逐行解析分片，坏行跳过；整片没有一行可用时返回 null。 */
  private readEntries(filePath: string): LogDuckLogEntry[] | null {
    let raw: string
    try {
      raw = readFileSync(filePath, "utf8")
    } catch (error) {
      this.warn(`读取日志分片失败：${describe(error)}`)
      return []
    }
    const entries: LogDuckLogEntry[] = []
    for (const line of raw.split("\n")) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        entries.push(JSON.parse(trimmed) as LogDuckLogEntry)
      } catch {
        // 坏行跳过，不让单行损坏卡死整片。
      }
    }
    return entries.length === 0 ? null : entries
  }
}
