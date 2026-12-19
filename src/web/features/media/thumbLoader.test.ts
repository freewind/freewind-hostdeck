import { describe, expect, it } from "vitest"
import { MediaThumbLoader } from "./thumbLoader"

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
  })

  it("取消进行中的请求后立刻重拉同 URL 时，不复用已 abort 的旧任务", async () => {
    let attempts = 0
    const loader = new MediaThumbLoader({
      concurrency: 2,
      maxCacheSize: 10,
      fetcher: async (url, signal) => {
        attempts += 1
        const current = attempts
        if (current === 1) {
          return await new Promise<string | null>((resolve) => {
            signal.addEventListener("abort", () => {
              resolve(null)
            })
          })
        }
        return `blob:${url}#${current}`
      },
    })

    const first = loader.load("/t/same-url")
    first.cancel()
    // 紧接着同步重新 load（模拟 React StrictMode 双挂载或快速切回同图）
    const second = loader.load("/t/same-url")

    expect(await first.promise).toBeNull()
    expect(await second.promise).toBe("blob:/t/same-url#2")
    expect(attempts).toBe(2)
  })
})
