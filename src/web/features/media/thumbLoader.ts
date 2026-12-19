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
  preempted: boolean
  controller: AbortController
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
  private readonly maxCacheSize: number
  private readonly fetcher: ThumbFetcher
  private runningCount = 0
  private suspendCount = 0
  private readonly runningItems = new Set<QueueItem>()
  private readonly pending: QueueItem[] = []
  private readonly itemsByUrl = new Map<string, QueueItem>()
  private readonly cache = new Map<string, string>()
  private readonly listeners = new Map<string, Set<() => void>>()

  constructor(options?: {
    concurrency?: number
    maxCacheSize?: number
    priority?: ThumbFetchPriority
    fetcher?: ThumbFetcher
  }) {
    this.concurrency = Math.max(1, options?.concurrency ?? 4)
    this.maxCacheSize = Math.max(10, options?.maxCacheSize ?? 1500)
    this.fetcher =
      options?.fetcher ?? createDefaultThumbFetcher(options?.priority)
  }

  /**
   * 暂停缩略图加载并立即中止在飞请求（放回队列等待 resume 后重拉），
   * 例如点开原图时瞬间释放 HTTP/1.1 连接池并通知后端取消当前缩略图计算。
   */
  suspend(): void {
    this.suspendCount += 1
    if (this.suspendCount === 1) {
      for (const item of this.runningItems) {
        item.preempted = true
        item.controller.abort()
      }
    }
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

  isLoading(url: string): boolean {
    return this.itemsByUrl.has(url)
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
        preempted: false,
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
        if (this.itemsByUrl.get(targetItem.url) === targetItem) {
          this.itemsByUrl.delete(targetItem.url)
        }
        this.notify(targetItem.url)
        return
      }

      // 立刻从 itemsByUrl 摘掉：避免紧随其后的 load(url)（如 StrictMode 双挂载或快速切回同图）
      // 复用到这个已经被 abort 的旧请求而永久卡在加载态。
      if (this.itemsByUrl.get(targetItem.url) === targetItem) {
        this.itemsByUrl.delete(targetItem.url)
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
      item.preempted = false
      this.runningCount += 1
      this.runningItems.add(item)
      void this.runItem(item)
    }
  }

  private async runItem(item: QueueItem): Promise<void> {
    let result: string | null = null
    try {
      result = await this.fetcher(item.url, item.controller.signal)
    } catch {
      result = null
    } finally {
      this.runningItems.delete(item)
      this.runningCount -= 1

      if (
        item.preempted &&
        item.subscribers.size > 0 &&
        this.itemsByUrl.get(item.url) === item &&
        (!result || item.controller.signal.aborted)
      ) {
        if (
          result &&
          typeof URL !== "undefined" &&
          typeof URL.revokeObjectURL === "function"
        ) {
          URL.revokeObjectURL(result)
          result = null
        }
        item.running = false
        item.preempted = false
        item.controller = new AbortController()
        this.pending.push(item)
        this.drain()
      } else {
        if (this.itemsByUrl.get(item.url) === item) {
          this.itemsByUrl.delete(item.url)
        }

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
