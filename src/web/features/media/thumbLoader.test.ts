import { describe, expect, it } from "vitest"
import {
  buildBidirectionalPrefetchUrls,
  DEFAULT_THUMB_PREFETCH_RADIUS,
  MediaThumbLoader,
} from "./thumbLoader"

describe("MediaThumbLoader", () => {
  it("支持 LIFO 优先调度、取消排队任务与中止进行中请求", async () => {
    const started: string[] = []
    let releaseFirst!: () => void
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })
    let abortedUrl: string | null = null

    const loader = new MediaThumbLoader({
      concurrency: 1,
      maxCacheSize: 10,
      fetcher: async (url, signal) => {
        started.push(url)
        if (url === "/t/1") {
          await firstGate
          return "blob:1"
        }
        if (url === "/t/abort-running") {
          return await new Promise<string | null>((resolve) => {
            signal.addEventListener("abort", () => {
              abortedUrl = url
              resolve(null)
            })
          })
        }
        return `blob:${url}`
      },
    })

    const t1 = loader.load("/t/1")
    const t2 = loader.load("/t/2")
    const tSkip = loader.load("/t/skip")
    const t3 = loader.load("/t/3")

    // 排队中的任务取消后绝不触发 fetcher
    tSkip.cancel()
    expect(await tSkip.promise).toBeNull()

    releaseFirst()
    expect(await t1.promise).toBe("blob:1")
    expect(await t3.promise).toBe("blob:/t/3")
    expect(await t2.promise).toBe("blob:/t/2")
    // /t/3 后进先出，早于 /t/2 执行；/t/skip 从未执行
    expect(started).toEqual(["/t/1", "/t/3", "/t/2"])
    // 命中 LRU 缓存时直接返回，且二次加载后 cancel 不会破坏缓存
    expect(loader.getCached("/t/3")).toBe("blob:/t/3")
    const t3Again = loader.load("/t/3")
    expect(await t3Again.promise).toBe("blob:/t/3")
    t3Again.cancel()
    expect(loader.getCached("/t/3")).toBe("blob:/t/3")

    // 取消进行中的请求会触发 AbortSignal
    const tAbort = loader.load("/t/abort-running")
    tAbort.cancel()
    expect(await tAbort.promise).toBeNull()
    expect(abortedUrl).toBe("/t/abort-running")

    // suspend 期间暂停发起新请求，resume 后立刻恢复执行
    loader.suspend()
    const tSuspended = loader.load("/t/after-resume")
    expect(started).not.toContain("/t/after-resume")
    loader.resume()
    expect(await tSuspended.promise).toBe("blob:/t/after-resume")
    expect(started).toContain("/t/after-resume")
  })

  it("buildBidirectionalPrefetchUrls 按向下/向上交替向外扩散并跳过无缩略图条目", () => {
    const items = [
      { id: "0", thumb: true },
      { id: "1", thumb: false },
      { id: "2", thumb: true },
      { id: "3", thumb: true },
      { id: "4", thumb: true },
      { id: "5", thumb: true },
      { id: "6", thumb: false },
      { id: "7", thumb: true },
    ]
    const urls = buildBidirectionalPrefetchUrls(items, 3, 4, (item) =>
      item.thumb ? `/thumb/${item.id}` : null
    )
    expect(urls).toEqual(["/thumb/5", "/thumb/2", "/thumb/7", "/thumb/0"])
  })

  it("buildBidirectionalPrefetchUrls 达到上下各 maxEachSide 项后即停，不扫全量列表", () => {
    const items = Array.from({ length: 500 }, (_, index) => ({
      id: String(index),
      thumb: index !== 100, // 103 附近插入一个无缩略图条目，验证按有效条目计数
    }))
    const urls = buildBidirectionalPrefetchUrls(
      items,
      100,
      109,
      (item) => (item.thumb ? `/thumb/${item.id}` : null),
      DEFAULT_THUMB_PREFETCH_RADIUS
    )
    expect(urls).toHaveLength(DEFAULT_THUMB_PREFETCH_RADIUS * 2)
    // 向下取 110..157，向上取 99..52；跳过的 100 号条目不影响计数
    expect(urls.slice(0, 2)).toEqual(["/thumb/110", "/thumb/99"])
    expect(urls).not.toContain("/thumb/500")
    expect(new Set(urls).size).toBe(urls.length)

    const upSide = urls.filter((url) => {
      const index = Number(url.replace("/thumb/", ""))
      return index < 100
    })
    const downSide = urls.filter((url) => {
      const index = Number(url.replace("/thumb/", ""))
      return index > 109
    })
    expect(upSide).toHaveLength(DEFAULT_THUMB_PREFETCH_RADIUS)
    expect(downSide).toHaveLength(DEFAULT_THUMB_PREFETCH_RADIUS)

    // 列表边界处同样遵守半径限制
    const tiny = Array.from({ length: 10 }, (_, index) => ({
      id: String(index),
      thumb: true,
    }))
    expect(
      buildBidirectionalPrefetchUrls(tiny, 0, 1, (i) => `/thumb/${i.id}`)
    ).toEqual([
      "/thumb/2",
      "/thumb/3",
      "/thumb/4",
      "/thumb/5",
      "/thumb/6",
      "/thumb/7",
      "/thumb/8",
      "/thumb/9",
    ])
  })

  it("仅在前景视口空闲时启动预加载，有前景请求或停止时立即中止并让路", async () => {
    const started: string[] = []
    const aborted: string[] = []
    const pendingResolvers = new Map<string, (value: string | null) => void>()

    const loader = new MediaThumbLoader({
      concurrency: 2,
      prefetchConcurrency: 2,
      maxCacheSize: 10,
      fetcher: (url, signal) => {
        started.push(url)
        return new Promise<string | null>((resolve) => {
          pendingResolvers.set(url, resolve)
          signal.addEventListener("abort", () => {
            aborted.push(url)
            pendingResolvers.delete(url)
            resolve(null)
          })
        })
      },
    })

    // 前景正在加载 /fg/1 时，启动预加载不会抢占
    const fg1 = loader.load("/fg/1")
    const stopPrefetch = loader.startPrefetch([
      "/pf/down-1",
      "/pf/up-1",
      "/pf/down-2",
    ])
    expect(started).toEqual(["/fg/1"])
    expect(loader.prefetchActiveCount).toBe(0)

    // 前景完成后，自动并发向下和向上启动 2 个预加载任务
    pendingResolvers.get("/fg/1")?.("blob:fg-1")
    expect(await fg1.promise).toBe("blob:fg-1")
    await Promise.resolve()
    expect(started).toEqual(["/fg/1", "/pf/down-1", "/pf/up-1"])
    expect(loader.prefetchActiveCount).toBe(2)

    // 中途有新前景请求进来，立即中止进行中的预加载并让路
    const fg2 = loader.load("/fg/2")
    expect(aborted).toEqual(["/pf/down-1", "/pf/up-1"])
    expect(loader.prefetchActiveCount).toBe(0)
    expect(started).toContain("/fg/2")

    // 新前景完成后，之前被中止的预加载自动恢复
    pendingResolvers.get("/fg/2")?.("blob:fg-2")
    expect(await fg2.promise).toBe("blob:fg-2")
    await Promise.resolve()
    expect(loader.prefetchActiveCount).toBe(2)

    // 调用 stop（例如滚动开始或视口变化）后，立即中止并停止后续预加载
    stopPrefetch()
    expect(loader.prefetchActiveCount).toBe(0)
    await Promise.resolve()
    expect(started).not.toContain("/pf/down-2")
  })
})
