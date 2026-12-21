import {
  PROXY_HOP_HEADER,
  PROXY_RELAY_ERROR_HEADER,
  PROXY_RELAY_TARGET_HEADER,
  PROXY_UPSTREAM_HEADER,
} from "@shared/hosts"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  clearRelayCache,
  fetchHostWithRelay,
  getCachedRelayOrigin,
  isSafeRelayTargetUrl,
} from "./relay"
import type { HostStore } from "./store"

const createStore = (
  hosts: Array<{ id: string; host: string; port: number; enabled?: boolean }>
): HostStore =>
  ({
    listRemoteHosts: () =>
      hosts.map((h) => ({
        id: h.id,
        name: h.id,
        host: h.host,
        port: h.port,
        enabled: h.enabled ?? true,
      })),
  }) as unknown as HostStore

describe("relay", () => {
  afterEach(() => {
    clearRelayCache()
    vi.restoreAllMocks()
  })

  it("isSafeRelayTargetUrl 仅放行 http/https 的 /api/* 路径", () => {
    expect(isSafeRelayTargetUrl("http://10.100.0.1:51510/api/health").ok).toBe(
      true
    )
    expect(
      isSafeRelayTargetUrl("https://10.100.0.1:51510/api/global/overview").ok
    ).toBe(true)
    expect(isSafeRelayTargetUrl("http://10.100.0.1:51510/index.html").ok).toBe(
      false
    )
    expect(isSafeRelayTargetUrl("file:///etc/passwd").ok).toBe(false)
    expect(isSafeRelayTargetUrl("not-a-url").ok).toBe(false)
  })

  it("直连失败后自动选择可达邻居 1 跳中转并缓存，跳过旧版本 404 与 relay-error 节点", async () => {
    const store = createStore([
      { id: "old", host: "192.168.1.73", port: 51510 },
      { id: "bad", host: "192.168.1.77", port: 51510 },
      { id: "router", host: "192.168.1.2", port: 51510 },
      { id: "dedione", host: "10.100.0.1", port: 51510 },
    ])

    const calls: string[] = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input)
        calls.push(url)
        if (url.startsWith("http://10.100.0.1:51510")) {
          const err = new Error("unreachable")
          err.name = "TypeError"
          throw err
        }
        if (url.startsWith("http://192.168.1.73:51510")) {
          return new Response("not found", { status: 404 })
        }
        if (url.startsWith("http://192.168.1.77:51510")) {
          return new Response("bad gateway", {
            status: 502,
            headers: {
              [PROXY_UPSTREAM_HEADER]: "1",
              [PROXY_RELAY_ERROR_HEADER]: "1",
            },
          })
        }
        if (url === "http://192.168.1.2:51510/api/hosts/relay") {
          const headers = new Headers(init?.headers)
          // 发往中转节点本身不带 hop 头（由中转节点发往最终目标时加 hop=1）
          expect(headers.get(PROXY_HOP_HEADER)).toBeNull()
          expect(headers.get(PROXY_RELAY_TARGET_HEADER)).toBe(
            "http://10.100.0.1:51510/api/health"
          )
          return new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: {
              "content-type": "application/json",
              [PROXY_UPSTREAM_HEADER]: "1",
            },
          })
        }
        throw new Error(`unexpected url: ${url}`)
      })
    )

    const first = await fetchHostWithRelay(
      store,
      "http://10.100.0.1:51510/api/health"
    )
    expect(first.response.ok).toBe(true)
    expect(first.relayOrigin).toBe("http://192.168.1.2:51510")
    expect(getCachedRelayOrigin("http://10.100.0.1:51510")).toBe(
      "http://192.168.1.2:51510"
    )

    calls.length = 0
    const second = await fetchHostWithRelay(
      store,
      "http://10.100.0.1:51510/api/health"
    )
    expect(second.response.ok).toBe(true)
    expect(calls).toEqual(["http://192.168.1.2:51510/api/hosts/relay"])
  })

  it("非幂等 POST 超时时不自动经中转盲重试", async () => {
    const store = createStore([
      { id: "router", host: "192.168.1.2", port: 51510 },
      { id: "dedione", host: "10.100.0.1", port: 51510 },
    ])
    const fetchMock = vi.fn(async () => {
      const err = new Error("timed out")
      err.name = "TimeoutError"
      throw err
    })
    vi.stubGlobal("fetch", fetchMock)

    await expect(
      fetchHostWithRelay(store, "http://10.100.0.1:51510/api/tasks", {
        method: "POST",
        body: "{}",
      })
    ).rejects.toThrow("timed out")
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
