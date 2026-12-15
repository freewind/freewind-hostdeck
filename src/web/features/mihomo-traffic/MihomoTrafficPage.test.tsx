// @vitest-environment jsdom
import type {
  MihomoTrafficFiltersResponse,
  MihomoTrafficOverview,
  MihomoTrafficStatus,
} from "@shared/api-contract"
import {
  fetchMihomoTrafficFilters,
  fetchMihomoTrafficOverview,
  fetchMihomoTrafficStatus,
  updateMihomoTrafficServiceUrl,
} from "@shared/client-api"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { MihomoTrafficPage } from "./MihomoTrafficPage"

vi.mock("@web/hooks/use-url-tab", () => ({
  useUrlTab: (_key: string, _tabs: readonly string[], def: string) => ({
    tab: def,
    selectTab: vi.fn(),
  }),
}))

vi.mock("@shared/client-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/client-api")>()
  return {
    ...actual,
    fetchMihomoTrafficStatus: vi.fn(),
    updateMihomoTrafficServiceUrl: vi.fn(),
    fetchMihomoTrafficOverview: vi.fn(),
    fetchMihomoTrafficFilters: vi.fn(),
  }
})

const renderPage = () => {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  })
  return render(
    <QueryClientProvider client={client}>
      <MihomoTrafficPage />
    </QueryClientProvider>
  )
}

describe("MihomoTrafficPage", () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it("shows service URL setup prompt when unreachable and saves new URL", async () => {
    const unreachableStatus: MihomoTrafficStatus = {
      serviceUrl: "http://127.0.0.1:9091",
      configured: false,
      reachable: false,
      error: "无法连接",
      health: null,
    }
    const reachableStatus: MihomoTrafficStatus = {
      serviceUrl: "http://192.168.1.2:9091",
      configured: true,
      reachable: true,
      error: null,
      health: {
        version: "0.1.0",
        mihomoUrl: "http://127.0.0.1:9090",
        collecting: true,
        paused: false,
        mihomoReachable: true,
        mihomoVersion: "v1.19.33",
        activeConnections: 12,
        lastPollAt: 1797332973,
        lastFlushAt: 1797332972,
        lastError: "",
        uptimeSeconds: 120,
        pollIntervalMs: 1000,
        retentionDays: 90,
        dbSizeBytes: 65536,
      },
    }
    const overview: MihomoTrafficOverview = {
      from: 1797246000,
      to: 1797332400,
      bucketSeconds: 3600,
      uploadBytes: 1024,
      downloadBytes: 2048,
      totalBytes: 3072,
      connCount: 4,
      uniqueTargets: 1,
      uniqueSources: 1,
      globalUploadBytes: 1024,
      globalDownloadBytes: 2048,
      capturedUploadBytes: 1024,
      capturedDownloadBytes: 2048,
      series: [],
      topTargets: [
        {
          name: "github.com",
          uploadBytes: 1024,
          downloadBytes: 2048,
          totalBytes: 3072,
          connCount: 4,
          lastSeenAt: 1797332973,
        },
      ],
      topSources: [],
      topChains: [],
      topRules: [],
    }
    const filters: MihomoTrafficFiltersResponse = {
      sources: ["192.168.1.50"],
      chains: ["JP-01"],
      rules: ["Match"],
    }

    vi.mocked(fetchMihomoTrafficStatus).mockResolvedValue(unreachableStatus)
    vi.mocked(updateMihomoTrafficServiceUrl).mockResolvedValue(reachableStatus)
    vi.mocked(fetchMihomoTrafficOverview).mockResolvedValue(overview)
    vi.mocked(fetchMihomoTrafficFilters).mockResolvedValue(filters)

    renderPage()

    expect(await screen.findByText("未连接到 Mihomo 流量服务")).toBeTruthy()
    const input = screen.getByLabelText("Mihomo 流量服务地址")
    await userEvent.clear(input)
    await userEvent.type(input, "http://192.168.1.2:9091")
    await userEvent.click(screen.getByRole("button", { name: "保存并连接" }))

    await waitFor(() => {
      expect(updateMihomoTrafficServiceUrl).toHaveBeenCalledWith(
        "http://192.168.1.2:9091"
      )
    })
  })

  it("renders overview rankings when service is reachable", async () => {
    const status: MihomoTrafficStatus = {
      serviceUrl: "http://192.168.1.2:9091",
      configured: true,
      reachable: true,
      error: null,
      health: {
        version: "0.1.0",
        mihomoUrl: "http://127.0.0.1:9090",
        collecting: true,
        paused: false,
        mihomoReachable: true,
        mihomoVersion: "v1.19.33",
        activeConnections: 88,
        lastPollAt: 1797332973,
        lastFlushAt: 1797332972,
        lastError: "",
        uptimeSeconds: 120,
        pollIntervalMs: 1000,
        retentionDays: 90,
        dbSizeBytes: 98888,
      },
    }
    const overview: MihomoTrafficOverview = {
      from: 1797246000,
      to: 1797332400,
      bucketSeconds: 3600,
      uploadBytes: 1024,
      downloadBytes: 4096,
      totalBytes: 5120,
      connCount: 7,
      uniqueTargets: 1,
      uniqueSources: 1,
      globalUploadBytes: 1024,
      globalDownloadBytes: 4096,
      capturedUploadBytes: 1024,
      capturedDownloadBytes: 4096,
      series: [],
      topTargets: [
        {
          name: "api.github.com",
          uploadBytes: 1024,
          downloadBytes: 4096,
          totalBytes: 5120,
          connCount: 7,
          lastSeenAt: 1797332973,
        },
      ],
      topSources: [
        {
          name: "192.168.1.59",
          uploadBytes: 1024,
          downloadBytes: 4096,
          totalBytes: 5120,
          connCount: 7,
          lastSeenAt: 1797332973,
        },
      ],
      topChains: [],
      topRules: [],
    }
    vi.mocked(fetchMihomoTrafficStatus).mockResolvedValue(status)
    vi.mocked(fetchMihomoTrafficOverview).mockResolvedValue(overview)
    vi.mocked(fetchMihomoTrafficFilters).mockResolvedValue({
      sources: ["192.168.1.59"],
      chains: [],
      rules: [],
    })

    renderPage()

    expect(await screen.findByText("api.github.com")).toBeTruthy()
    expect(screen.getByText("192.168.1.59")).toBeTruthy()
    expect(screen.getByText("Mihomo v1.19.33 · 88 连接")).toBeTruthy()
  })
})
