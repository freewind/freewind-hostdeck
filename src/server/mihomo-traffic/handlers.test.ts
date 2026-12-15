import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { ServerConfigStore } from "@server/server-config/store"
import { afterEach, describe, expect, it } from "vitest"
import {
  createMihomoTrafficService,
  resolveMihomoTrafficServiceUrl,
} from "./handlers"

const tempDirs: string[] = []

const createConfigStore = (): ServerConfigStore => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "mihomo-traffic-test-"))
  tempDirs.push(dir)
  return new ServerConfigStore(path.join(dir, "settings.sqlite3"))
}

afterEach(() => {
  delete process.env.MIHOMO_TRAFFIC_URL
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })

describe("Mihomo 流量分析服务", () => {
  it("按配置、环境变量、默认值依次解析服务地址", () => {
    const store = createConfigStore()
    expect(resolveMihomoTrafficServiceUrl(store)).toEqual({
      serviceUrl: "http://127.0.0.1:9091",
      configured: false,
    })

    process.env.MIHOMO_TRAFFIC_URL = "http://192.168.1.9:9091/"
    expect(resolveMihomoTrafficServiceUrl(store)).toEqual({
      serviceUrl: "http://192.168.1.9:9091",
      configured: true,
    })

    const current = store.getConfig()
    store.updateConfig({
      ...current,
      mihomoTraffic: {
        ...current.mihomoTraffic,
        serviceUrl: "http://10.0.0.2:9091",
      },
    })
    expect(resolveMihomoTrafficServiceUrl(store)).toEqual({
      serviceUrl: "http://10.0.0.2:9091",
      configured: true,
    })
    store.close()
  })

  it("保存服务地址时校验协议并读取健康状态", async () => {
    const store = createConfigStore()
    const health = {
      version: "1.0",
      mihomoUrl: "http://127.0.0.1:9090",
      collecting: true,
      paused: false,
      mihomoReachable: true,
      mihomoVersion: "v1.19",
      activeConnections: 3,
      lastPollAt: 1,
      lastFlushAt: 2,
      lastError: "",
      uptimeSeconds: 10,
      pollIntervalMs: 2000,
      retentionDays: 7,
      dbSizeBytes: 1024,
    }
    let requestedUrl = ""
    const service = createMihomoTrafficService({
      configStore: store,
      fetchImpl: async (input) => {
        requestedUrl = String(input)
        return jsonResponse(health)
      },
    })

    await expect(service.updateServiceUrl("ftp://bad")).rejects.toThrow(
      "服务地址必须是以 http:// 或 https:// 开头的完整地址"
    )

    const status = await service.updateServiceUrl("http://127.0.0.1:9191/")
    expect(requestedUrl).toBe("http://127.0.0.1:9191/health")
    expect(status).toEqual({
      serviceUrl: "http://127.0.0.1:9191",
      configured: true,
      reachable: true,
      error: null,
      health,
    })
    expect(store.getConfig().mihomoTraffic.serviceUrl).toBe(
      "http://127.0.0.1:9191"
    )
    store.close()
  })

  it("透传查询串并保留上游错误状态与消息", async () => {
    const store = createConfigStore()
    let seenUrl = ""
    const service = createMihomoTrafficService({
      configStore: store,
      fetchImpl: async (input) => {
        seenUrl = String(input)
        if (seenUrl.includes("from=bad")) {
          return jsonResponse({ message: "时间范围无效" }, 400)
        }
        return jsonResponse({ from: 1, to: 2, total: 0, records: [] })
      },
    })

    const ok = await service.proxyJson({
      method: "GET",
      upstreamPath: "/api/records",
      rawQuery: "from=1&provider=a&provider=b",
    })
    expect(seenUrl).toBe(
      "http://127.0.0.1:9091/api/records?from=1&provider=a&provider=b"
    )
    expect(ok).toEqual({
      ok: true,
      payload: { from: 1, to: 2, total: 0, records: [] },
    })

    const bad = await service.proxyJson({
      method: "GET",
      upstreamPath: "/api/records",
      rawQuery: "from=bad",
    })
    expect(bad).toEqual({ ok: false, status: 400, message: "时间范围无效" })

    const down = createMihomoTrafficService({
      configStore: store,
      fetchImpl: async () => jsonResponse({ message: "内部故障" }, 502),
    })
    expect(
      await down.proxyJson({
        method: "GET",
        upstreamPath: "/api/overview",
        rawQuery: "",
      })
    ).toEqual({ ok: false, status: 500, message: "内部故障" })
    store.close()
  })
})
