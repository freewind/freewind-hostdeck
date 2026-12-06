import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  activeFilterSummary,
  buildPortGroups,
  computePortTotals,
  computePortViewCounts,
  defaultDescendingForPortSortKey,
  describePort,
  filterBindingsByScopeAndProtocol,
  filterPortGroups,
  isExposedAddress,
  type PortBinding,
  parseLsofEndpoint,
  parseLsofFieldStream,
  portsPollMs,
  searchPortGroups,
  sortPortGroups,
  summarizePortKillResults,
} from "../src/protocol"

const fixturePath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../fixtures/port-bindings-sample.json"
)

type PortsFixture = {
  readonly lsofFieldLines: readonly string[]
  readonly bindings: readonly PortBinding[]
}

describe("Ports protocol pure rules", () => {
  it("识别已知服务端口、系统保留端口与对外暴露监听地址", () => {
    expect(describePort(5173)).toEqual({
      label: "通常为 Vite 开发服务",
      category: "dev",
    })
    expect(describePort(80)).toEqual({
      label: "系统保留端口",
      category: "system",
    })
    expect(describePort(49152)).toEqual({
      label: "未识别服务",
      category: "app",
    })

    expect(isExposedAddress("*")).toBe(true)
    expect(isExposedAddress("0.0.0.0")).toBe(true)
    expect(isExposedAddress("[::]:5173")).toBe(true)
    expect(isExposedAddress("::")).toBe(true)
    expect(isExposedAddress("127.0.0.1")).toBe(false)
    expect(isExposedAddress("[::1]")).toBe(false)
  })

  it("解析 lsof 字段流与端点格式", () => {
    const fixture = JSON.parse(
      readFileSync(fixturePath, "utf8")
    ) as PortsFixture
    const rows = parseLsofFieldStream(fixture.lsofFieldLines.join("\n"))
    expect(rows).toHaveLength(3)
    expect(rows[0]).toMatchObject({
      pid: 1200,
      processName: "node",
      user: "peng",
      fd: "24",
      protocol: "TCP",
      family: "IPv4",
      name: "127.0.0.1:5173",
      state: "LISTEN",
    })

    expect(parseLsofEndpoint("127.0.0.1:8080")).toEqual({
      address: "127.0.0.1",
      port: 8080,
      family: "IPv4",
    })
    expect(parseLsofEndpoint("[::1]:5173")).toEqual({
      address: "[::1]",
      port: 5173,
      family: "IPv6",
    })
    expect(parseLsofEndpoint("*:*")).toBeNull()
  })

  it("两阶段筛选、聚合、搜索、视图计数、排序与结果汇总一致", () => {
    const fixture = JSON.parse(
      readFileSync(fixturePath, "utf8")
    ) as PortsFixture

    const scoped = filterBindingsByScopeAndProtocol(
      fixture.bindings,
      "listening",
      "TCP"
    )
    const groups = buildPortGroups(scoped)
    expect(groups.map((item) => item.port)).toEqual([5173, 7890])

    const searched = searchPortGroups(groups, "vite")
    expect(searched.map((item) => item.port)).toEqual([5173])

    const counts = computePortViewCounts(groups, "all")
    expect(counts.all).toBe(2)
    expect(counts.dev).toBe(1)
    expect(counts.proxy).toBe(1)
    expect(counts.exposed).toBe(1)

    const filtered = filterPortGroups(groups, "exposed", "all")
    expect(filtered.map((item) => item.port)).toEqual([7890])

    const allGroups = buildPortGroups(fixture.bindings)
    expect(computePortTotals(allGroups)).toEqual({
      listening: 2,
      connected: 1,
      exposed: 1,
      processCount: 4,
      bindings: 5,
    })

    expect(defaultDescendingForPortSortKey("port")).toBe(false)
    expect(defaultDescendingForPortSortKey("service")).toBe(true)
    expect(defaultDescendingForPortSortKey("processCount")).toBe(true)

    const sortedByPortDesc = sortPortGroups(allGroups, "port", true)
    expect(sortedByPortDesc.map((item) => item.port)).toEqual([
      7890, 5353, 5173, 443,
    ])

    expect(portsPollMs(true)).toBe(5000)
    expect(portsPollMs(false)).toBeNull()
    expect(activeFilterSummary("all", "all", "all")).toBe("未设置筛选条件")
    expect(activeFilterSummary("UDP", "connected", "local")).toBe(
      "UDP · 仅连接 · 仅本机"
    )

    expect(
      summarizePortKillResults(
        5173,
        [1200, 1201],
        [
          { pid: 1200, succeeded: true, message: "ok" },
          { pid: 1201, succeeded: false, message: "skipped" },
        ]
      )
    ).toEqual({
      port: 5173,
      killed: 1,
      skipped: 1,
      severity: "warning",
      summaryText: "端口 5173：已结束 1 个进程，1 个跳过",
    })
  })
})
