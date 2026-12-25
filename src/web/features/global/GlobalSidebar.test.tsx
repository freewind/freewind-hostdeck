// @vitest-environment jsdom

import { SidebarProvider } from "@freewind-ui/primitives/sidebar"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { GlobalSidebar } from "@web/features/global/GlobalSidebar"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

describe("GlobalSidebar", () => {
  beforeEach(() => {
    window.localStorage.clear()
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    })
  })

  afterEach(() => {
    cleanup()
  })

  it("支持搜索过滤、命中高亮、清空恢复与无结果提示", () => {
    const onSelect = vi.fn()

    render(
      <SidebarProvider>
        <GlobalSidebar active="overview" onSelect={onSelect} />
      </SidebarProvider>
    )

    expect(screen.getByText("全局视角")).toBeTruthy()
    expect(screen.getByText("主机总览")).toBeTruthy()
    expect(screen.getByText("网络拓扑")).toBeTruthy()

    const searchInput = screen.getByPlaceholderText("搜索页面…")
    fireEvent.change(searchInput, { target: { value: "矩阵" } })

    const marks = document.querySelectorAll("mark")
    expect(marks.length).toBe(3)
    expect(screen.getByText(/服务/)).toBeTruthy()
    expect(screen.getByText(/端口/)).toBeTruthy()
    expect(screen.getByText(/功能/)).toBeTruthy()
    expect(screen.queryByText("主机总览")).toBeNull()

    fireEvent.click(screen.getByRole("button", { name: /端口矩阵/ }))
    expect(onSelect).toHaveBeenCalledWith("ports")

    // 无匹配项时显示空状态并隐藏分组标题
    fireEvent.change(searchInput, { target: { value: "不存在的页面" } })
    expect(screen.queryByText("全局视角")).toBeNull()
    expect(screen.getByText("未找到匹配「不存在的页面」的页面")).toBeTruthy()

    // 关键词匹配（key / 拼音）
    fireEvent.change(searchInput, { target: { value: "topo" } })
    expect(screen.getByRole("button", { name: /网络拓扑/ })).toBeTruthy()

    // 清空恢复完整列表
    fireEvent.click(screen.getByRole("button", { name: "清空搜索" }))
    expect(screen.getByText("全局视角")).toBeTruthy()
    expect(screen.getByText("主机总览")).toBeTruthy()
  })
})
