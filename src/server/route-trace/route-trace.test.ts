import { createApp } from "@server/app"
import { describe, expect, it } from "vitest"
import {
  finalizeRouteTrace,
  parseMtrJson,
  parseNextTraceOutput,
  parseTracerouteText,
  validateTraceTarget,
} from "./parsers"
import { RouteTraceStore } from "./store"

describe("validateTraceTarget", () => {
  it("接受合法 IPv4、IPv6 与域名", () => {
    expect(validateTraceTarget("1.1.1.1")).toEqual({
      target: "1.1.1.1",
      isIpv6: false,
    })
    expect(validateTraceTarget("2400:3200::1")).toEqual({
      target: "2400:3200::1",
      isIpv6: true,
    })
    expect(validateTraceTarget("cloudflare.com")).toEqual({
      target: "cloudflare.com",
      isIpv6: false,
    })
  })

  it("拒绝参数注入、空字符串与非法字符", () => {
    expect(validateTraceTarget("")).toBeNull()
    expect(validateTraceTarget("-I")).toBeNull()
    expect(validateTraceTarget("--max-hops=1")).toBeNull()
    expect(validateTraceTarget("1.1.1.1; rm -rf /")).toBeNull()
    expect(validateTraceTarget("http://example.com")).toBeNull()
    expect(validateTraceTarget("foo bar")).toBeNull()
  })
})

describe("parseTracerouteText", () => {
  it("解析 macOS traceroute 文本（含超时与 ECMP 多分支）", () => {
    const stdout = [
      "traceroute to 1.1.1.1 (1.1.1.1), 24 hops max, 52 byte packets",
      " 1  192.168.1.2  0.512 ms  0.421 ms  0.398 ms",
      " 2  * * *",
      " 3  202.97.33.1  12.4 ms  13.2 ms  202.97.33.5  14.0 ms",
      " 4  1.1.1.1  38.2 ms  39.0 ms  40.1 ms",
    ].join("\n")

    const parsed = parseTracerouteText(stdout)
    expect(parsed.resolvedIp).toBe("1.1.1.1")
    expect(parsed.hops).toHaveLength(4)
    expect(parsed.hops[0]?.branches[0]?.ip).toBe("192.168.1.2")
    expect(parsed.hops[0]?.lossPct).toBe(0)
    expect(parsed.hops[1]?.timeout).toBe(true)
    expect(parsed.hops[1]?.lossPct).toBe(100)
    expect(parsed.hops[2]?.branches.map((b) => b.ip)).toEqual([
      "202.97.33.1",
      "202.97.33.5",
    ])
    expect(parsed.hops[3]?.avgMs).toBe(39.1)
  })
})

describe("parseMtrJson", () => {
  it("解析 mtr --json 报告", () => {
    const json = JSON.stringify({
      report: {
        mtr: { dst: "8.8.8.8" },
        hubs: [
          {
            count: 1,
            host: "192.168.1.1",
            "Loss%": 0,
            Snt: 5,
            Last: 0.4,
            Avg: 0.5,
            Best: 0.3,
            Wrst: 0.8,
            StDev: 0.1,
          },
          {
            count: 2,
            host: "???",
            "Loss%": 100,
            Snt: 5,
          },
        ],
      },
    })
    const parsed = parseMtrJson(json)
    expect(parsed.resolvedIp).toBe("8.8.8.8")
    expect(parsed.hops).toHaveLength(2)
    expect(parsed.hops[0]?.avgMs).toBe(0.5)
    expect(parsed.hops[1]?.timeout).toBe(true)
  })
})

