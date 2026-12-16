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

const { testFlClashProxyDelayMock } = vi.hoisted(() => ({
  testFlClashProxyDelayMock: vi.fn(),
}))

vi.mock("@shared/client-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/client-api")>()
  return {
    ...actual,
    selectFlClashProxy: vi.fn(),
    unpinFlClashProxy: vi.fn(),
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
      alive: true,
      selected: "AUTO",
      fixed: null,
      members: ["AUTO", "HK-01"],
      delays: [],
    },
    {
      name: "AUTO",
      type: "URLTest",
      alive: true,
      selected: "HK-01",
      fixed: null,
      members: ["HK-01", "JP-01"],
      delays: [],
    },
    {
      name: "HK-01",
      type: "Shadowsocks",
      alive: true,
      selected: null,
      fixed: null,
      members: [],
      delays: [],
    },
    {
      name: "JP-01",
      type: "Shadowsocks",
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
  it("整组测速后展示各节点延迟，并在左侧当前选中列标注嵌套与当前节点速度", async () => {
    testFlClashProxyDelayMock.mockResolvedValueOnce({
      name: "AUTO",
      isGroup: true,
      delay: 42,
      delays: {
        "HK-01": 42,
        "JP-01": 118,
      },
      message: "「AUTO」测速完成：2 个可用，最低 42 ms",
    })

    renderWithClient(
      <ProxyGroups
        proxies={sampleProxies}
        isError={false}
        controllerAvailable
      />
    )

    fireEvent.click(screen.getByRole("button", { name: "测速「AUTO」" }))

    await waitFor(() => {
      expect(testFlClashProxyDelayMock).toHaveBeenCalledWith({
        name: "AUTO",
        isGroup: true,
      })
    })

    expect(await screen.findByText("42ms")).toBeTruthy()
    expect(screen.getByText("118ms")).toBeTruthy()
    expect(screen.getAllByText("42 ms")).toHaveLength(2)
  })
})
