import { afterEach, describe, expect, it, vi } from "vitest"
import { fetchProxyLines } from "./proxy-lines"

describe("proxy-lines client-api", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("通过 unwrapResponse 正确解析 fetch 返回的 Response JSON body", async () => {
    const payload = {
      lines: [],
      conflicts: [],
      availableTargets: ["line-us-vps"],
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

    const result = await fetchProxyLines()
    expect(result).toEqual(payload)
  })
})
