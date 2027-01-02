// @vitest-environment jsdom

import { TooltipProvider } from "@freewind-ui/primitives/tooltip"
import type {
  HostsOverviewResponse,
  HostsStatusResponse,
} from "@shared/api-contract"
import { LOCAL_HOST_ID } from "@shared/hosts"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { HostDisplayProvider } from "@web/features/hosts/HostDisplay"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { FileHostPane } from "./FileHostPane"
import { GlobalFilesPage } from "./GlobalFilesPage"

const mockFetchDirectory = vi.fn()
const mockFetchHosts = vi.fn()
const mockFetchHostsStatus = vi.fn()

vi.mock("@shared/client-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/client-api")>()
  return {
    ...actual,
    fetchDirectory: (...args: unknown[]) => mockFetchDirectory(...args),
    fetchHosts: (...args: unknown[]) => mockFetchHosts(...args),
    fetchHostsStatus: (...args: unknown[]) => mockFetchHostsStatus(...args),
    fetchFileTransfers: vi.fn().mockResolvedValue({ tasks: [] }),
  }
})

const overviewFixture: HostsOverviewResponse = {
  local: {
    id: "local",
    instanceId: "local-inst",
    displayName: "9700x-9.local",
    listenHost: "0.0.0.0",
    port: 51510,
    primaryIp: "192.168.1.9",
    interfaces: [
      { interfaceName: "en0", address: "192.168.1.9", recommended: true },
    ],
    expiresAt: null,
    icon: null,
    iconColor: null,
    networkKind: null,
  },
  hosts: [
    {
      id: "mac-mini",
      instanceId: "mac-mini-inst",
      name: "Mac-mini.local",
      host: "192.168.1.20",
      port: 51510,
      enabled: true,
      position: 0,
      source: "manual",
      expiresAt: null,
      icon: null,
      iconColor: null,
      networkKind: null,
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: "nas-box",
      instanceId: "nas-inst",
      name: "nas.local",
      host: "192.168.1.30",
      port: 51510,
      enabled: true,
      position: 1,
      source: "manual",
      expiresAt: null,
      icon: null,
      iconColor: null,
      networkKind: null,
      createdAt: 2,
      updatedAt: 2,
    },
  ],
  hostOrder: [LOCAL_HOST_ID, "mac-mini", "nas-box"],
  discovered: [],
  scannedSubnets: [],
  lastScannedAt: null,
}

const makeStatus = (
  entries: Array<{ id: string; reachable: boolean }>
): HostsStatusResponse => ({
  checkedAt: Date.now(),
  localPlatform: "linux",
  hosts: entries.map((item) => ({
    id: item.id,
    reachable: item.reachable,
    latencyMs: item.reachable ? 10 : null,
    platform: item.reachable ? "linux" : null,
  })),
})

const createClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  })

describe("GlobalFilesPage & FileHostPane 离线主机处理", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    Element.prototype.getAnimations = () => []
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    mockFetchHosts.mockResolvedValue(overviewFixture)
    mockFetchDirectory.mockImplementation(
      async (_path: string, hostId?: string) => ({
        path: hostId === "nas-box" ? "/home/nas" : "/home/local",
        entries: [],
      })
    )
  })

  afterEach(() => {
    cleanup()
  })

  it("默认右栏跳过已知离线的 Mac-mini.local，直接选中在线的 nas.local", async () => {
    const status = makeStatus([
      { id: "mac-mini", reachable: false },
      { id: "nas-box", reachable: true },
    ])
    mockFetchHostsStatus.mockResolvedValue(status)
    const qc = createClient()

    render(
      <QueryClientProvider client={qc}>
        <TooltipProvider>
          <HostDisplayProvider overview={overviewFixture} status={status}>
            <GlobalFilesPage />
          </HostDisplayProvider>
        </TooltipProvider>
      </QueryClientProvider>
    )

    await waitFor(() => {
      expect(screen.getAllByLabelText("选择窗格主机")).toHaveLength(2)
    })

    expect(mockFetchDirectory).not.toHaveBeenCalledWith(
      expect.anything(),
      "mac-mini"
    )
    expect(mockFetchDirectory).toHaveBeenCalledWith("", "nas-box")
    expect(screen.queryByText(/正在读取 Mac-mini\.local/)).toBeNull()
  })

  it("所有远程主机均离线时仅保留本机窗格，不请求离线主机目录", async () => {
    const status = makeStatus([
      { id: "mac-mini", reachable: false },
      { id: "nas-box", reachable: false },
    ])
    mockFetchHostsStatus.mockResolvedValue(status)
    const qc = createClient()

    render(
      <QueryClientProvider client={qc}>
        <TooltipProvider>
          <HostDisplayProvider overview={overviewFixture} status={status}>
            <GlobalFilesPage />
          </HostDisplayProvider>
        </TooltipProvider>
      </QueryClientProvider>
    )

    await waitFor(() => {
      expect(screen.getAllByLabelText("选择窗格主机")).toHaveLength(1)
    })
    expect(mockFetchDirectory).toHaveBeenCalledWith("", LOCAL_HOST_ID)
    expect(mockFetchDirectory).not.toHaveBeenCalledWith(
      expect.anything(),
      "mac-mini"
    )
    expect(mockFetchDirectory).not.toHaveBeenCalledWith(
      expect.anything(),
      "nas-box"
    )
  })

  it("FileHostPane 在目标主机已知离线时跳过请求并保留工具栏与关闭入口", async () => {
    const status = makeStatus([{ id: "mac-mini", reachable: false }])
    const qc = createClient()

    render(
      <QueryClientProvider client={qc}>
        <TooltipProvider>
          <HostDisplayProvider overview={overviewFixture} status={status}>
            <FileHostPane
              pane={{
                id: "pane-offline",
                hostId: "mac-mini",
                path: "/",
                history: ["/"],
                historyIndex: 0,
                initialized: false,
              }}
              hostOptions={[
                {
                  id: LOCAL_HOST_ID,
                  name: "9700x-9.local",
                  subtitle: "192.168.1.9:51510",
                  isLocal: true,
                },
                {
                  id: "mac-mini",
                  name: "Mac-mini.local",
                  subtitle: "192.168.1.20:51510",
                  isLocal: false,
                },
              ]}
              showHidden={false}
              clipboard={null}
              onChangeHost={vi.fn()}
              onInitHome={vi.fn()}
              onNavigate={vi.fn()}
              onClose={vi.fn()}
              onCopyToClipboard={vi.fn()}
              onPasteIntoPane={vi.fn()}
              onDropRequest={vi.fn()}
            />
          </HostDisplayProvider>
        </TooltipProvider>
      </QueryClientProvider>
    )

    expect(
      await screen.findByText("Mac-mini.local 当前不在线，已跳过目录读取")
    ).toBeTruthy()
    expect(screen.getByLabelText("选择窗格主机")).toBeTruthy()
    expect(screen.getByLabelText("关闭分屏窗格")).toBeTruthy()
    expect(mockFetchDirectory).not.toHaveBeenCalled()
  })
})
