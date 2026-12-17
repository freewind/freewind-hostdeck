import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useSyncExternalStore,
} from "react"

/**
 * 虚拟列表正在快速滚动时为 true：未命中内存缓存的缩略图暂缓发请求，
 * 滚动停稳后再统一拉取当前视口，避免路过几千张图时白白发起大量请求。
 */
export const MediaThumbPausedContext = createContext(false)

export const useMediaThumbPaused = (): boolean =>
  useContext(MediaThumbPausedContext)

type Subscriber = {
  resolve: (objectUrl: string | null) => void
  canceled: boolean
}

type QueueItem = {
  url: string
  subscribers: Set<Subscriber>
  running: boolean
  controller: AbortController
}

type PrefetchTask = {
  url: string
  controller: AbortController
}

type PrefetchSession = {
  /** 待预加载队列：数组尾部为最高优先级（支持被中断任务重新放回尾部）。 */
  stack: string[]
  active: Set<PrefetchTask>
  canceled: boolean
}

/**
 * 视口空闲时向上下两侧预取的默认半径（按有效缩略图条目计数）：
 * 上下各最多 48 项（约 2~3 屏），既保证正常翻页零白屏，又绝不把几万张图全扫一遍打爆弱机。
 */
export const DEFAULT_THUMB_PREFETCH_RADIUS = 48

/**
 * 从当前可见区间 `[startIndex, endIndex]` 出发，向下、向上交替向外扩散生成预加载 URL 列表，
 * 以便视口空闲时同时向两个方向预取缩略图；上下各最多取 `maxEachSide` 个有效条目即停。
 */
export const buildBidirectionalPrefetchUrls = <T>(
  items: readonly T[],
  startIndex: number,
  endIndex: number,
  getThumbUrl: (item: T) => string | null,
  maxEachSide = DEFAULT_THUMB_PREFETCH_RADIUS
): string[] => {
  if (items.length === 0) return []
  const clampedStart = Math.max(0, Math.min(items.length - 1, startIndex))
  const clampedEnd = Math.max(
    clampedStart,
    Math.min(items.length - 1, endIndex)
  )
  let up = clampedStart - 1
  let down = clampedEnd + 1
  let upCount = 0
  let downCount = 0
  const urls: string[] = []
  while (
    (up >= 0 && upCount < maxEachSide) ||
    (down < items.length && downCount < maxEachSide)
  ) {
    if (down < items.length && downCount < maxEachSide) {
      const item = items[down]
      if (item !== undefined) {
        const url = getThumbUrl(item)
        if (url) {
          urls.push(url)
          downCount += 1
        }
      }
      down += 1
    }
    if (up >= 0 && upCount < maxEachSide) {
      const item = items[up]
      if (item !== undefined) {
        const url = getThumbUrl(item)
        if (url) {
          urls.push(url)
          upCount += 1
        }
      }
      up -= 1
    }
  }
  return urls
}

type ThumbFetchPriority = "high" | "low" | "auto"

type ThumbFetcher = (url: string, signal: AbortSignal) => Promise<string | null>

const createDefaultThumbFetcher =
  (priority?: ThumbFetchPriority): ThumbFetcher =>
  async (url, signal) => {
    const init: RequestInit & { priority?: ThumbFetchPriority } = {
      signal,
      credentials: "same-origin",
    }
    if (priority) {
      init.priority = priority
    }
    const response = await fetch(url, init)
    if (!response.ok) return null
    const blob = await response.blob()
    if (signal.aborted) return null
    return URL.createObjectURL(blob)
  }

/**
 * 前端缩略图 LIFO 并发队列 + ObjectURL LRU 缓存：
 * - 最大并发受控（默认 4），既充分利用连接又不阻塞其它接口；
 * - 后进先出（LIFO），最新停靠视口的卡片优先加载；
 * - 卡片滚出视口立即取消：未发出的直接丢弃，已发出的 abort 掐断连接并通知后端取消生成；
 * - 已加载的 100px 缩略图缓存在内存 LRU 中，回滚与点开大图垫底时瞬时显示。
 */
export class MediaThumbLoader {
  private readonly concurrency: number
  private readonly prefetchConcurrency: number
  private readonly maxCacheSize: number
  private readonly fetcher: ThumbFetcher
  private runningCount = 0
  private suspendCount = 0
  private readonly pending: QueueItem[] = []
  private readonly itemsByUrl = new Map<string, QueueItem>()
  private readonly cache = new Map<string, string>()
  private readonly listeners = new Map<string, Set<() => void>>()
  private prefetchSession: PrefetchSession | null = null

  constructor(options?: {
    concurrency?: number
    prefetchConcurrency?: number
    maxCacheSize?: number
    priority?: ThumbFetchPriority
    fetcher?: ThumbFetcher
  }) {
    this.concurrency = Math.max(1, options?.concurrency ?? 4)
    this.prefetchConcurrency = Math.max(1, options?.prefetchConcurrency ?? 2)
    this.maxCacheSize = Math.max(10, options?.maxCacheSize ?? 1500)
    this.fetcher =
      options?.fetcher ?? createDefaultThumbFetcher(options?.priority)
  }

