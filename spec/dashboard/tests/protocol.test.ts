import { describe, expect, it } from "vitest"
import {
  clampPercentRatio,
  describeMemoryPressure,
  formatDashboardDuration,
  formatPortAddress,
  isSwapTight,
  normalizeProcessLimit,
  overviewPollMs,
  slicePortSummary,
  sortDashboardProcesses,
} from "../src/protocol"

describe("Dashboard protocol pure rules", () => {
  it("overviewPollMs 优先遵循服务端秒数并安全兜底", () => {
    expect(overviewPollMs(5)).toBe(5000)
    expect(overviewPollMs(undefined)).toBe(3000)
    expect(overviewPollMs(0)).toBe(3000)
    expect(overviewPollMs(-2)).toBe(3000)
  })

  it("normalizeProcessLimit 将入参限制在 1..50", () => {
    expect(normalizeProcessLimit(undefined)).toBe(6)
    expect(normalizeProcessLimit(0)).toBe(1)
    expect(normalizeProcessLimit(99)).toBe(50)
    expect(normalizeProcessLimit(12.9)).toBe(12)
  })

  it("describeMemoryPressure 按内存与 Swap 阈值分级", () => {
    expect(
      describeMemoryPressure({
        total: 100,
        used: 30,
        wired: 20,
        compressed: 10,
        free: 40,
        swapTotal: 100,
        swapUsed: 10,
      })
    ).toEqual({ label: "正常", level: "ok" })

    expect(
      describeMemoryPressure({
        total: 100,
        used: 40,
        wired: 25,
        compressed: 10,
        free: 25,
        swapTotal: 100,
        swapUsed: 20,
      })
    ).toEqual({ label: "偏高", level: "warn" })

    expect(
      describeMemoryPressure({
        total: 100,
        used: 20,
        wired: 10,
        compressed: 10,
        free: 60,
        swapTotal: 100,
        swapUsed: 90,
      })
    ).toEqual({ label: "紧张", level: "high" })
  })

  it("isSwapTight、clampPercentRatio、formatPortAddress、formatDashboardDuration 与排序规则正确", () => {
    expect(isSwapTight(71, 100)).toBe(true)
    expect(isSwapTight(70, 100)).toBe(false)
    expect(isSwapTight(10, 0)).toBe(false)
    expect(clampPercentRatio(120, 100)).toBe(100)
    expect(clampPercentRatio(50, 0)).toBe(0)
    expect(formatPortAddress("*")).toBe("所有网卡")
    expect(formatPortAddress("127.0.0.1")).toBe("127.0.0.1")
    expect(formatDashboardDuration(86400 * 2 + 3600 * 3 + 60 * 4)).toBe(
      "2 天 3 小时 4 分"
    )

    const sorted = sortDashboardProcesses(
      [
        { pid: 1, name: "zeta", user: "a", cpu: 10, memory: 200, command: "z" },
        {
          pid: 2,
          name: "alpha",
          user: "a",
          cpu: 50,
          memory: 100,
          command: "a",
        },
      ],
      "name",
      false
    )
    expect(sorted.map((item) => item.name)).toEqual(["alpha", "zeta"])

    const ports = Array.from({ length: 8 }, (_, index) => ({
      port: 8000 + index,
      process: "node",
      pid: index + 1,
      address: "*",
    }))
    expect(slicePortSummary(ports)).toHaveLength(6)
  })
})
