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
  it("正确计算已过毫秒、剩余毫秒、向上取整秒数与填充进度比例", () => {
    expect(computeRefreshCountdown(1000, 1000, 5000)).toEqual({
      elapsedMs: 0,
      remainingMs: 5000,
      remainingSeconds: 5,
      progress: 0,
    })
    expect(computeRefreshCountdown(3500, 1000, 5000)).toEqual({
      elapsedMs: 2500,
      remainingMs: 2500,
      remainingSeconds: 3,
      progress: 0.5,
    })
    expect(computeRefreshCountdown(8000, 1000, 5000)).toEqual({
      elapsedMs: 7000,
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
  it("手动模式下保持简洁文案，点击触发 onRefresh", () => {
    const onRefresh = vi.fn()
    render(<RefreshButton onRefresh={onRefresh} />)

    const button = screen.getByRole("button", { name: "刷新" })
    expect(button.getAttribute("data-phase")).toBe("manual")

    fireEvent.click(button)
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })

  it("自动模式下单文案平滑切换：等待倒计时 → 刷新中 → 已更新 → 回到等待 → 待刷新", () => {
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

    // 已有时间戳直接进入等待态（不误闪「已更新」）
    expect(screen.getByText("5s 后")).toBeTruthy()
    expect(document.querySelector(".animate-refresh-ring")).toBeTruthy()
    expect(document.querySelector("svg.lucide-refresh-cw")).toBeNull()

    act(() => {
      vi.advanceTimersByTime(2200)
    })
    expect(screen.getByText("3s 后")).toBeTruthy()

    // 进入刷新中（单一清晰状态，不与「立即刷新」并列）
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
    expect(screen.queryByText("立即刷新")).toBeNull()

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
    expect(screen.getByText("5s 后")).toBeTruthy()

    // 走完周期但新请求还没发出 → 显示「待刷新」，不卡在 0s
    act(() => {
      vi.advanceTimersByTime(4500)
    })
    expect(screen.getByText("待刷新")).toBeTruthy()
  })

  it("首次加载完成前（lastUpdatedAt=0）或暂停时回到普通按钮文案", () => {
    vi.useFakeTimers()
    const now = Date.now()

    const { rerender } = render(
      <RefreshButton
        label="立即刷新"
        onRefresh={() => {}}
        autoRefreshIntervalMs={5000}
        lastUpdatedAt={0}
      />
    )
    expect(screen.getByText("立即刷新")).toBeTruthy()

    rerender(
      <RefreshButton
        label="立即刷新"
        onRefresh={() => {}}
        autoRefreshIntervalMs={5000}
        lastUpdatedAt={now}
        paused
      />
    )
    expect(screen.getByText("立即刷新")).toBeTruthy()
  })
})

describe("RefreshButton 合体模式", () => {
  it("运行中：点左刷新、点右暂停互不干扰", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-19T12:00:00.000Z"))
    const start = Date.now()
    const onRefresh = vi.fn()
    const onTogglePaused = vi.fn()

    const { rerender } = render(
      <RefreshButton
        onRefresh={onRefresh}
        autoRefreshIntervalMs={5000}
        lastUpdatedAt={start}
        onTogglePaused={onTogglePaused}
      />
    )

    const refreshButton = screen.getByRole("button", {
      name: "立即刷新（5 秒后自动刷新）",
    })
    const pauseButton = screen.getByRole("button", { name: "暂停自动刷新" })
    expect(refreshButton.getAttribute("data-phase")).toBe("waiting")
    expect(pauseButton.getAttribute("aria-pressed")).toBe("false")
    expect(document.querySelector("svg.lucide-pause")).toBeTruthy()

    fireEvent.click(refreshButton)
    expect(onRefresh).toHaveBeenCalledTimes(1)
    expect(onTogglePaused).not.toHaveBeenCalled()

    fireEvent.click(pauseButton)
    expect(onTogglePaused).toHaveBeenCalledTimes(1)
    expect(onRefresh).toHaveBeenCalledTimes(1)

    // 刷新中重复点左不会叠发请求
    rerender(
      <RefreshButton
        onRefresh={onRefresh}
        autoRefreshIntervalMs={5000}
        lastUpdatedAt={start}
        paused={false}
        refreshing
        onTogglePaused={onTogglePaused}
      />
    )
    expect(screen.getByText("刷新中")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "刷新中" }))
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })

  it("已暂停：显示刷新 + Play，仍可手刷并能继续自动刷新", () => {
    const onRefresh = vi.fn()
    const onTogglePaused = vi.fn()
    render(
      <RefreshButton
        onRefresh={onRefresh}
        autoRefreshIntervalMs={5000}
        paused
        onTogglePaused={onTogglePaused}
      />
    )

    const refreshButton = screen.getByRole("button", { name: "刷新" })
    const resumeButton = screen.getByRole("button", { name: "继续自动刷新" })
    expect(refreshButton.getAttribute("data-phase")).toBe("manual")
    expect(resumeButton.getAttribute("aria-pressed")).toBe("true")
    expect(document.querySelector("svg.lucide-play")).toBeTruthy()
    expect(document.querySelector("svg.lucide-pause")).toBeNull()

    fireEvent.click(refreshButton)
    expect(onRefresh).toHaveBeenCalledTimes(1)
    fireEvent.click(resumeButton)
    expect(onTogglePaused).toHaveBeenCalledTimes(1)
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })

  it("未传 onTogglePaused 时保持单按钮", () => {
    render(
      <RefreshButton
        onRefresh={() => {}}
        autoRefreshIntervalMs={5000}
        lastUpdatedAt={Date.now()}
      />
    )

    expect(document.querySelector('[data-slot="button-group"]')).toBeNull()
    expect(screen.getAllByRole("button")).toHaveLength(1)
    expect(screen.queryByRole("button", { name: "暂停自动刷新" })).toBeNull()
    expect(screen.queryByRole("button", { name: "继续自动刷新" })).toBeNull()
  })
})
