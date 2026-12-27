// @vitest-environment jsdom

import { SidebarInset, SidebarProvider } from "@freewind-ui/primitives/sidebar"
import { FEATURE_KEYS } from "@shared/features"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { AppSidebar } from "@web/components/custom/app-sidebar/AppSidebar"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

describe("AppSidebar", () => {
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

  it("按三组展示：常用常驻不可折叠、不常用默认折叠、支持搜索高亮", () => {
    const onSelect = vi.fn()

    render(
      <SidebarProvider>
        <AppSidebar active="overview" onSelect={onSelect} />
      </SidebarProvider>
    )

    // 常用组常驻展开且没有折叠按钮
    expect(screen.getByText("常用")).toBeTruthy()
    expect(screen.getByText("媒体库")).toBeTruthy()
    expect(screen.queryByRole("button", { name: /^常用/ })).toBeNull()
    // 原来细分的分组已移除
    expect(screen.queryByText("AI 与模型")).toBeNull()
    expect(screen.queryByText("网络与服务")).toBeNull()
    expect(screen.queryByText("系统与运维")).toBeNull()
    // 不常用组默认折叠
    expect(screen.getByRole("button", { name: /^不常用（/ })).toBeTruthy()

    // 搜索过滤与命中高亮（<mark>）
    const searchInput = screen.getByPlaceholderText("搜索功能…")
    fireEvent.change(searchInput, { target: { value: "媒体" } })

    const marks = document.querySelectorAll("mark")
    expect(marks.length).toBeGreaterThan(0)
    expect(marks[0]?.textContent).toBe("媒体")
    expect(screen.queryByText("FRP 内网穿透")).toBeNull()

    fireEvent.click(screen.getByRole("button", { name: /媒体库/ }))
    expect(onSelect).toHaveBeenCalledWith("media")

    fireEvent.click(screen.getByRole("button", { name: "清空搜索" }))
    expect(screen.getByText("文件管理")).toBeTruthy()
  })

  it("不再提供独立的磁盘管理入口，搜索「磁盘」命中文件管理", () => {
    expect(FEATURE_KEYS).not.toContain("disks")
    const onSelect = vi.fn()

    render(
      <SidebarProvider>
        <AppSidebar active="overview" onSelect={onSelect} />
      </SidebarProvider>
    )

    const searchInput = screen.getByPlaceholderText("搜索功能…")
    fireEvent.change(searchInput, { target: { value: "磁盘" } })

    expect(screen.queryByText("磁盘管理")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "文件管理" }))
    expect(onSelect).toHaveBeenCalledWith("files")
  })

  it("按全局 menuLayout 排序，且不论常用还是不常用，未启用功能自动落入底部「不可用」组但仍可点击打开", () => {
    const onSelect = vi.fn()

    render(
      <SidebarProvider>
        <AppSidebar
          active="overview"
          onSelect={onSelect}
          enabledFeatures={new Set(["overview", "files", "flclash", "hosts"])}
          menuLayout={{
            pinned: ["overview", "media", "files"],
            other: ["flclash", "hosts", "docker"],
            updatedAt: 1000,
          }}
        />
      </SidebarProvider>
    )

    // 常用组仅留可用的概览与文件管理
    expect(screen.getByText("概览")).toBeTruthy()
    expect(screen.getByText("文件管理")).toBeTruthy()
    expect(screen.queryByText("媒体库")).toBeNull()

    // 展开不常用组
    fireEvent.click(screen.getByRole("button", { name: /^不常用（2）/ }))
    expect(screen.getByText("Mihomo/FLClash")).toBeTruthy()
    expect(screen.getByText("主机设置")).toBeTruthy()

    // 原先放在常用的媒体库与不常用的 Docker 都自动落到「不可用」组，且仍可点击打开
    const unavailableBtn = screen.getByRole("button", { name: /^不可用（/ })
    fireEvent.click(unavailableBtn)
    const mediaBtn = screen.getByRole("button", { name: "媒体库" })
    const dockerBtn = screen.getByRole("button", { name: "Docker" })
    expect(mediaBtn.hasAttribute("disabled")).toBe(false)
    expect(dockerBtn.hasAttribute("disabled")).toBe(false)
    fireEvent.click(mediaBtn)
    fireEvent.click(dockerBtn)
    expect(onSelect).toHaveBeenCalledWith("media")
    expect(onSelect).toHaveBeenCalledWith("docker")
  })

  it("直接使用 UI Library 原生 Sidebar 与 SidebarInset，并支持 ResizeHandle 调宽", () => {
    render(
      <SidebarProvider defaultOpen>
        <AppSidebar active="overview" onSelect={vi.fn()} />
        <SidebarInset>
          <div>主内容</div>
        </SidebarInset>
      </SidebarProvider>
    )

    expect(document.querySelector('[data-slot="sidebar"]')).toBeTruthy()
    expect(document.querySelector('[data-slot="sidebar-inset"]')).toBeTruthy()
    expect(
      screen.getByRole("separator", { name: "调整侧边栏宽度" })
    ).toBeTruthy()
    expect(
      document.querySelector('[data-slot="resizable-panel-group"]')
    ).toBeNull()
    expect(screen.getByText("主内容")).toBeTruthy()
  })
})
