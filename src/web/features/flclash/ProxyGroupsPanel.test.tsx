// @vitest-environment jsdom
import type { FlClashBuilderOverview } from "@shared/api-contract"
import { deleteFlClashProxyGroup } from "@shared/client-api"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ProxyGroupsPanel } from "./ProxyGroupsPanel"

const sampleOverview: FlClashBuilderOverview = {
  clientKind: "mihomo",
  configPath: "/home/freewind/.config/mihomo/config.yaml",
  writable: true,
  activeProfileId: "runtime-default",
  lastAppliedAt: null,
  lastBackupPath: null,
  subscriptions: [
    {
      id: "Kitty Network",
      url: "https://example.com/sub.yaml",
      interval: 3600,
      healthCheckEnabled: true,
      healthCheckUrl: "https://www.gstatic.com/generate_204",
      healthCheckInterval: 300,
      filter: "",
      excludeFilter: "",
      filePath: "/tmp/sub.yaml",
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
    },
  ],
  proxyGroups: [
    {
      name: "自动选择",
      type: "url-test",
      use: ["Kitty Network"],
      proxies: [],
      filter: "HK|SG",
      excludeFilter: "",
      url: "https://www.gstatic.com/generate_204",
      interval: 300,
      tolerance: 50,
      lazy: false,
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
    },
  ],
  ruleSets: [],
  profiles: [],
}

let currentOverview: FlClashBuilderOverview = sampleOverview

vi.mock("@shared/client-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/client-api")>()
  return {
    ...actual,
    fetchFlClashBuilder: vi.fn(async () => currentOverview),
    deleteFlClashProxyGroup: vi.fn(async () => ({ message: "已删除代理组" })),
  }
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  currentOverview = sampleOverview
})

const renderWithClient = (ui: React.ReactElement) => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}

describe("ProxyGroupsPanel", () => {
  it("读取并展示已有代理组，且支持打开新增弹窗与删除确认", async () => {
    const user = userEvent.setup()
    renderWithClient(<ProxyGroupsPanel />)

    await screen.findByText("自动选择")
    expect(screen.getByText("url-test")).toBeTruthy()
    expect(screen.getByText("Kitty Network")).toBeTruthy()

    await user.click(screen.getByRole("button", { name: /新增代理组/ }))
    await screen.findByText("新增自定义代理组")
    await user.keyboard("{Escape}")

    await user.click(
      screen.getByRole("button", { name: "删除代理组 自动选择" })
    )
    await screen.findByText(/删除代理组「自动选择」？/)
    await user.click(screen.getByRole("button", { name: "确认删除代理组" }))

    await waitFor(() => {
      expect(vi.mocked(deleteFlClashProxyGroup)).toHaveBeenCalledWith(
        "自动选择"
      )
    })
  })
})
