// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { AppSidebar } from "@web/components/app-sidebar"
import { SidebarProvider } from "@web/components/ui/sidebar"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

describe("AppSidebar", () => {
  beforeEach(() => {
    window.localStorage.clear()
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

  it("支持分组展示、顶部搜索命中高亮与关闭按钮", () => {
    const onSelect = vi.fn()
    const onWidthChange = vi.fn()

    render(
      <SidebarProvider>
        <AppSidebar
          active="overview"
          onSelect={onSelect}
          widthPx={256}
          onWidthChange={onWidthChange}
        />
      </SidebarProvider>
    )

    // 分组标题存在
    expect(screen.getByText("常用")).toBeTruthy()
    expect(screen.getByText("媒体库")).toBeTruthy()
    expect(screen.getByText("图片相册")).toBeTruthy()
    expect(screen.getByText("视频库")).toBeTruthy()
    expect(screen.getByText("音乐播放器")).toBeTruthy()

    // 搜索过滤与命中高亮（<mark>）
    const searchInput = screen.getByPlaceholderText("搜索功能…")
    fireEvent.change(searchInput, { target: { value: "相册" } })

    const marks = document.querySelectorAll("mark")
    expect(marks.length).toBeGreaterThan(0)
    expect(marks[0]?.textContent).toBe("相册")
    expect(screen.queryByText("FRP 内网穿透")).toBeNull()

    // 点选命中项触发回调
    fireEvent.click(screen.getByRole("button", { name: /图片相册/ }))
    expect(onSelect).toHaveBeenCalledWith("photos")

    // 清空搜索恢复展示（常用与分组标题可见），关闭按钮可点击
    fireEvent.click(screen.getByRole("button", { name: "清空搜索" }))
    expect(screen.getByText("文件管理")).toBeTruthy()
    expect(screen.getByText("网络与服务")).toBeTruthy()
    expect(screen.getByRole("button", { name: "关闭侧边栏" })).toBeTruthy()
  })

  it("按 enabledFeatures 过滤未启用功能并隐藏空分组", () => {
    render(
      <SidebarProvider>
        <AppSidebar
          active="overview"
          onSelect={vi.fn()}
          widthPx={256}
          onWidthChange={vi.fn()}
          enabledFeatures={new Set(["overview", "files", "flclash", "hosts"])}
        />
      </SidebarProvider>
    )

    expect(screen.getByText("概览")).toBeTruthy()
    expect(screen.getByText("文件管理")).toBeTruthy()
    expect(screen.getByText("网络与服务")).toBeTruthy()
    fireEvent.click(screen.getByText("网络与服务"))
    expect(screen.getByText("FlClash / Mihomo")).toBeTruthy()
    expect(screen.getByText("系统与运维")).toBeTruthy()
    fireEvent.click(screen.getByText("系统与运维"))
    expect(screen.getByText("主机设置")).toBeTruthy()
    expect(screen.queryByText("权限矩阵")).toBeNull()
    expect(screen.queryByText("Docker")).toBeNull()
    // 媒体库与 AI 与模型全组被禁用时，分组标题也不再展示
    expect(screen.queryByText("媒体库")).toBeNull()
    expect(screen.queryByText("AI 与模型")).toBeNull()
  })
})
