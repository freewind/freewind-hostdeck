import { describe, expect, it } from "vitest"
import {
  findProxyExitConflicts,
  ProxyExitsStore,
  renderMihomoListeners,
} from "./store"

describe("ProxyExitsStore", () => {
  it("创建、更新、删除出口并拒绝端口冲突与保留端口", () => {
    const store = new ProxyExitsStore(":memory:")

    const first = store.upsertExit({
      id: "us-vps",
      name: "美国独享 VPS",
      port: 10001,
      protocol: "socks5",
      engineTarget: "exit-us-vps",
      description: "主力",
    })
    expect(first.port).toBe(10001)

    expect(() =>
      store.upsertExit({
        id: "jp",
        name: "日本",
        port: 10001,
        protocol: "socks5",
        engineTarget: "exit-jp",
        description: "",
      })
    ).toThrow(/已被出口/)

    expect(() =>
      store.upsertExit({
        id: "bad-port",
        name: "保留端口",
        port: 7897,
        protocol: "socks5",
        engineTarget: "exit-us-vps",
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
    expect(store.getExit("us-vps")?.lastIp).toBe("144.225.35.14")

    // 修改绑定策略组后应清空旧探测 IP，防止过期 IP 误导
    const updated = store.upsertExit({
      id: "us-vps",
      name: "美国独享 VPS",
      port: 10001,
      protocol: "socks5",
      engineTarget: "AI美国",
      description: "已切组",
    })
    expect(updated.lastIp).toBeNull()

    expect(store.deleteExit("us-vps")).toBe(true)
    expect(store.deleteExit("us-vps")).toBe(false)
  })

  it("识别同 IP 撞车并生成稳定有序的 Mihomo listeners", () => {
    const conflicts = findProxyExitConflicts([
      { id: "us-a", lastIp: "1.2.3.4" },
      { id: "us-b", lastIp: "1.2.3.4" },
      { id: "jp", lastIp: "5.6.7.8" },
      { id: "sg", lastIp: null },
    ])
    expect(conflicts).toMatchInlineSnapshot(`
      [
        {
          "exitIds": [
            "us-a",
            "us-b",
          ],
          "ip": "1.2.3.4",
        },
      ]
    `)

    const listeners = renderMihomoListeners([
      { id: "jp", port: 10002, engineTarget: "exit-jp" },
      { id: "us-vps", port: 10001, engineTarget: "exit-us-vps" },
    ])
    expect(listeners).toMatchInlineSnapshot(`
      [
        {
          "listen": "0.0.0.0",
          "name": "exit-us-vps",
          "port": 10001,
          "proxy": "exit-us-vps",
          "type": "socks",
        },
        {
          "listen": "0.0.0.0",
          "name": "exit-jp",
          "port": 10002,
          "proxy": "exit-jp",
          "type": "socks",
        },
      ]
    `)
  })
})
