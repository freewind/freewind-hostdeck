import { describe, expect, it } from "vitest"
import { parseCloudflareTrace, parseCurlCheckOutput } from "./service"
import {
  findProxyLineConflicts,
  ProxyLinesStore,
  renderMihomoListeners,
} from "./store"

describe("ProxyLinesStore", () => {
  it("创建、更新、删除线路并拒绝端口冲突与保留端口", () => {
    const store = new ProxyLinesStore(":memory:")

    const first = store.upsertLine({
      id: "us-vps",
      name: "美国独享 VPS",
      port: 10001,
      protocol: "socks5",
      engineTarget: "line-us-vps",
      description: "主力",
    })
    expect(first.port).toBe(10001)

    expect(() =>
      store.upsertLine({
        id: "jp",
        name: "日本",
        port: 10001,
        protocol: "socks5",
        engineTarget: "line-jp",
        description: "",
      })
    ).toThrow(/已被线路/)

    expect(() =>
      store.upsertLine({
        id: "bad-port",
        name: "保留端口",
        port: 7897,
        protocol: "socks5",
        engineTarget: "line-us-vps",
        description: "",
      })
    ).toThrow(/保留端口/)

    store.saveProbeResult({
      id: "us-vps",
      ok: true,
      ip: "144.225.35.14",
      country: "US",
      countryCode: "US",
      city: "Los Angeles",
      org: "AS12345",
      checkedAt: 1_700_000_000,
      error: null,
    })
    expect(store.getLine("us-vps")?.lastIp).toBe("144.225.35.14")

    // 修改绑定策略组后应清空旧探测 IP，防止过期 IP 误导
    const updated = store.upsertLine({
      id: "us-vps",
      name: "美国独享 VPS",
      port: 10001,
      protocol: "socks5",
      engineTarget: "AI美国",
      description: "已切组",
    })
    expect(updated.lastIp).toBeNull()

    expect(store.deleteLine("us-vps")).toBe(true)
    expect(store.deleteLine("us-vps")).toBe(false)
  })

  it("识别同 IP 撞车并生成稳定有序的 Mihomo listeners", () => {
    const conflicts = findProxyLineConflicts([
      { id: "us-a", lastIp: "1.2.3.4" },
      { id: "us-b", lastIp: "1.2.3.4" },
      { id: "jp", lastIp: "5.6.7.8" },
      { id: "sg", lastIp: null },
    ])
    expect(conflicts).toMatchInlineSnapshot(`
      [
        {
          "ip": "1.2.3.4",
          "lineIds": [
            "us-a",
            "us-b",
          ],
        },
      ]
    `)

    const listeners = renderMihomoListeners([
      { id: "jp", port: 10002, engineTarget: "线路-日本" },
      { id: "us-vps", port: 10001, engineTarget: "线路-美国VPS" },
    ])
    expect(listeners).toMatchInlineSnapshot(`
      [
        {
          "listen": "0.0.0.0",
          "name": "line-us-vps",
          "port": 10001,
          "proxy": "线路-美国VPS",
          "type": "socks",
        },
        {
          "listen": "0.0.0.0",
          "name": "line-jp",
          "port": 10002,
          "proxy": "线路-日本",
          "type": "socks",
        },
      ]
    `)
  })

  it("解析 Cloudflare trace 输出的 IP 与国家代码", () => {
    expect(
      parseCloudflareTrace(
        "fl=12f34\nip=95.85.94.182\nts=1798436800.123\nloc=JP\ntls=TLSv1.3\n"
      )
    ).toEqual({
      ip: "95.85.94.182",
      countryCode: "JP",
    })
  })

  it("解析 curl 可用性测试输出的状态码与耗时", () => {
    expect(parseCurlCheckOutput("204 0.312456")).toEqual({
      statusCode: 204,
      latencyMs: 312,
    })
    expect(parseCurlCheckOutput("000 10.001")).toEqual({
      statusCode: null,
      latencyMs: 10001,
    })
  })
})
