// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { logduck } from "./logduck"

/**
 * 模块只加载一次：每次 resetModules 重导入会连带整条 @shared/client-api 依赖图，
 * 在测试环境里只是白白变慢；每个用例自己清 localStorage 并把缓冲发空。
 */
const wait = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(async () => {
  await logduck.flush()
  await wait()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("web logduck", () => {
  it("攒满 20 条立即批量上报，带 app/platform/device_id", async () => {
    const bodies: Array<Array<Record<string, unknown>>> = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        bodies.push(
          JSON.parse(String(init?.body)) as Array<Record<string, unknown>>
        )
        return new Response(null, { status: 204 })
      })
    )
    for (let index = 0; index < 20; index += 1) {
      logduck.info(`m${index}`, { tag: "perf" })
    }
    await wait()
    const sent = bodies.flat()
    expect(sent).toHaveLength(20)
    expect(sent[0]?.app).toBe("freewind-hostdeck")
    expect(sent[0]?.platform).toBe("web")
    expect(String(sent[0]?.device_id)).toMatch(/^web_/)
  })

  it("发送失败写 localStorage，恢复在线后补传并清空", async () => {
    let online = false
    const sent: Array<Array<Record<string, unknown>>> = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (!online) throw new Error("offline")
        sent.push(
          JSON.parse(String(init?.body)) as Array<Record<string, unknown>>
        )
        return new Response(null, { status: 204 })
      })
    )
    logduck.error("离线错误", { tag: "error" })
    await wait()
    const stored = JSON.parse(
      window.localStorage.getItem("logduck_pending") ?? "[]"
    ) as unknown[]
    expect(stored).toHaveLength(1)
    online = true
    await logduck.drainPending()
    expect(window.localStorage.getItem("logduck_pending")).toBeNull()
    expect(sent.flat()).toHaveLength(1)
  })

  it("页面隐藏用 sendBeacon 甩出剩余日志", async () => {
    const beaconCalls: number[] = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 204 }))
    )
    const beacon = vi.fn((_url: string, body: Blob | null) => {
      beaconCalls.push(body ? body.size : 0)
      return true
    })
    Object.defineProperty(navigator, "sendBeacon", {
      value: beacon,
      configurable: true,
    })
    logduck.installGlobalErrorHooks()
    logduck.info("页面隐藏前的一条", { tag: "perf" })
    window.dispatchEvent(new Event("pagehide"))
    expect(beaconCalls).toHaveLength(1)
    expect(window.localStorage.getItem("logduck_pending")).toBeNull()
  })

  it("sendBeacon 被拒时剩余日志落本地兜底", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 204 }))
    )
    Object.defineProperty(navigator, "sendBeacon", {
      value: vi.fn(() => false),
      configurable: true,
    })
    logduck.info("页面隐藏前的一条", { tag: "perf" })
    window.dispatchEvent(new Event("pagehide"))
    const stored = JSON.parse(
      window.localStorage.getItem("logduck_pending") ?? "[]"
    ) as unknown[]
    expect(stored).toHaveLength(1)
  })

  it("断网兜底上限 200 条，超出时仍保留新的 error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline")
      })
    )
    const seeded = Array.from({ length: 200 }, (_, index) => ({
      app: "freewind-hostdeck",
      level: "info",
      message: `old-${index}`,
      timestamp: index,
    }))
    window.localStorage.setItem("logduck_pending", JSON.stringify(seeded))
    logduck.error("新的错误", { tag: "error" })
    await wait()
    const stored = JSON.parse(
      window.localStorage.getItem("logduck_pending") ?? "[]"
    ) as Array<Record<string, unknown>>
    expect(stored).toHaveLength(200)
    expect(stored.some((item) => item.message === "新的错误")).toBe(true)
  })

  it("span 超预算升 warn 并带 trace_id", async () => {
    const bodies: Array<Array<Record<string, unknown>>> = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        bodies.push(
          JSON.parse(String(init?.body)) as Array<Record<string, unknown>>
        )
        return new Response(null, { status: 204 })
      })
    )
    await logduck.span("ui.op", 0, async () => {
      await new Promise((resolve) => setTimeout(resolve, 2))
    })
    logduck.error("强制立即刷新", { tag: "error" })
    await wait()
    const entry = bodies.flat().find((item) => item.message === "ui.op")
    expect(entry?.level).toBe("warn")
    expect(String(entry?.trace_id)).toMatch(/^trace_/)
  })

  it("extra.url 保留查询参数，ErrorBoundary 上报携带 host 与 feature", async () => {
    const bodies: Array<Array<Record<string, unknown>>> = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        bodies.push(
          JSON.parse(String(init?.body)) as Array<Record<string, unknown>>
        )
        return new Response(null, { status: 204 })
      })
    )
    window.history.replaceState({}, "", "/?feature=android&host=mi6")
    logduck.reportErrorBoundary(new Error("boom"), "at AndroidPage", {
      host: "Xiaomi MI 6",
      feature: "Android 设备",
    })
    await wait()
    const entry = bodies
      .flat()
      .find((item) => item.message === "渲染异常：boom")
    const extra = entry?.extra as Record<string, unknown> | undefined
    expect(extra?.url).toBe("/?feature=android&host=mi6")
    expect(extra?.host).toBe("Xiaomi MI 6")
    expect(extra?.feature).toBe("Android 设备")
    expect(extra?.component_stack).toBe("at AndroidPage")
  })
})
