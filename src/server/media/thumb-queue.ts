export class ThumbTaskAbortError extends Error {
  constructor() {
    super("缩略图生成已取消")
    this.name = "AbortError"
  }
}

export const isAbortError = (error: unknown): boolean =>
  error instanceof Error && error.name === "AbortError"

type Waiter<T> = {
  resolve: (value: T) => void
  reject: (reason: unknown) => void
  signal?: AbortSignal
  onAbort?: () => void
}

type QueueEntry<T> = {
  key: string
  runner: (signal: AbortSignal) => Promise<T>
  waiters: Set<Waiter<T>>
  running: boolean
  controller: AbortController
}

/**
 * 缩略图生成的有界 LIFO 并发队列：
 * - 严格限制同时运行数，防止大量图片/视频并发生成把 CPU 打爆；
 * - 栈式后进先出（LIFO），最新停靠视口的请求优先插队计算；
 * - 同 key 自动去重并按等待者引用计数：所有等待者都取消时，排队中的直接丢弃，执行中的触发 AbortSignal。
 */
export class LifoAbortableQueue<T> {
  private readonly concurrency: number
  private runningCount = 0
  private suspendCount = 0
  private readonly pending: QueueEntry<T>[] = []
  private readonly entriesByKey = new Map<string, QueueEntry<T>>()
  private readonly idleWaiters = new Set<() => void>()

  constructor(concurrency = 3) {
    this.concurrency = Math.max(1, Math.floor(concurrency))
  }

  get activeCount(): number {
    return this.runningCount
  }

  get pendingCount(): number {
    return this.pending.length
  }

  get isSuspended(): boolean {
    return this.suspendCount > 0
  }

  get isBusy(): boolean {
    return (
      this.runningCount > 0 || this.pending.length > 0 || this.suspendCount > 0
    )
  }

  /** 暂停派发新的缩略图任务（例如有高优先级原图流正在传输时主动让路）。 */
  suspend(): void {
    this.suspendCount += 1
  }

  resume(): void {
    if (this.suspendCount <= 0) return
    this.suspendCount -= 1
    if (this.suspendCount === 0) {
      this.drain()
      this.notifyIdleIfNeeded()
    }
  }

  waitUntilIdle(signal?: AbortSignal): Promise<void> {
    if (!this.isBusy) return Promise.resolve()
    if (signal?.aborted) return Promise.reject(new ThumbTaskAbortError())
    return new Promise<void>((resolve, reject) => {
      const onIdle = () => {
        if (signal) signal.removeEventListener("abort", onAbort)
        resolve()
      }
      const onAbort = () => {
        this.idleWaiters.delete(onIdle)
        reject(new ThumbTaskAbortError())
      }
      this.idleWaiters.add(onIdle)
      if (signal) {
        signal.addEventListener("abort", onAbort, { once: true })
      }
    })
  }

  enqueue(
    key: string,
    runner: (signal: AbortSignal) => Promise<T>,
    signal?: AbortSignal
  ): Promise<T> {
    if (signal?.aborted) {
      return Promise.reject(new ThumbTaskAbortError())
    }

    let entry = this.entriesByKey.get(key)
    if (!entry) {
      entry = {
        key,
        runner,
        waiters: new Set(),
        running: false,
        controller: new AbortController(),
      }
      this.entriesByKey.set(key, entry)
      this.pending.push(entry)
    } else if (!entry.running) {
      // 同 key 再次被最新视口请求时，提升到 LIFO 栈顶优先执行。
      const idx = this.pending.indexOf(entry)
      if (idx !== -1 && idx !== this.pending.length - 1) {
        this.pending.splice(idx, 1)
        this.pending.push(entry)
      }
    }

    return new Promise<T>((resolve, reject) => {
      const waiter: Waiter<T> = { resolve, reject, signal }
      if (signal) {
        const onAbort = () => {
          this.cancelWaiter(entry, waiter)
        }
        waiter.onAbort = onAbort
        signal.addEventListener("abort", onAbort, { once: true })
      }
      entry.waiters.add(waiter)
      this.drain()
    })
  }

  private cancelWaiter(entry: QueueEntry<T>, waiter: Waiter<T>): void {
    if (!entry.waiters.delete(waiter)) return
    if (waiter.signal && waiter.onAbort) {
      waiter.signal.removeEventListener("abort", waiter.onAbort)
    }
    waiter.reject(new ThumbTaskAbortError())

    if (entry.waiters.size > 0) return

    if (!entry.running) {
      const idx = this.pending.indexOf(entry)
      if (idx !== -1) this.pending.splice(idx, 1)
      this.entriesByKey.delete(entry.key)
      this.notifyIdleIfNeeded()
      return
    }

    entry.controller.abort()
  }

  private notifyIdleIfNeeded(): void {
    if (this.isBusy || this.idleWaiters.size === 0) return
    const waiters = [...this.idleWaiters]
    this.idleWaiters.clear()
    for (const resolve of waiters) {
      resolve()
    }
  }

  private drain(): void {
    if (this.suspendCount > 0) return
    while (this.runningCount < this.concurrency && this.pending.length > 0) {
      const entry = this.pending.pop()
      if (!entry) break
      if (entry.waiters.size === 0) {
        this.entriesByKey.delete(entry.key)
        continue
      }
      entry.running = true
      this.runningCount += 1
      void this.runEntry(entry)
    }
  }

  private async runEntry(entry: QueueEntry<T>): Promise<void> {
    try {
      const result = await entry.runner(entry.controller.signal)
      this.settleEntry(entry, { ok: true, value: result })
    } catch (error) {
      this.settleEntry(entry, { ok: false, error })
    } finally {
      this.entriesByKey.delete(entry.key)
      this.runningCount -= 1
      this.drain()
      this.notifyIdleIfNeeded()
    }
  }

  private settleEntry(
    entry: QueueEntry<T>,
    outcome: { ok: true; value: T } | { ok: false; error: unknown }
  ): void {
    for (const waiter of entry.waiters) {
      if (waiter.signal && waiter.onAbort) {
        waiter.signal.removeEventListener("abort", waiter.onAbort)
      }
      if (outcome.ok) {
        waiter.resolve(outcome.value)
      } else {
        waiter.reject(outcome.error)
      }
    }
    entry.waiters.clear()
  }
}
