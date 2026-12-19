import { describe, expect, it } from "vitest"
import type { ProcessDetails } from "./inspector"
import { parseNettopSockets, splitEndpoint } from "./nettop"
import { buildLiveTrafficSnapshot, resolveAppName } from "./service"

describe("splitEndpoint", () => {
  it("正确拆分 IPv4 和 IPv6 的端口", () => {
    expect(splitEndpoint("127.0.0.1:57872", false)).toEqual({
      host: "127.0.0.1",
      port: 57872,
    })
    expect(splitEndpoint("2606:4700::1.443", true)).toEqual({
      host: "2606:4700::1",
      port: 443,
    })
    expect(splitEndpoint("*.5353", true)).toEqual({ host: "*", port: 5353 })
    expect(splitEndpoint("*:*", false)).toEqual({ host: "*", port: null })
  })
})

describe("parseNettopSockets", () => {
  it("解析进程头和 TCP/UDP 连接行，正确保留 bytesIn 与 bytesOut", () => {
    const output = [
      ",interface,state,bytes_in,bytes_out,",
      "Google Chrome H.52641,,,161359,565024,",
      "tcp4 127.0.0.1:57872<->127.0.0.1:7890,lo0,Established,38882,111448,",
      "apsd.132,,,4426,5444,",
      "tcp4 198.18.0.1:56817<->198.18.0.165:5223,utun4,Established,4426,5444,",
      "node.514,,,0,0,",
      "tcp4 127.0.0.1:51730<->*:*,lo0,Listen,,,",
    ].join("\n")

    const sockets = parseNettopSockets(output)
    expect(sockets).toHaveLength(3)
    expect(sockets[0]).toMatchObject({
      pid: 52641,
      processName: "Google Chrome H",
      network: "tcp",
      localPort: 57872,
      remote: "127.0.0.1:7890",
      bytesIn: 38882,
      bytesOut: 111448,
      state: "Established",
    })
    expect(sockets[1]).toMatchObject({
      pid: 132,
      processName: "apsd",
      localPort: 56817,
      remote: "198.18.0.165:5223",
      bytesIn: 4426,
      bytesOut: 5444,
    })
    expect(sockets[2]?.state).toBe("Listen")
  })
})

describe("resolveAppName", () => {
  it("从 .app 路径归并主应用名，并修复 nettop 截断名", () => {
    expect(
      resolveAppName({
        processPath:
          "/Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Helper.app/Contents/MacOS/Google Chrome Helper",
        fallbackName: "Google Chrome H",
      })
    ).toBe("Google Chrome")

    expect(
      resolveAppName({
        command: "/Users/peng/bin/freewind-launchd --serve",
        fallbackName: "freewind-launch",
      })
    ).toBe("freewind-launchd")

    expect(
      resolveAppName({
        command: "node /tmp/demo/vite.js",
        fallbackName: "node",
      })
    ).toBe("node · vite.js")
  })
})

describe("buildLiveTrafficSnapshot", () => {
  it("关联代理域名、排除转发进程与纯本机回环，并正确计算下载与上传速率", () => {
    const sampleSockets = parseNettopSockets(
      [
        ",interface,state,bytes_in,bytes_out,",
        "FlClashCore.570,,,9000,9000,",
        "tcp4 192.168.1.59:57897<->192.168.1.2:7897,en1,Established,9000,9000,",
        "Google Chrome H.52641,,,1000,200,",
        "tcp4 127.0.0.1:57872<->127.0.0.1:7890,lo0,Established,1000,200,",
        "tcp4 127.0.0.1:19231<->127.0.0.1:56863,lo0,Established,50000,50000,",
        "kernel_task.0,,,500,100,",
        "tcp4 192.168.1.59:61676<->192.168.1.77:445,en1,Established,500,100,",
        "adb.21557,,,999999,9999,",
        "udp6 *.5353<->*.*,en1,,999999,9999,",
        "udp6 *.5353<->*.*,en1,,999999,9999,",
        "kernel_task.0,,,500,100,",
        "tcp4 192.168.1.59:61676<->192.168.1.77:445,en1,Established,500,100,",
      ].join("\n")
    )
    const proxyConnections = [
      {
        id: "c1",
        network: "tcp" as const,
        sourcePort: 57872,
        host: "gemini.google.com",
        destinationIP: "",
        destinationPort: "443",
        process: "Google Chrome Helper (Aperitif)",
        processPath:
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome Helper",
        downloadBytes: 1000,
        uploadBytes: 200,
      },
      {
        id: "c2",
        network: "tcp" as const,
        sourcePort: 60000,
        host: "api.github.com",
        destinationIP: "",
        destinationPort: "443",
        process: "curl",
        processPath: "/usr/bin/curl",
        downloadBytes: 300,
        uploadBytes: 50,
      },
    ]
    const processes = new Map<number, ProcessDetails>()

    const first = buildLiveTrafficSnapshot({
      nowMs: 1_000,
      sockets: sampleSockets,
      proxyConnections,
      processes,
      previous: null,
      domainSourceAvailable: true,
      domainSourceLabel: "http://127.0.0.1:9090",
      notice: null,
    })

    expect(first.response.rateReady).toBe(false)
    expect(first.response.totals).toEqual({
      downloadRate: 0,
      uploadRate: 0,
      downloadBytes: 1800,
      uploadBytes: 350,
      appCount: 3,
      targetCount: 3,
      connectionCount: 3,
    })

    const nextSockets = sampleSockets.map((socket) =>
      socket.localPort === 57872
        ? { ...socket, bytesIn: 3000, bytesOut: 700 }
        : socket
    )

    const second = buildLiveTrafficSnapshot({
      nowMs: 3_000,
      sockets: nextSockets,
      proxyConnections,
      processes,
      previous: first.nextSample,
      domainSourceAvailable: true,
      domainSourceLabel: "http://127.0.0.1:9090",
      notice: null,
    })

    expect(second.response.rateReady).toBe(true)
    expect(second.response.intervalSeconds).toBe(2)
    expect(second.response.totals.downloadRate).toBe(1000)
    expect(second.response.totals.uploadRate).toBe(250)
    expect(second.response.apps[0]).toMatchObject({
      name: "Google Chrome",
      downloadRate: 1000,
      uploadRate: 250,
      downloadBytes: 3000,
      uploadBytes: 700,
    })
    expect(second.response.targets[0]).toMatchObject({
      target: "gemini.google.com",
      source: "proxy",
      apps: ["Google Chrome"],
      downloadRate: 1000,
      uploadRate: 250,
    })
    expect(second.response.apps.some((app) => app.name === "FlClashCore")).toBe(
      false
    )
    expect(
      second.response.targets.some((item) => item.target === "api.github.com")
    ).toBe(true)
  })
})
