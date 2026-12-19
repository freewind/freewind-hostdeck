// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { computeRefreshCountdown, RefreshButton } from "./RefreshButton"

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe("computeRefreshCountdown", () => {
  it("正确计算剩余毫秒、向上取整秒数与进度比例", () => {
    expect(computeRefreshCountdown(1000, 1000, 5000)).toEqual({
      remainingMs: 5000,
      remainingSeconds: 5,
      progress: 1,
    })
    expect(computeRefreshCountdown(3500, 1000, 5000)).toEqual({
      remainingMs: 2500,
      remainingSeconds: 3,
      progress: 0.5,
    })
    expect(computeRefreshCountdown(8000, 1000, 5000)).toEqual({
      remainingMs: 0,
      remainingSeconds: 0,
      progress: 0,
    })
  })
})

describe("RefreshButton", () => {
  it("手动模式下不显示倒计时，点击触发 onRefresh", () => {
    const onRefresh = vi.fn()
    render(<RefreshButton onRefresh={onRefresh} />)

    const button = screen.getByRole("button", { name: "刷新" })
    expect(screen.queryByText(/^\d+s$/)).toBeNull()

    fireEvent.click(button)
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })

  it("自动模式下显示进度圈和读秒，并随时间倒数", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-19T12:00:00.000Z"))
    const now = Date.now()
    const onRefresh = vi.fn()

    render(
      <RefreshButton
        onRefresh={onRefresh}
        autoRefreshIntervalMs={5000}
        lastUpdatedAt={now}
      />
    )

    expect(screen.getByText("5s")).toBeTruthy()
    expect(document.querySelector("svg circle")).toBeTruthy()

    act(() => {
      vi.advanceTimersByTime(2200)
    })
    expect(screen.getByText("3s")).toBeTruthy()

    act(() => {
      vi.advanceTimersByTime(2800)
    })
    expect(screen.getByText("0s")).toBeTruthy()
  })

  it("暂停或刷新中时隐藏倒计时读秒", () => {
    vi.useFakeTimers()
    const now = Date.now()

    const { rerender } = render(
      <RefreshButton
        onRefresh={() => {}}
        autoRefreshIntervalMs={5000}
        lastUpdatedAt={now}
        paused
      />
    )
    expect(screen.queryByText(/^\d+s$/)).toBeNull()

    rerender(
      <RefreshButton
        onRefresh={() => {}}
        autoRefreshIntervalMs={5000}
        lastUpdatedAt={now}
        refreshing
      />
    )
    expect(screen.queryByText(/^\d+s$/)).toBeNull()
    expect(
      screen.getByRole("button", { name: "刷新" }).getAttribute("aria-busy")
    ).toBe("true")
  })
})
