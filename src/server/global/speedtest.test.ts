import { clearRelayCache } from "@server/hosts/relay"
import type { HostStore } from "@server/hosts/store"
import { LOCAL_HOST_ID, PROXY_RELAY_TARGET_HEADER } from "@shared/hosts"
import { afterEach, describe, expect, it, vi } from "vitest"
import { executeGlobalSpeedtest } from "./speedtest"

const createStore = (
  hosts: Array<{ id: string; host: string; port: number }>
): HostStore =>
  ({
    getLocalSettings: () => ({ displayName: "local-mac" }),
    listRemoteHosts: () =>
      hosts.map((h) => ({
        id: h.id,
        name: h.id,
        host: h.host,
        port: h.port,
        enabled: true,
      })),
  }) as unknown as HostStore

describe("executeGlobalSpeedtest", () => {
  afterEach(() => {
    clearRelayCache()
    vi.restoreAllMocks()
  })

  it("直连目标不可达时自动经可达邻居 1 跳中转完成 ping / download / upload 测速", async () => {
    const store = createStore([
      { id: "router", host: "192.168.1.2", port: 51510 },
      { id: "ali-server", host: "10.100.0.5", port: 51510 },
    ])

    const relayedTargets: string[] = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input)
        if (url.startsWith("http://10.100.0.5:51510")) {
          const err = new Error("unreachable")
          err.name = "TypeError"
          throw err
        }
        if (url === "http://192.168.1.2:51510/api/hosts/relay") {
          const target = new Headers(init?.headers).get(
            PROXY_RELAY_TARGET_HEADER
          )
          if (!target) {
            return new Response("missing target", { status: 400 })
          }
          relayedTargets.push(target)
          if (target.endsWith("/api/health")) {
            return new Response(JSON.stringify({ ok: true }), {
              status: 200,
              headers: { "content-type": "application/json" },
            })
          }
          if (target.includes("/api/speedtest/download")) {
            const payload = new Uint8Array(1024 * 1024)
            return new Response(payload, {
              status: 200,
              headers: { "content-type": "application/octet-stream" },
            })
          }
          if (target.endsWith("/api/speedtest/upload")) {
            return new Response(
              JSON.stringify({ bytes: 1024 * 1024, durationMs: 100 }),
              {
                status: 200,
                headers: { "content-type": "application/json" },
              }
            )
          }
        }
        throw new Error(`unexpected url: ${url}`)
      })
    )

    const outcome = await executeGlobalSpeedtest(store, {
      sourceHostId: LOCAL_HOST_ID,
      targetHostId: "ali-server",
      bytes: 1024 * 1024,
      pingCount: 2,
      pingOnly: false,
    })

    expect(outcome.status).toBe(200)
    if (outcome.status !== 200) return
    expect(outcome.data.error).toBeNull()
    expect(outcome.data.pingSamplesMs).toHaveLength(2)
    expect(outcome.data.download?.bytes).toBe(1024 * 1024)
    expect(outcome.data.upload?.bytes).toBe(1024 * 1024)
    expect(relayedTargets).toEqual([
      "http://10.100.0.5:51510/api/health",
      "http://10.100.0.5:51510/api/health",
      "http://10.100.0.5:51510/api/health",
      "http://10.100.0.5:51510/api/speedtest/download?bytes=1048576",
      "http://10.100.0.5:51510/api/speedtest/upload",
    ])
  })

  it("源主机不可直连且无缓存时先探测健康端点再经中转下发测速指令", async () => {
    const store = createStore([
      { id: "router", host: "192.168.1.2", port: 51510 },
      { id: "ali-server", host: "10.100.0.5", port: 51510 },
      { id: "dedione", host: "10.100.0.1", port: 51510 },
    ])

    const relayedTargets: string[] = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input)
        if (url.startsWith("http://10.100.0.5:51510")) {
          const err = new Error("timed out")
          err.name = "TimeoutError"
          throw err
        }
        if (url === "http://192.168.1.2:51510/api/hosts/relay") {
          const target = new Headers(init?.headers).get(
            PROXY_RELAY_TARGET_HEADER
          )
          if (!target) {
            return new Response("missing target", { status: 400 })
          }
          relayedTargets.push(target)
          if (target === "http://10.100.0.5:51510/api/health") {
            return new Response(JSON.stringify({ ok: true }), {
              status: 200,
              headers: { "content-type": "application/json" },
            })
          }
          if (target === "http://10.100.0.5:51510/api/speedtest/run") {
            return new Response(
              JSON.stringify({
                testedAt: 1,
                sourceHostId: "ali-server",
                sourceName: "ali-server",
                targetHostId: "dedione",
                targetName: "dedione",
                targetAddress: "10.100.0.1:51510",
                pingSamplesMs: [160],
                pingMinMs: 160,
                pingAvgMs: 160,
                pingMaxMs: 160,
                download: null,
                upload: null,
                error: null,
              }),
              {
                status: 200,
                headers: { "content-type": "application/json" },
              }
            )
          }
        }
        throw new Error(`unexpected url: ${url}`)
      })
    )

    const outcome = await executeGlobalSpeedtest(store, {
      sourceHostId: "ali-server",
      targetHostId: "dedione",
      bytes: 1024 * 1024,
      pingCount: 1,
      pingOnly: true,
    })

    expect(outcome.status).toBe(200)
    if (outcome.status !== 200) return
    expect(outcome.data.error).toBeNull()
    expect(outcome.data.pingAvgMs).toBe(160)
    expect(relayedTargets).toEqual([
      "http://10.100.0.5:51510/api/health",
      "http://10.100.0.5:51510/api/speedtest/run",
    ])
  })

  it("传入 AbortSignal 取消时立即停止，不再继续后续测速或回退中转", async () => {
    const store = createStore([
      { id: "router", host: "192.168.1.2", port: 51510 },
      { id: "ali-server", host: "10.100.0.5", port: 51510 },
    ])

    const controller = new AbortController()
    const calls: string[] = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        calls.push(String(input))
        controller.abort()
        throw new DOMException("aborted", "AbortError")
      })
    )

    const outcome = await executeGlobalSpeedtest(
      store,
      {
        sourceHostId: LOCAL_HOST_ID,
        targetHostId: "ali-server",
        bytes: 1024 * 1024,
        pingCount: 5,
        pingOnly: false,
      },
      controller.signal
    )

    expect(outcome.status).toBe(200)
    if (outcome.status !== 200) return
    expect(outcome.data.error).toBe("测速已取消")
    expect(outcome.data.download).toBeNull()
    expect(outcome.data.upload).toBeNull()
    expect(calls).toEqual(["http://10.100.0.5:51510/api/health"])
  })
})