describe("parseNextTraceOutput", () => {
  it("解析 nexttrace --raw 管道输出与地图链接", () => {
    const raw = [
      "1|192.168.1.2||0.50||局域网|||||",
      "2|59.43.10.1||15.20|4809|中国|上海|上海||电信 CN2",
      "3|1.1.1.1||45.80|13335|香港|香港|||Cloudflare",
      "MapTrace URL: https://assets.nxtrace.org/tracemap/abc123.html",
    ].join("\n")

    const parsed = parseNextTraceOutput(raw)
    expect(parsed.mapUrl).toBe(
      "https://assets.nxtrace.org/tracemap/abc123.html"
    )
    expect(parsed.hops).toHaveLength(3)
    expect(parsed.hops[1]?.branches[0]?.asn).toBe("AS4809")
    expect(parsed.hops[2]?.branches[0]?.countryCode).toBe("HK")
  })
})

describe("finalizeRouteTrace", () => {
  it("识别假丢包、疑似绕美与 HostDeck 主机标签", () => {
    const { hops, summary } = finalizeRouteTrace({
      target: "210.130.0.1",
      resolvedIp: "210.130.0.1",
      hostLabelByIp: new Map([["192.168.1.2", "router"]]),
      rawHops: [
        {
          hop: 1,
          timeout: false,
          branches: [
            {
              ip: "192.168.1.2",
              hostname: null,
              country: null,
              countryCode: null,
              city: null,
              asn: null,
              org: null,
            },
          ],
          rttsMs: [0.5],
          avgMs: 0.5,
          minMs: 0.5,
          maxMs: 0.5,
          jitterMs: null,
          lossPct: 0,
        },
        {
          hop: 2,
          timeout: true,
          branches: [],
          rttsMs: [],
          avgMs: null,
          minMs: null,
          maxMs: null,
          jitterMs: null,
          lossPct: 100,
        },
        {
          hop: 3,
          timeout: false,
          branches: [
            {
              ip: "202.97.33.1",
              hostname: null,
              country: "China",
              countryCode: "CN",
              city: "Shanghai",
              asn: "AS4134",
              org: "ChinaNet",
            },
          ],
          rttsMs: [12],
          avgMs: 12,
          minMs: 12,
          maxMs: 12,
          jitterMs: null,
          lossPct: 0,
        },
        {
          hop: 4,
          timeout: false,
          branches: [
            {
              ip: "129.250.2.1",
              hostname: null,
              country: "United States",
              countryCode: "US",
              city: "San Jose",
              asn: "AS2914",
              org: "NTT America",
            },
          ],
          rttsMs: [165],
          avgMs: 165,
          minMs: 165,
          maxMs: 165,
          jitterMs: null,
          lossPct: 0,
        },
        {
          hop: 5,
          timeout: false,
          branches: [
            {
              ip: "210.130.0.1",
              hostname: null,
              country: "Japan",
              countryCode: "JP",
              city: "Tokyo",
              asn: "AS2497",
              org: "IIJ",
            },
          ],
          rttsMs: [188],
          avgMs: 188,
          minMs: 188,
          maxMs: 188,
          jitterMs: null,
          lossPct: 0,
        },
      ],
    })

    expect(hops[0]?.branches[0]?.tag?.label).toBe("HostDeck · router")
    expect(hops[1]?.likelyRateLimited).toBe(true)
    expect(summary.rateLimitedHopCount).toBe(1)
    expect(summary.reachedTarget).toBe(true)
    expect(summary.suspectedDetour).toBe(true)
    expect(summary.detourReason).toContain("US")
    expect(summary.headline).toContain("疑似绕路")
  })
})

describe("route-trace HTTP 路由校验", () => {
  it("拒绝非法目标参数返回 400 并支持清空历史", async () => {
    const store = new RouteTraceStore(":memory:")
    const app = createApp({ initializeBusiness: false, routeTrace: store })

    const badRes = await app.request("/api/route-trace/run", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        target: "-I;whoami",
        mode: "trace",
        protocol: "icmp",
      }),
    })
    expect(badRes.status).toBe(400)

    const histRes = await app.request("/api/route-trace/history")
    expect(histRes.status).toBe(200)
    expect(await histRes.json()).toEqual({ items: [] })

    const clearRes = await app.request("/api/route-trace/history", {
      method: "DELETE",
    })
    expect(clearRes.status).toBe(200)
  })
})
