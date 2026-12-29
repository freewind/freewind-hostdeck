import { describe, expect, it } from "vitest"
import { resolveLoopbackHostUrl } from "./use-active-host-url"

describe("resolveLoopbackHostUrl", () => {
  it("将回环地址替换为目标宿主机 IP", () => {
    expect(
      resolveLoopbackHostUrl(
        "http://127.0.0.1:6099/webui?token=abc",
        "192.168.1.82"
      )
    ).toBe("http://192.168.1.82:6099/webui?token=abc")
    expect(
      resolveLoopbackHostUrl("http://localhost:6099/webui", "192.168.1.82")
    ).toBe("http://192.168.1.82:6099/webui")
    expect(
      resolveLoopbackHostUrl("http://0.0.0.0:6099/webui", "192.168.1.82")
    ).toBe("http://192.168.1.82:6099/webui")
  })

  it("非回环自定义地址保持不变", () => {
    expect(
      resolveLoopbackHostUrl(
        "https://napcat.example.com/webui?token=abc",
        "192.168.1.82"
      )
    ).toBe("https://napcat.example.com/webui?token=abc")
  })

  it("支持 IPv6 字面量与空目标回退", () => {
    expect(resolveLoopbackHostUrl("http://127.0.0.1:6099/webui", "::1")).toBe(
      "http://[::1]:6099/webui"
    )
    expect(resolveLoopbackHostUrl("http://127.0.0.1:6099/webui", "")).toBe(
      "http://127.0.0.1:6099/webui"
    )
  })
})
