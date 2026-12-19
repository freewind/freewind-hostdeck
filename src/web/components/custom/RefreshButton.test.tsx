// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { computeRefreshCountdown, RefreshButton } from "./RefreshButton"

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

describe("RefreshButton", () => {
  it("手动模式下不显示倒计时，点击触发 onRefresh", () => {
    const onRefresh = vi.fn()
    render(<RefreshButton onRefresh={onRefresh} />)

    const button = screen.getByRole("button", { name: "刷新" })
    expect(screen.queryByText(/^\d+s后$/)).toBeNull()

    fireEvent.click(button)
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })

  it("自动模式下保留刷新图标并在右侧显示进度圈和 Ns后 读秒，到点后隐藏而不卡在 0s", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-19T12:00:00.000Z"))
    const now = Date.now()
    const onRefresh = vi.fn()

    render(
      <RefreshButton
        label="立即刷新"
        onRefresh={onRefresh}
        autoRefreshIntervalMs={5000}
        lastUpdatedAt={now}
      />
    )

    expect(screen.getByText("立即刷新")).toBeTruthy()
    expect(screen.getByText("5s后")).toBeTruthy()
    expect(document.querySelector("svg circle")).toBeTruthy()
    expect(document.querySelector("svg.lucide-refresh-cw")).toBeTruthy()

    act(() => {
      vi.advanceTimersByTime(2200)
    })
    expect(screen.getByText("3s后")).toBeTruthy()

    act(() => {
      vi.advanceTimersByTime(2800)
    })
    expect(screen.queryByText("0s后")).toBeNull()
    expect(screen.queryByText(/^\d+s后$/)).toBeNull()
  })

  it("首次加载完成前（lastUpdatedAt=0）、暂停或刷新中时不显示倒计时", () => {
    vi.useFakeTimers()
    const now = Date.now()

    const { rerender } = render(
      <RefreshButton
        onRefresh={() => {}}
        autoRefreshIntervalMs={5000}
        lastUpdatedAt={0}
      />
    )
    expect(screen.queryByText(/^\d+s后$/)).toBeNull()

    rerender(
      <RefreshButton
        onRefresh={() => {}}
        autoRefreshIntervalMs={5000}
        lastUpdatedAt={now}
        paused
      />
    )
    expect(screen.queryByText(/^\d+s后$/)).toBeNull()

    rerender(
      <RefreshButton
        onRefresh={() => {}}
        autoRefreshIntervalMs={5000}
        lastUpdatedAt={now}
        refreshing
      />
    )
    expect(screen.queryByText(/^\d+s后$/)).toBeNull()
    expect(
      screen.getByRole("button", { name: "刷新" }).getAttribute("aria-busy")
    ).toBe("true")
  })
})