  /** 暂停启动新请求（例如正在查看/下载大图原图时，把浏览器并发连接让给原图）。 */
  suspend(): void {
    this.suspendCount += 1
    this.abortActivePrefetch(true)
  }

  resume(): void {
    if (this.suspendCount <= 0) return
    this.suspendCount -= 1
    if (this.suspendCount === 0) {
      this.drain()
    }
  }

  getCached(url: string): string | null {
    const existing = this.cache.get(url)
    if (!existing) return null
    // LRU 刷新：移到 Map 尾部表示最近使用。
    this.cache.delete(url)
    this.cache.set(url, existing)
    return existing
  }

  get activeCount(): number {
    return this.runningCount
  }

  get pendingCount(): number {
    return this.pending.length
  }

  get prefetchActiveCount(): number {
    return this.prefetchSession?.active.size ?? 0
  }

  isLoading(url: string): boolean {
    return this.itemsByUrl.has(url)
  }

  /**
   * 启动空闲预加载：仅在前景视口队列完全空闲且未暂停时按 `urls` 顺序逐批拉取。
   * 一旦有前景请求进入、被 suspend 或调用返回的 stop 函数，会立即中止正在进行的预加载请求。
   */
  startPrefetch(urls: readonly string[]): () => void {
    this.stopPrefetchSession(this.prefetchSession)
    if (urls.length === 0) {
      this.prefetchSession = null
      return () => {}
    }

    const session: PrefetchSession = {
      // 反转入栈，pop() 即可按原顺序 O(1) 取出，被中断的任务也可直接 push 回栈顶优先重试。
      stack: [...urls].reverse(),
      active: new Set(),
      canceled: false,
    }
    this.prefetchSession = session
    this.drainPrefetch()

    return () => {
      if (this.prefetchSession === session) {
        this.stopPrefetchSession(session)
        this.prefetchSession = null
      } else {
        this.stopPrefetchSession(session)
      }
    }
  }

  private stopPrefetchSession(session: PrefetchSession | null): void {
    if (!session || session.canceled) return
    session.canceled = true
    session.stack.length = 0
    for (const task of session.active) {
      task.controller.abort()
    }
    session.active.clear()
  }

  private abortActivePrefetch(requeue: boolean): void {
    const session = this.prefetchSession
    if (!session || session.canceled || session.active.size === 0) return
    const tasks = [...session.active]
    session.active.clear()
    for (const task of tasks) {
      task.controller.abort()
      if (requeue) {
        session.stack.push(task.url)
      }
    }
  }

  load(url: string): {
    promise: Promise<string | null>
    cancel: () => void
  } {
    const cached = this.getCached(url)
    if (cached) {
      return {
        promise: Promise.resolve(cached),
        cancel: () => {},
      }
    }

    let item = this.itemsByUrl.get(url)
    if (!item) {
      item = {
        url,
        subscribers: new Set(),
        running: false,
        controller: new AbortController(),
      }
      this.itemsByUrl.set(url, item)
      this.pending.push(item)
      this.notify(url)
    } else if (!item.running) {
      const idx = this.pending.indexOf(item)
      if (idx !== -1 && idx !== this.pending.length - 1) {
        this.pending.splice(idx, 1)
        this.pending.push(item)
      }
    }

    let subscriberRef: Subscriber | null = null
    const targetItem = item
    const promise = new Promise<string | null>((resolve) => {
      const subscriber: Subscriber = { resolve, canceled: false }
      subscriberRef = subscriber
      targetItem.subscribers.add(subscriber)
      this.abortActivePrefetch(true)
      this.drain()
    })

    const cancel = () => {
      if (!subscriberRef || subscriberRef.canceled) return
      subscriberRef.canceled = true
      targetItem.subscribers.delete(subscriberRef)
      subscriberRef.resolve(null)

      if (targetItem.subscribers.size > 0) return

      if (!targetItem.running) {
        const idx = this.pending.indexOf(targetItem)
        if (idx !== -1) this.pending.splice(idx, 1)
        this.itemsByUrl.delete(targetItem.url)
        this.notify(targetItem.url)
        this.drainPrefetch()
        return
      }

      targetItem.controller.abort()
    }

    return { promise, cancel }
  }

  subscribe(url: string, listener: () => void): () => void {
    let set = this.listeners.get(url)
    if (!set) {
      set = new Set()
      this.listeners.set(url, set)
    }
    set.add(listener)
    return () => {
      set.delete(listener)
      if (set.size === 0) {
        this.listeners.delete(url)
      }
    }
  }

  private notify(url: string): void {
    const set = this.listeners.get(url)
    if (!set) return
    for (const listener of set) {
      listener()
    }
  }

  clearCache(): void {
    const keys = [...this.cache.keys()]
    for (const objectUrl of this.cache.values()) {
      if (
        typeof URL !== "undefined" &&
        typeof URL.revokeObjectURL === "function"
      ) {
        URL.revokeObjectURL(objectUrl)
      }
    }
    this.cache.clear()
    for (const key of keys) {
      this.notify(key)
    }
  }

