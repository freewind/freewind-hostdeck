// @vitest-environment jsdom
import type {
  FlClashProvidersResponse,
  UpdateFlClashProvidersResponse,
} from "@shared/api-contract"
import { updateFlClashProviders } from "@shared/client-api"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ProvidersPanel } from "./ProvidersPanel"

const sampleProviders: FlClashProvidersResponse = {
  dataDir: "/etc/mihomo",
  clientKind: "mihomo",
  sampledAt: 1700000000,
  providers: [
    {
      id: "Kitty",
      name: "Kitty Network",
      providerType: "http",
      updatable: true,
      url: "https://sub.example.com/kitty",
      updatedAt: 1700000000,
      inRuntimeConfig: true,
      usedByGroups: ["自动选择"],
      nodeCount: 32,
      nodes: [],
      nodesTruncated: false,
      subscriptionInfo: {
        upload: 1048576,
        download: 8803634381,
        total: 86005390218,
        expire: 1795348800,
      },
    },
    {
      id: "Backup",
      name: "Backup Sub",
      providerType: "http",
      updatable: true,
      url: "https://sub.example.com/backup",
      updatedAt: 1700000000,
      inRuntimeConfig: true,
      usedByGroups: [],
      nodeCount: 10,
      nodes: [],
      nodesTruncated: false,
      subscriptionInfo: null,
    },
    {
      id: "LocalOnly",
      name: "LocalOnly",
      providerType: "file",
      updatable: false,
      url: null,
      updatedAt: 1700000000,
      inRuntimeConfig: true,
      usedByGroups: [],
      nodeCount: 2,
      nodes: [],
      nodesTruncated: false,
      subscriptionInfo: null,
    },
  ],
}

vi.mock("@shared/client-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/client-api")>()
  return {
    ...actual,
    fetchFlClashProviders: vi.fn(async () => sampleProviders),
    updateFlClashProviders: vi.fn(
      async (): Promise<UpdateFlClashProvidersResponse> => ({
        message: "已更新订阅「Kitty Network」（共 32 个节点）",
        updatedCount: 1,
        failedCount: 0,
        results: [
          {
            id: "Kitty",
            name: "Kitty Network",
            success: true,
            nodeCount: 32,
            updatedAt: 1700000100,
            message: "共 32 个节点",
          },
        ],
      })
    ),
  }
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const renderWithClient = (ui: React.ReactElement) => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}

describe("ProvidersPanel", () => {
  it("仅为可远程更新的 HTTP 订阅显示更新按钮并支持单个更新", async () => {
    const user = userEvent.setup()
    renderWithClient(<ProvidersPanel clientKind="mihomo" controllerAvailable />)

    const kittyBtn = await screen.findByRole("button", {
      name: "更新订阅：Kitty Network",
    })
    expect(
      screen.getByRole("button", { name: "更新订阅：Backup Sub" })
    ).toBeTruthy()
    expect(
      screen.queryByRole("button", { name: "更新订阅：LocalOnly" })
    ).toBeNull()
    expect(screen.getByRole("button", { name: "更新全部订阅" })).toBeTruthy()

    await user.click(kittyBtn)
    await waitFor(() => {
      expect(updateFlClashProviders).toHaveBeenCalledWith({ id: "Kitty" })
    })
  })

  it("支持更新全部订阅并在卡片内展示失败项原因", async () => {
    const user = userEvent.setup()
    vi.mocked(updateFlClashProviders).mockResolvedValueOnce({
      message: "已更新 1 个订阅，1 个失败",
      updatedCount: 1,
      failedCount: 1,
      results: [
        {
          id: "Kitty",
          name: "Kitty Network",
          success: true,
          nodeCount: 32,
          updatedAt: 1700000200,
          message: "已更新（32 个节点）",
        },
        {
          id: "Backup",
          name: "Backup Sub",
          success: false,
          nodeCount: 10,
          updatedAt: 1700000000,
          message: "代理控制接口返回错误（HTTP 502）：upstream timeout",
        },
      ],
    })

    renderWithClient(<ProvidersPanel clientKind="mihomo" controllerAvailable />)

    const allBtn = await screen.findByRole("button", { name: "更新全部订阅" })
    await user.click(allBtn)

    await waitFor(() => {
      expect(updateFlClashProviders).toHaveBeenCalledWith({})
    })
    const alert = await screen.findByRole("alert")
    expect(alert.textContent).toContain("upstream timeout")
  })

  it("控制接口不可用时禁用订阅更新并显示提示", async () => {
    renderWithClient(
      <ProvidersPanel clientKind="mihomo" controllerAvailable={false} />
    )

    const kittyBtn = (await screen.findByRole("button", {
      name: "更新订阅：Kitty Network",
    })) as HTMLButtonElement
    expect(kittyBtn.disabled).toBe(true)
    expect(screen.getByText("控制接口不可用")).toBeTruthy()
  })

  it("有订阅用量时展示已用 / 总量、进度条与到期日期", async () => {
    renderWithClient(<ProvidersPanel clientKind="mihomo" controllerAvailable />)

    expect(await screen.findByText("8.2 GB / 80.1 GB")).toBeTruthy()
    expect(screen.getByText("到期 2026-11-22")).toBeTruthy()
    const progress = screen.getByRole("progressbar", {
      name: "Kitty Network 订阅流量用量",
    })
    expect(progress.getAttribute("aria-valuenow")).toBe("10")
    // 没有 subscriptionInfo 的订阅不渲染用量区域
    expect(screen.queryByText(/已用/)).toBeNull()
  })
})
