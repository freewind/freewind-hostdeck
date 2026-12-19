// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  computeRefreshCountdown,
  deriveRefreshPhase,
  RefreshButton,
} from "./RefreshButton"

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe("computeRefreshCountdown", () => {
  it("正确计算剩余毫秒、向上取整秒数与填充进度比例", () => {
    expect(computeRefreshCountdown(1000, 1000, 5000)).toEqual({
      remainingMs: 5000,
      remainingSeconds: 5,
      progress: 0,
    })
    expect(computeRefreshCountdown(3500, 1000, 5000)).toEqual({
      remainingMs: 2500,
      remainingSeconds: 3,
      progress: 0.5,
    })
    expect(computeRefreshCountdown(8000, 1000, 5000)).toEqual({
      remainingMs: 0,
      remainingSeconds: 0,
      progress: 1,
    })
  })
})

describe("deriveRefreshPhase", () => {
  it("依次区分 refreshing、done、waiting、due 状态", () => {
    expect(
      deriveRefreshPhase({
        nowMs: 1000,
        refreshing: true,
        autoEnabled: true,
        intervalMs: 5000,
        anchorMs: 0,
        completedAtMs: null,
      }).phase
    ).toBe("refreshing")

    expect(
      deriveRefreshPhase({
        nowMs: 1400,
        refreshing: false,
        autoEnabled: true,
        intervalMs: 5000,
        anchorMs: 1000,
        completedAtMs: 1000,
      }).phase
    ).toBe("done")

    expect(
      deriveRefreshPhase({
        nowMs: 2500,
        refreshing: false,
        autoEnabled: true,
        intervalMs: 5000,
        anchorMs: 1000,
        completedAtMs: 1000,
      }).phase
    ).toBe("waiting")

    expect(
      deriveRefreshPhase({
        nowMs: 7000,
        refreshing: false,
        autoEnabled: true,
        intervalMs: 5000,
        anchorMs: 1000,
        completedAtMs: 1000,
      }).phase
    ).toBe("due")
  })
})

describe("RefreshButton", () => {
  it("手动模式下不显示状态槽，点击触发 onRefresh", () => {
    const onRefresh = vi.fn()
    render(<RefreshButton onRefresh={onRefresh} />)

    const button = screen.getByRole("button", { name: "刷新" })
    expect(document.querySelector('[data-slot="refresh-status"]')).toBeNull()

    fireEvent.click(button)
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })

  it("自动模式下完整展示等待表盘 → 刷新中 → 已更新 → 回到等待 → 待刷新", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-19T12:00:00.000Z"))
    const start = Date.now()

    const { rerender } = render(
      <RefreshButton
        label="立即刷新"
        onRefresh={() => {}}
        autoRefreshIntervalMs={5000}
        lastUpdatedAt={start}
      />
    )

    // 初始加载已有时间时直接进入等待表盘（不误闪「已更新」）
    expect(screen.getByText("5s后")).toBeTruthy()
    expect(document.querySelector("svg.lucide-refresh-cw")).toBeTruthy()

    act(() => {
      vi.advanceTimersByTime(2200)
    })
    expect(screen.getByText("3s后")).toBeTruthy()

    // 进入刷新中
    rerender(
      <RefreshButton
        label="立即刷新"
        onRefresh={() => {}}
        autoRefreshIntervalMs={5000}
        lastUpdatedAt={start}
        refreshing
      />
    )
    expect(screen.getByText("刷新中")).toBeTruthy()

    // 刷新成功，lastUpdatedAt 前进 → 短暂显示「已更新」
    const updated = Date.now()
    rerender(
      <RefreshButton
        label="立即刷新"
        onRefresh={() => {}}
        autoRefreshIntervalMs={5000}
        lastUpdatedAt={updated}
        refreshing={false}
      />
    )
    expect(screen.getByText("已更新")).toBeTruthy()
    expect(document.querySelector("svg.lucide-check")).toBeTruthy()

    // 超过完成闪烁时间 → 切回倒计时
    act(() => {
      vi.advanceTimersByTime(900)
    })
    expect(screen.getByText("5s后")).toBeTruthy()

    // 走完周期但新请求还没发出 → 显示「待刷新」，不卡在 0s
    act(() => {
      vi.advanceTimersByTime(4500)
    })
    expect(screen.getByText("待刷新")).toBeTruthy()
    expect(screen.queryByText("0s后")).toBeNull()
  })

  it("首次加载完成前（lastUpdatedAt=0）或暂停时不显示状态槽", () => {
    vi.useFakeTimers()
    const now = Date.now()

    const { rerender } = render(
      <RefreshButton
        onRefresh={() => {}}
        autoRefreshIntervalMs={5000}
        lastUpdatedAt={0}
      />
    )
    expect(document.querySelector('[data-slot="refresh-status"]')).toBeNull()

    rerender(
      <RefreshButton
        onRefresh={() => {}}
        autoRefreshIntervalMs={5000}
        lastUpdatedAt={now}
        paused
      />
    )
    expect(document.querySelector('[data-slot="refresh-status"]')).toBeNull()
  })
})