  private putCache(url: string, objectUrl: string): void {
    const existing = this.cache.get(url)
    if (existing && existing !== objectUrl) {
      if (
        typeof URL !== "undefined" &&
        typeof URL.revokeObjectURL === "function"
      ) {
        URL.revokeObjectURL(existing)
      }
    }
    this.cache.delete(url)
    this.cache.set(url, objectUrl)
    this.notify(url)
    while (this.cache.size > this.maxCacheSize) {
      const oldestKey = this.cache.keys().next().value
      if (!oldestKey) break
      const oldestUrl = this.cache.get(oldestKey)
      this.cache.delete(oldestKey)
      if (
        oldestUrl &&
        typeof URL !== "undefined" &&
        typeof URL.revokeObjectURL === "function"
      ) {
        URL.revokeObjectURL(oldestUrl)
      }
      this.notify(oldestKey)
    }
  }

  private drain(): void {
    if (this.suspendCount > 0) return
    while (this.runningCount < this.concurrency && this.pending.length > 0) {
      const item = this.pending.pop()
      if (!item) break
      if (item.subscribers.size === 0) {
        this.itemsByUrl.delete(item.url)
        continue
      }
      item.running = true
      this.runningCount += 1
      void this.runItem(item)
    }
    if (this.runningCount === 0 && this.pending.length === 0) {
      this.drainPrefetch()
    }
  }

  private drainPrefetch(): void {
    const session = this.prefetchSession
    if (
      !session ||
      session.canceled ||
      this.suspendCount > 0 ||
      this.runningCount > 0 ||
      this.pending.length > 0
    ) {
      return
    }

    while (
      !session.canceled &&
      session.active.size < this.prefetchConcurrency &&
      session.stack.length > 0
    ) {
      const url = session.stack.pop()
      if (!url) break
      if (this.cache.has(url) || this.itemsByUrl.has(url)) continue
      const task: PrefetchTask = {
        url,
        controller: new AbortController(),
      }
      session.active.add(task)
      void this.runPrefetchTask(session, task)
    }

    if (
      !session.canceled &&
      session.stack.length === 0 &&
      session.active.size === 0 &&
      this.prefetchSession === session
    ) {
      this.prefetchSession = null
    }
  }

  private async runPrefetchTask(
    session: PrefetchSession,
    task: PrefetchTask
  ): Promise<void> {
    let result: string | null = null
    try {
      result = await this.fetcher(task.url, task.controller.signal)
    } catch {
      result = null
    } finally {
      session.active.delete(task)
      if (result) {
        if (
          !task.controller.signal.aborted &&
          this.cache.size < this.maxCacheSize
        ) {
          this.putCache(task.url, result)
        } else if (
          typeof URL !== "undefined" &&
          typeof URL.revokeObjectURL === "function"
        ) {
          // 缓存已达上限或已中止：释放 ObjectURL，避免驱逐当前视口热缓存。
          URL.revokeObjectURL(result)
        }
      }
      this.drainPrefetch()
    }
  }

  private async runItem(item: QueueItem): Promise<void> {
    let result: string | null = null
    try {
      result = await this.fetcher(item.url, item.controller.signal)
    } catch {
      result = null
    } finally {
      this.itemsByUrl.delete(item.url)
      this.runningCount -= 1

      if (result && !item.controller.signal.aborted) {
        this.putCache(item.url, result)
      } else {
        if (
          result &&
          typeof URL !== "undefined" &&
          typeof URL.revokeObjectURL === "function"
        ) {
          URL.revokeObjectURL(result)
          result = null
        }
        this.notify(item.url)
      }

      for (const subscriber of item.subscribers) {
        if (!subscriber.canceled) {
          subscriber.resolve(result)
        }
      }
      item.subscribers.clear()
      this.drain()
    }
  }
}

export const mediaThumbLoader = new MediaThumbLoader()

export const useMediaThumbState = (
  url: string | null,
  options?: { paused?: boolean }
): { src: string | null; loading: boolean } => {
  const paused = options?.paused ?? false

  const subscribe = useCallback(
    (onStoreChange: () => void) =>
      url ? mediaThumbLoader.subscribe(url, onStoreChange) : () => {},
    [url]
  )

  const getSrcSnapshot = useCallback(
    () => (url ? mediaThumbLoader.getCached(url) : null),
    [url]
  )

  const getLoadingSnapshot = useCallback(
    () => (url ? mediaThumbLoader.isLoading(url) : false),
    [url]
  )

  const src = useSyncExternalStore(subscribe, getSrcSnapshot, () => null)
  const loading = useSyncExternalStore(
    subscribe,
    getLoadingSnapshot,
    () => false
  )

  useEffect(() => {
    if (!url || paused || src) return
    const task = mediaThumbLoader.load(url)
    return () => {
      task.cancel()
    }
  }, [paused, src, url])

  return {
    src,
    loading: !src && loading,
  }
}

export const useMediaThumbSrc = (
  url: string | null,
  options?: { paused?: boolean }
): string | null => useMediaThumbState(url, options).src
