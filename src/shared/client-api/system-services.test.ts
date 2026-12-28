import { LOCAL_HOST_ID } from "@shared/hosts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { setActiveHostId } from "./host-target"
import { restartSelfSystemService } from "./system-services"

describe("restartSelfSystemService", () => {
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    setActiveHostId("remote-node-1")
  })

  afterEach(() => {
    setActiveHostId(LOCAL_HOST_ID)
    globalThis.fetch = originalFetch
    vi.restoreAllMocks()
  })

  it("显式传入 LOCAL_HOST_ID 时，即使当前选中远程主机也始终重启本机", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ message: "ok" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    )
    globalThis.fetch = fetchMock

    await restartSelfSystemService(LOCAL_HOST_ID)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      "/api/system-services/restart-self"
    )
  })

  it("显式传入远程 hostId 时，经由对应主机代理重启目标主机", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ message: "ok" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    )
    globalThis.fetch = fetchMock

    await restartSelfSystemService("remote-node-2")

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      "/api/hosts/remote-node-2/proxy/api/system-services/restart-self"
    )
  })
})
