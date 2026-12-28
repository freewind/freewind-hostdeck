// @vitest-environment jsdom

import { SidebarInset, SidebarProvider } from "@freewind-ui/primitives/sidebar"
import { FEATURE_KEYS } from "@shared/features"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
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

  it("按最近使用与分隔线后的字母序展示，不再有常用/不常用/不可用分组，支持搜索高亮", () => {
    const onSelect = vi.fn()

    render(
      <SidebarProvider>
        <AppSidebar
          active="overview"
          onSelect={onSelect}
          menuLayout={{
            recent: ["media", "files"],
            updatedAt: 1000,
          }}
        />
      </SidebarProvider>
    )

    expect(screen.getByText("最近使用")).toBeTruthy()
    expect(screen.queryByText("常用")).toBeNull()
    expect(screen.queryByText(/^不常用/)).toBeNull()
    expect(screen.queryByText(/^不可用/)).toBeNull()

    // 中间存在分隔线
    expect(document.querySelector('[data-slot="separator"]')).toBeTruthy()

    // 最近使用顺序：媒体库 在 文件管理 之前
    const buttons = screen.getAllByRole("button")
    const mediaIdx = buttons.findIndex((b) => b.textContent?.includes("媒体库"))
    const filesIdx = buttons.findIndex((b) =>
      b.textContent?.includes("文件管理")
    )
    expect(mediaIdx).toBeGreaterThanOrEqual(0)
    expect(filesIdx).toBeGreaterThan(mediaIdx)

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

  it("最近使用项右侧提供下拉菜单可删除该项", async () => {
    const onSelect = vi.fn()
    const onRemoveRecent = vi.fn()

    render(
      <SidebarProvider>
        <AppSidebar
          active="overview"
          onSelect={onSelect}
          menuLayout={{
            recent: ["media", "files"],
            updatedAt: 1000,
          }}
          onRemoveRecent={onRemoveRecent}
        />
      </SidebarProvider>
    )

    const menuTrigger = screen.getByRole("button", { name: "媒体库操作菜单" })
    fireEvent.click(menuTrigger)

    const removeItem = await screen.findByText("从最近使用移除")
    fireEvent.click(removeItem)

    await waitFor(() => {
      expect(onRemoveRecent).toHaveBeenCalledWith("media")
    })
    expect(onSelect).not.toHaveBeenCalled()
  })

  it("按平台类型（android / host）与启用能力过滤同一份最近使用列表", () => {
    const onSelect = vi.fn()

    render(
      <SidebarProvider>
        <AppSidebar
          active="overview"
          onSelect={onSelect}
          platform="android"
          enabledFeatures={
            new Set(["overview", "files", "android", "hardware", "hosts"])
          }
          menuLayout={{
            recent: ["docker", "files", "media", "overview"],
            updatedAt: 1000,
          }}
        />
      </SidebarProvider>
    )

    // Android 平台仅展示公共/Android 支持项，不展示仅主机可用的 Docker、媒体库、Pi Agent
    expect(screen.getByText("文件管理")).toBeTruthy()
    expect(screen.getByText("概览")).toBeTruthy()
    expect(screen.getByText("Android 设备")).toBeTruthy()
    expect(screen.queryByText("Docker")).toBeNull()
    expect(screen.queryByText("媒体库")).toBeNull()
    expect(screen.queryByText("Pi Agent")).toBeNull()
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

  it("在搜索框下方与菜单上方渲染主机工具栏 toolbarSlot", () => {
    render(
      <SidebarProvider>
        <AppSidebar
          active="overview"
          onSelect={vi.fn()}
          toolbarSlot={<button type="button" aria-label="重启服务" />}
        />
      </SidebarProvider>
    )

    const header = document.querySelector('[data-slot="sidebar-header"]')
    const toolbarButton = screen.getByRole("button", { name: "重启服务" })
    const content = document.querySelector('[data-slot="sidebar-content"]')

    expect(header?.contains(toolbarButton)).toBe(false)
    expect(content?.contains(toolbarButton)).toBe(false)
    expect(
      header
        ? Boolean(
            header.compareDocumentPosition(toolbarButton) &
              Node.DOCUMENT_POSITION_FOLLOWING
          )
        : false
    ).toBe(true)
    expect(
      content
        ? Boolean(
            toolbarButton.compareDocumentPosition(content) &
              Node.DOCUMENT_POSITION_FOLLOWING
          )
        : false
    ).toBe(true)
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
