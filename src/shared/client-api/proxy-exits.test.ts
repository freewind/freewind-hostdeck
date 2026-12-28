import { afterEach, describe, expect, it, vi } from "vitest"
import { fetchProxyExits } from "./proxy-exits"

describe("proxy-exits client-api", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("通过 unwrapResponse 正确解析 fetch 返回的 Response JSON body", async () => {
    const payload = {
      exits: [],
      conflicts: [],
      availableTargets: ["exit-us-vps"],
      engineSupported: true,
      publicHost: "192.168.1.2",
      activeProfileId: "aaa",
      activeProfileName: "Gemini方案",
    }
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify(payload), {
            status: 200,
            headers: { "content-type": "application/json" },
          })
      )
    )

    const result = await fetchProxyExits()
    expect(result).toEqual(payload)
  })
})
