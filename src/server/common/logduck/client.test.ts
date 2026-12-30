import { mkdtempSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"

/**
 * 主进程日志客户端：在导入前把地址指向假服务并把队列落到临时目录，
 * 避免测试写入真实队列或访问真实 LogDuck。
 */
const loadClient = async () => {
  vi.resetModules()
  // 测试环境默认禁用上报；这里临时还原环境，让客户端按真实配置启用。
  const savedVitest = process.env.VITEST
  const savedNodeEnv = process.env.NODE_ENV
  delete process.env.VITEST
  process.env.NODE_ENV = "development"
  process.env.LOGDUCK_URL = "http://logduck.test"
  process.env.HOSTDECK_LOGDUCK_QUEUE_DIR = mkdtempSync(
    path.join(os.tmpdir(), "hostdeck-logduck-client-")
  )
  try {
    const module = await import("./client")
    return module.logduck
  } finally {
    if (savedVitest === undefined) delete process.env.VITEST
    else process.env.VITEST = savedVitest
    if (savedNodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = savedNodeEnv
  }
}

const captureFetch = (): { bodies: Array<Record<string, unknown>> } => {
  const bodies: Array<Record<string, unknown>> = []
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      const parsed: unknown = JSON.parse(String(init?.body ?? "null"))
      if (Array.isArray(parsed)) {
        for (const item of parsed) bodies.push(item as Record<string, unknown>)
      } else if (parsed && typeof parsed === "object") {
        bodies.push(parsed as Record<string, unknown>)
      }
      return new Response(null, { status: 200 })
    })
  )
  return { bodies }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("logduck.span", () => {
  it("预算内打 info，带 duration_ms 与 budget_ms", async () => {
    const { bodies } = captureFetch()
    const logduck = await loadClient()
    const value = await logduck.span("demo.op", 300, async (ctx) => {
      ctx.count("items", 3)
      return "ok"
    })
    expect(value).toBe("ok")
    await logduck.flush(500)
    const entry = bodies.find((item) => item.message === "demo.op")
    expect(entry).toBeDefined()
    if (!entry) return
    expect(entry.level).toBe("info")
    expect(entry.tag).toBe("perf")
    const extra = entry.extra as Record<string, unknown>
    expect(extra.budget_ms).toBe(300)
    expect(extra.items).toBe(3)
    await logduck.shutdown(500)
  })

  it("超出预算升 warn", async () => {
    const { bodies } = captureFetch()
    const logduck = await loadClient()
    await logduck.span("slow.op", 0, async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
    })
    await logduck.flush(500)
    const entry = bodies.find((item) => item.message === "slow.op")
    expect(entry).toBeDefined()
    if (!entry) return
    expect(entry.level).toBe("warn")
    await logduck.shutdown(500)
  })

  it("出错时打 error 并继续抛出", async () => {
    const { bodies } = captureFetch()
    const logduck = await loadClient()
    await expect(
      logduck.span("boom.op", 300, async () => {
        throw new Error("炸了")
      })
    ).rejects.toThrow("炸了")
    await logduck.flush(500)
    const entry = bodies.find((item) => item.message === "boom.op")
    expect(entry).toBeDefined()
    if (!entry) return
    expect(entry.level).toBe("error")
    await logduck.shutdown(500)
  })

  it("extra 里的凭据键被脱敏", async () => {
    const { bodies } = captureFetch()
    const logduck = await loadClient()
    logduck.warn("带凭据", { extra: { password: "p@ss", token: "t" } })
    await logduck.flush(500)
    const entry = bodies.find((item) => item.message === "带凭据")
    expect(entry).toBeDefined()
    if (!entry) return
    const extra = entry.extra as Record<string, unknown>
    expect(extra.password).toBe("[redacted]")
    expect(extra.token).toBe("[redacted]")
    await logduck.shutdown(500)
  })
})

describe("logduck.startHeartbeat", () => {
  it("按周期上报心跳并带防泄漏指标", async () => {
    const { bodies } = captureFetch()
    const logduck = await loadClient()
    const stop = logduck.startHeartbeat({
      intervalSec: 60,
      metrics: () => ({ mem_mb: 42, pending_logs: 0 }),
    })
    await new Promise((resolve) => setTimeout(resolve, 10))
    stop()
    const heartbeat = bodies.find((item) => item.interval_sec === 60)
    expect(heartbeat).toBeDefined()
    if (!heartbeat) return
    expect(heartbeat.app).toBe("freewind-hostdeck")
    const metrics = heartbeat.metrics as Record<string, unknown>
    expect(metrics.mem_mb).toBe(42)
    await logduck.shutdown(500)
  })
})

describe("logduck.emitWithImages", () => {
  it("先上传图片再将返回的 id 绑定到日志 images 字段", async () => {
    const calls: Array<{ url: string; body: unknown }> = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith("/api/images")) {
          calls.push({ url, body: init?.body })
          return new Response(JSON.stringify({ id: "img-abc123" }), {
            status: 200,
            headers: { "content-type": "application/json" },
          })
        }
        const parsed: unknown = JSON.parse(String(init?.body ?? "null"))
        calls.push({ url, body: parsed })
        return new Response(null, { status: 200 })
      })
    )
    const logduck = await loadClient()
    logduck.emitWithImages(
      "error",
      "android_qq_search_result_miss",
      [{ buffer: Buffer.from("fake-png"), filename: "miss.png" }],
      { tag: "android-qq", extra: { query: "test" } }
    )
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(calls[0]?.url).toBe("http://logduck.test/api/images")
    expect(calls[0]?.body).toBeInstanceOf(FormData)
    expect(calls[1]?.url).toBe("http://logduck.test/api/logs")
    const entries = calls[1]?.body as Array<Record<string, unknown>>
    expect(entries[0]?.message).toBe("android_qq_search_result_miss")
    expect(entries[0]?.images).toEqual(["img-abc123"])
    await logduck.shutdown(500)
  })

  it("图片上传失败时仍保留文字日志不丢失", async () => {
    const logBodies: Array<Record<string, unknown>> = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith("/api/images")) {
          return new Response("err", { status: 500 })
        }
        const parsed = JSON.parse(String(init?.body ?? "[]")) as Array<
          Record<string, unknown>
        >
        logBodies.push(...parsed)
        return new Response(null, { status: 200 })
      })
    )
    const logduck = await loadClient()
    logduck.emitWithImages(
      "error",
      "android_qq_title_mismatch",
      [{ buffer: Buffer.from("fake-png") }],
      { tag: "android-qq" }
    )
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(logBodies[0]?.message).toBe("android_qq_title_mismatch")
    expect(logBodies[0]?.images).toBeUndefined()
    await logduck.shutdown(500)
  })
})
