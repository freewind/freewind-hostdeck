// @vitest-environment jsdom

import type { FlClashProxiesResponse } from "@shared/api-contract"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ProxyGroups } from "./ProxyGroups"

const { testFlClashProxyDelayMock, unpinFlClashProxyMock } = vi.hoisted(() => ({
  testFlClashProxyDelayMock: vi.fn(),
  unpinFlClashProxyMock: vi.fn(),
}))

vi.mock("@shared/client-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/client-api")>()
  return {
    ...actual,
    selectFlClashProxy: vi.fn(),
    unpinFlClashProxy: unpinFlClashProxyMock,
    testFlClashProxyDelay: testFlClashProxyDelayMock,
  }
})

const sampleProxies: FlClashProxiesResponse = {
  sampledAt: 1700000000000,
  availability: { state: "available", message: null },
  proxies: [
    {
      name: "PROXY",
      type: "Selector",
      providerName: null,
      alive: true,
      selected: "AUTO",
      fixed: null,
      members: ["AUTO", "HK-01"],
      delays: [],
    },
    {
      name: "AUTO",
      type: "URLTest",
      providerName: null,
      alive: true,
      selected: "HK-01",
      fixed: null,
      members: ["HK-01", "JP-01"],
      delays: [],
    },
    {
      name: "HK-01",
      type: "Shadowsocks",
      providerName: "Capybara",
      alive: true,
      selected: null,
      fixed: null,
      members: [],
      delays: [],
    },
    {
      name: "JP-01",
      type: "Shadowsocks",
      providerName: null,
      alive: true,
      selected: null,
      fixed: null,
      members: [],
      delays: [],
    },
  ],
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const renderWithClient = (ui: React.ReactElement) => {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}

describe("ProxyGroups", () => {
  it("点击右上角「全部测速」后依次测速所有代理组，并回填各节点与当前选中速度", async () => {
    testFlClashProxyDelayMock
      .mockResolvedValueOnce({
        name: "AUTO",
        isGroup: true,
        delay: 42,
        delays: {
          "HK-01": 42,
          "JP-01": 118,
        },
        message: "「AUTO」测速完成：2 个可用，最低 42 ms",
      })
      .mockResolvedValueOnce({
        name: "PROXY",
        isGroup: true,
        delay: 42,
        delays: {
          AUTO: 42,
          "HK-01": 42,
        },
        message: "「PROXY」测速完成：2 个可用，最低 42 ms",
      })

    renderWithClient(
      <ProxyGroups
        proxies={sampleProxies}
        isError={false}
        controllerAvailable
      />
    )

    expect(screen.queryByRole("button", { name: /整组测速/ })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "全部测速" }))

    await waitFor(() => {
      expect(testFlClashProxyDelayMock).toHaveBeenCalledTimes(2)
      expect(testFlClashProxyDelayMock).toHaveBeenNthCalledWith(1, {
        name: "AUTO",
        isGroup: true,
      })
      expect(testFlClashProxyDelayMock).toHaveBeenNthCalledWith(2, {
        name: "PROXY",
        isGroup: true,
      })
    })

    await waitFor(() => {
      expect(screen.getAllByText("42 ms")).toHaveLength(5)
    })
    expect(screen.getByText("118 ms")).toBeTruthy()
  })

  it("单节点测速时透传 providerName 直达对应的 provider healthcheck 路径", async () => {
    testFlClashProxyDelayMock.mockResolvedValueOnce({
      name: "HK-01",
      isGroup: false,
      delay: 35,
      message: "「HK-01」延迟 35 ms",
    })

    renderWithClient(
      <ProxyGroups
        proxies={sampleProxies}
        isError={false}
        controllerAvailable
      />
    )

    fireEvent.click(screen.getByText("HK-01 · 当前"))

    await waitFor(() => {
      expect(testFlClashProxyDelayMock).toHaveBeenCalledWith({
        name: "HK-01",
        isGroup: false,
        providerName: "Capybara",
      })
    })
  })

  it("每个代理组渲染为独立的 Card 卡片，头部展示元信息、内容区直接展示节点列表", () => {
    const { container } = renderWithClient(
      <ProxyGroups
        proxies={sampleProxies}
        isError={false}
        controllerAvailable
      />
    )

    expect(container.querySelector("table")).toBeNull()
    expect(screen.getByText("JP-01").closest("[data-slot='card']")).toBeTruthy()
    expect(screen.getAllByText("2 项")).toHaveLength(2)
  })

  it("自动组固定节点时仅显示 Pin 图标，点击即可取消固定", async () => {
    unpinFlClashProxyMock.mockResolvedValueOnce({
      message: "已取消固定「AUTO」",
    })
    const pinnedProxies: FlClashProxiesResponse = {
      ...sampleProxies,
      proxies: sampleProxies.proxies.map((proxy) =>
        proxy.name === "AUTO" ? { ...proxy, fixed: "HK-01" } : proxy
      ),
    }

    renderWithClient(
      <ProxyGroups
        proxies={pinnedProxies}
        isError={false}
        controllerAvailable
      />
    )

    expect(screen.queryByText("已固定")).toBeNull()
    expect(screen.queryByRole("button", { name: "取消固定" })).toBeNull()

    const unpinButton = screen.getByRole("button", { name: "取消固定「AUTO」" })
    fireEvent.click(unpinButton)

    await waitFor(() => {
      expect(unpinFlClashProxyMock).toHaveBeenCalledWith("AUTO")
    })
  })
})
