// @vitest-environment jsdom
import type {
  GlobalDataSyncExecuteBody,
  GlobalDataSyncExecuteResult,
  GlobalDataSyncResponse,
} from "@shared/api-contract"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { GlobalDataSyncPage } from "./GlobalDataSyncPage"

const mockFetchGlobalDataSync = vi.fn<() => Promise<GlobalDataSyncResponse>>()
const mockExecuteGlobalDataSync =
  vi.fn<
    (body: GlobalDataSyncExecuteBody) => Promise<GlobalDataSyncExecuteResult>
  >()

vi.mock("@shared/client-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/client-api")>()
  return {
    ...actual,
    fetchGlobalDataSync: () => mockFetchGlobalDataSync(),
    executeGlobalDataSync: (body: GlobalDataSyncExecuteBody) =>
      mockExecuteGlobalDataSync(body),
  }
})

vi.mock("@web/hooks/use-pwa-status", () => ({
  usePwaStatus: () => ({ online: true }),
}))

const renderPage = () => {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
  return render(
    <QueryClientProvider client={client}>
      <GlobalDataSyncPage />
    </QueryClientProvider>
  )
}

describe("GlobalDataSyncPage", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it("requires confirmation and submits pinned source & target ETags", async () => {
    mockFetchGlobalDataSync.mockResolvedValue({
      sampledAt: 1_796_883_000_000,
      items: [
        {
          key: "password-vault",
          label: "密码库密文",
          description: "同步 data/freewind-password-vault.enc",
          fileName: "freewind-password-vault.enc",
          status: "diverged",
          recommendedSourceHostId: "local",
          hosts: [
            {
              id: "local",
              name: "本机 Mac",
              isLocal: true,
              hostAddress: null,
              reachable: true,
              supported: true,
              error: null,
              relayOrigin: null,
              exists: true,
              fileName: "freewind-password-vault.enc",
              etag: "etag-local-new",
              size: 1024,
              summary: null,
              updatedAt: "2026-12-27T06:30:00.000Z",
              icon: null,
              iconColor: null,
            },
            {
              id: "nas",
              name: "NAS",
              isLocal: false,
              hostAddress: "192.168.1.20:51510",
              reachable: true,
              supported: true,
              error: null,
              relayOrigin: null,
              exists: true,
              fileName: "freewind-password-vault.enc",
              etag: "etag-nas-old",
              size: 900,
              summary: null,
              updatedAt: "2026-12-27T05:00:00.000Z",
              icon: null,
              iconColor: null,
            },
            {
              id: "router",
              name: "Router",
              isLocal: false,
              hostAddress: "192.168.1.2:51510",
              reachable: true,
              supported: true,
              error: null,
              relayOrigin: null,
              exists: false,
              fileName: "freewind-password-vault.enc",
              etag: null,
              size: 0,
              summary: null,
              updatedAt: null,
              icon: null,
              iconColor: null,
            },
          ],
        },
      ],
    })

    mockExecuteGlobalDataSync.mockResolvedValue({
      itemKey: "password-vault",
      sourceHostId: "local",
      sourceHostName: "本机 Mac",
      sourceEtag: "etag-local-new",
      sourceSize: 1024,
      status: "succeeded",
      startedAt: 1_796_883_000_000,
      finishedAt: 1_796_883_001_000,
      targets: [
        {
          hostId: "nas",
          hostName: "NAS",
          isLocal: false,
          outcome: "succeeded",
          previousEtag: "etag-nas-old",
          verifiedEtag: "etag-local-new",
          backedUp: true,
          message: "已覆盖并保留 .bak，ETag 校验一致",
        },
        {
          hostId: "router",
          hostName: "Router",
          isLocal: false,
          outcome: "succeeded",
          previousEtag: null,
          verifiedEtag: "etag-local-new",
          backedUp: false,
          message: "已首次写入，ETag 校验一致",
        },
      ],
    })

    renderPage()

    expect(await screen.findByText("检测到多版本分叉")).toBeTruthy()
    expect(screen.getByText("密码库密文")).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "同步选中主机" }))
    expect(
      await screen.findByText("确认执行「密码库密文」跨主机同步？")
    ).toBeTruthy()
    expect(screen.getByText(/覆盖旧版并保留 \.bak/)).toBeTruthy()
    expect(screen.getByText(/首次写入/)).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "确认同步到 2 台主机" }))

    await waitFor(() => {
      expect(mockExecuteGlobalDataSync).toHaveBeenCalledWith({
        itemKey: "password-vault",
        sourceHostId: "local",
        targetHostIds: ["nas", "router"],
        expectedSourceEtag: "etag-local-new",
        targetExpectedEtags: {
          nas: "etag-nas-old",
          router: null,
        },
      })
    })

    expect(await screen.findByText("全部成功")).toBeTruthy()
  })
})
