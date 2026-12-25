// @vitest-environment jsdom
import type { HostsOverviewResponse } from "@shared/api-contract"
import { discoverLanHosts } from "@shared/client-api"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { HostFeatureErrorBoundary } from "./HostFeatureErrorBoundary"
import { HostSettingsPage } from "./HostSettingsPage"
import { HostTabsBar } from "./HostTabsBar"

const sampleOverview: HostsOverviewResponse = {
  local: {
    id: "local",
    instanceId: "inst-local",
    displayName: "MacBook-Pro",
    listenHost: "0.0.0.0",
    port: 51510,
    primaryIp: "192.168.1.59",
    expiresAt: null,
    icon: null,
    iconColor: null,
    networkKind: null,
    interfaces: [
      { interfaceName: "en1", address: "192.168.1.59", recommended: true },
      { interfaceName: "en0", address: "10.0.0.12", recommended: false },
    ],
  },
  hosts: [
    {
      id: "host-mini",
      name: "客厅 Mac mini",
      host: "192.168.1.80",
      port: 51510,
      source: "manual",
      instanceId: null,
      enabled: true,
      position: 0,
      createdAt: 1000,
      updatedAt: 1000,
      expiresAt: null,
      icon: null,
      iconColor: null,
      networkKind: null,
    },
    {
      id: "host-hidden",
      name: "已隐藏主机",
      host: "192.168.1.81",
      port: 51510,
      source: "manual",
      instanceId: null,
      enabled: false,
      position: 1,
      createdAt: 1000,
      updatedAt: 1000,
      expiresAt: null,
      icon: null,
      iconColor: null,
      networkKind: null,
    },
  ],
  hostOrder: [],
  discovered: [],
  scannedSubnets: [],
  lastScannedAt: null,
}

const scannedResult = [
  {
    instanceId: "inst-linux",
    name: "Ubuntu-Server",
    ip: "192.168.1.88",
    port: 51510,
    platform: "linux",
    alreadyAddedHostId: null,
    lastSeenAt: 1000,
  },
]

vi.mock("@shared/client-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/client-api")>()
  return {
    ...actual,
    fetchHosts: vi.fn(async () => sampleOverview),
    discoverLanHosts: vi.fn(async () => ({
      discovered: scannedResult,
      scannedSubnets: ["192.168.1.0/24"],
      scannedAt: 2000,
    })),
  }
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe("Hosts UI components", () => {
  it("HostTabsBar 下拉列表默认显示本机标记、向下完整展开并支持切换", async () => {
    const user = userEvent.setup()
    const onSelectHost = vi.fn()
    const onOpenHostSettings = vi.fn()
    render(
      <HostTabsBar
        overview={sampleOverview}
        activeHostId="local"
        inHostSettings={false}
        onSelectHost={onSelectHost}
        onOpenHostSettings={onOpenHostSettings}
      />
    )

    const trigger = screen.getByRole("combobox", { name: "切换主机" })
    expect(trigger.textContent).toContain("MacBook-Pro（本机）")
    expect(screen.queryByText("已隐藏主机")).toBeNull()

    await user.click(trigger)
    const listbox = await screen.findByRole("listbox")
    const popup = listbox.closest("[data-slot='select-content']")
    expect(popup?.getAttribute("data-side")).toBe("bottom")
    const option = await screen.findByRole("option", { name: /客厅 Mac mini/ })
    expect(option.textContent).not.toContain("（本机）")
    await user.click(option)
    expect(onSelectHost).toHaveBeenCalledWith("host-mini")

    await user.click(screen.getByRole("button", { name: /主机/ }))
    expect(onOpenHostSettings).toHaveBeenCalled()
  })

  it("HostTabsBar 下拉列表遵循 hostOrder（含本机位置）", async () => {
    const user = userEvent.setup()
    const reordered: HostsOverviewResponse = {
      ...sampleOverview,
      hostOrder: ["192.168.1.80:51510", "inst-local"],
    }
    render(
      <HostTabsBar
        overview={reordered}
        activeHostId="local"
        inHostSettings={false}
        onSelectHost={vi.fn()}
        onOpenHostSettings={vi.fn()}
      />
    )
    await user.click(screen.getByRole("combobox", { name: "切换主机" }))
    const options = await screen.findAllByRole("option")
    expect(options.map((el) => el.textContent?.trim())).toEqual([
      "全局",
      "客厅 Mac mini",
      "MacBook-Pro（本机）",
    ])
  })

  it("HostFeatureErrorBoundary 捕获远程功能页面异常并允许重试与跳转主机设置", () => {
    const onOpenHostSettings = vi.fn()
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    const BrokenFeature = () => {
      throw new Error("目标电脑未安装 FlClash")
    }

    render(
      <HostFeatureErrorBoundary
        hostLabel="Ubuntu-Server"
        featureLabel="FlClash"
        onOpenHostSettings={onOpenHostSettings}
      >
        <BrokenFeature />
      </HostFeatureErrorBoundary>
    )

    expect(screen.getByText("目标电脑未安装 FlClash")).toBeTruthy()
    expect(
      screen.getByText("「Ubuntu-Server」上的「FlClash」出现错误")
    ).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: /主机设置/ }))
    expect(onOpenHostSettings).toHaveBeenCalled()
    spy.mockRestore()
  })

  it("HostSettingsPage 默认不自动扫描，点击「扫描局域网」后展示结果并支持预填添加", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    render(
      <QueryClientProvider client={client}>
        <HostSettingsPage onSelectHost={() => {}} />
      </QueryClientProvider>
    )

    expect(
      await screen.findByText("局域网 IP：192.168.1.59:51510")
    ).toBeTruthy()
    fireEvent.click(screen.getByRole("tab", { name: "局域网" }))
    expect(await screen.findByText("尚未扫描局域网")).toBeTruthy()
    expect(discoverLanHosts).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole("button", { name: /扫描局域网/ }))
    expect(await screen.findByText("扫描地址：192.168.1.88:51510")).toBeTruthy()
    expect(discoverLanHosts).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole("button", { name: /添加连接/ }))
    const ipInput = screen.getByLabelText("IP 或主机名") as HTMLInputElement
    const portInput = screen.getByLabelText("端口") as HTMLInputElement
    expect(ipInput.value).toBe("192.168.1.88")
    expect(portInput.value).toBe("51510")
  })
})
