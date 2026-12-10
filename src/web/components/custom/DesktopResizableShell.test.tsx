// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import {
  DesktopResizableShell,
  readStoredMainPercent,
  saveStoredMainPercent,
} from "@web/components/custom/DesktopResizableShell"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mockMatchMedia = (matches: boolean): void => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })
}

describe("DesktopResizableShell", () => {
  beforeEach(() => {
    window.localStorage.clear()
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  })

  afterEach(() => {
    cleanup()
  })

  it("移动端直接渲染主内容而不包裹分栏", () => {
    mockMatchMedia(false)

    render(
      <DesktopResizableShell>
        <div>主界面内容</div>
      </DesktopResizableShell>
    )

    expect(screen.getByText("主界面内容")).toBeTruthy()
    expect(
      document.querySelector('[data-slot="resizable-panel-group"]')
    ).toBeNull()
    expect(
      screen.queryByRole("separator", { name: "调整主界面宽度" })
    ).toBeNull()
  })

  it("桌面端初次挂载保持无缓存，由右栏默认 100px 占位而不提前写入 localStorage", () => {
    mockMatchMedia(true)

    render(
      <DesktopResizableShell>
        <div>主界面内容</div>
      </DesktopResizableShell>
    )

    expect(screen.getByText("主界面内容")).toBeTruthy()
    expect(
      document.querySelector('[data-slot="resizable-panel-group"]')
    ).toBeTruthy()
    const panels = document.querySelectorAll('[data-slot="resizable-panel"]')
    expect(panels).toHaveLength(2)
    expect(panels[0]?.textContent).toContain("主界面内容")
    expect(panels[1]?.textContent).toBe("")
    expect(
      screen.getByRole("separator", { name: "调整主界面宽度" })
    ).toBeTruthy()
    expect(readStoredMainPercent()).toBeUndefined()
  })

  it("读取与保存左栏百分比时自动校验并约束边界", () => {
    expect(readStoredMainPercent()).toBeUndefined()

    saveStoredMainPercent(62.34)
    expect(readStoredMainPercent()).toBe(62.3)

    saveStoredMainPercent(3)
    expect(readStoredMainPercent()).toBe(10)

    saveStoredMainPercent(150)
    expect(readStoredMainPercent()).toBe(100)

    saveStoredMainPercent(0)
    expect(readStoredMainPercent()).toBe(100)

    window.localStorage.setItem(
      "hostdeck.desktop-main-width-percent",
      "invalid"
    )
    expect(readStoredMainPercent()).toBeUndefined()
  })
})
