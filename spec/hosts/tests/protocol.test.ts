import { describe, expect, it } from "vitest"
import {
  buildProxyTargetUrl,
  extractSafeProxyTargetPath,
  resolveActiveHostId,
  resolveHostScopedApiPath,
  shouldDispatchGlobalUnauthorized,
  validateHostAddress,
  validateHostName,
  validateHostPort,
} from "../src/protocol"

describe("Hosts protocol & proxy boundary rules", () => {
  it("校验主机名、IP/域名与端口边界", () => {
    expect(validateHostName("  客厅 Mac mini  ")).toEqual({
      ok: true,
      value: "客厅 Mac mini",
    })
    expect(validateHostName("   ").ok).toBe(false)

    expect(validateHostAddress("192.168.1.88")).toEqual({
      ok: true,
      value: "192.168.1.88",
    })
    expect(validateHostAddress("mac-mini.local")).toEqual({
      ok: true,
      value: "mac-mini.local",
    })
    expect(validateHostAddress("http://192.168.1.88").ok).toBe(false)
    expect(validateHostAddress("192.168.1.88/api").ok).toBe(false)

    expect(validateHostPort(51510)).toEqual({ ok: true, value: 51510 })
    expect(validateHostPort(0).ok).toBe(false)
    expect(validateHostPort(65536).ok).toBe(false)
    expect(validateHostPort(80.5).ok).toBe(false)
  })

  it("按 activeHostId 拼装同源请求路径并严格阻断代理嵌套/越界", () => {
    expect(resolveHostScopedApiPath("local", "/api/processes")).toBe(
      "/api/processes"
    )
    expect(resolveHostScopedApiPath("host-mini", "/api/processes")).toBe(
      "/api/hosts/host-mini/proxy/api/processes"
    )

    expect(
      extractSafeProxyTargetPath("/api/files/directory?path=/tmp")
    ).toEqual({
      ok: true,
      value: "/api/files/directory?path=/tmp",
    })
    expect(extractSafeProxyTargetPath("/api/hosts").ok).toBe(false)
    expect(
      extractSafeProxyTargetPath("/api/hosts/other/proxy/api/health").ok
    ).toBe(false)
    expect(extractSafeProxyTargetPath("/etc/passwd").ok).toBe(false)
    expect(extractSafeProxyTargetPath("/api/../secret").ok).toBe(false)

    expect(buildProxyTargetUrl("192.168.1.88", 51510, "/api/health")).toBe(
      "http://192.168.1.88:51510/api/health"
    )
    expect(buildProxyTargetUrl("::1", 51510, "/api/health")).toBe(
      "http://[::1]:51510/api/health"
    )
  })

  it("隔离远程代理 401 与主控台登出，并在未知主机时回退 local", () => {
    expect(
      shouldDispatchGlobalUnauthorized({
        status: 401,
        path: "/api/processes",
        hasUpstreamProxyHeader: false,
      })
    ).toBe(true)
    expect(
      shouldDispatchGlobalUnauthorized({
        status: 401,
        path: "/api/hosts/mini/proxy/api/processes",
        hasUpstreamProxyHeader: true,
      })
    ).toBe(false)

    expect(resolveActiveHostId(undefined, ["a"])).toBe("local")
    expect(resolveActiveHostId("missing", ["a"])).toBe("local")
    expect(resolveActiveHostId("a", ["a", "b"])).toBe("a")
  })
})
