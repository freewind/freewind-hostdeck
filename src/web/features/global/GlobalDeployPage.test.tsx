// @vitest-environment jsdom
import type {
  GlobalSelfDeployResponse,
  GlobalSelfDeploySyncBody,
  SelfDeployJob,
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
import { GlobalDeployPage } from "./GlobalDeployPage"

const mockFetchGlobalSelfDeploy =
  vi.fn<() => Promise<GlobalSelfDeployResponse>>()
const mockFetchLatestSelfDeployJob =
  vi.fn<() => Promise<{ job: SelfDeployJob | null }>>()
const mockStartGlobalSelfDeploySync =
  vi.fn<(body: GlobalSelfDeploySyncBody) => Promise<SelfDeployJob>>()

vi.mock("@shared/client-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/client-api")>()
  return {
    ...actual,
    fetchGlobalSelfDeploy: () => mockFetchGlobalSelfDeploy(),
    fetchLatestSelfDeployJob: () => mockFetchLatestSelfDeployJob(),
    startGlobalSelfDeploySync: (body: GlobalSelfDeploySyncBody) =>
      mockStartGlobalSelfDeploySync(body),
  }
})

const renderPage = () => {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
  return render(
    <QueryClientProvider client={client}>
      <GlobalDeployPage />
    </QueryClientProvider>
  )
}

describe("GlobalDeployPage", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockFetchLatestSelfDeployJob.mockResolvedValue({ job: null })
  })

  afterEach(() => {
    cleanup()
  })

  it("renders dual-mode hosts, defaults diff targets including Android, and submits mixed deploy", async () => {
    mockFetchGlobalSelfDeploy.mockResolvedValue({
      sampledAt: 1_796_883_000_000,
      hosts: [
        {
          id: "local",
          name: "9700x-9.local",
          isLocal: true,
          hostAddress: null,
          reachable: true,
          supported: true,
          error: null,
          version: "0.0.2+newsha",
          builtAt: 1_796_882_000_000,
          relayOrigin: null,
          icon: null,
          iconColor: null,
          info: {
            version: "0.0.2+newsha",
            builtAt: 1_796_882_000_000,
            platform: "darwin",
            runtimeMode: "source",
            bundlePath: "/tmp/hostdeck.mjs",
            bundleAvailable: true,
            bundleSize: 2_048_000,
            bundleMtimeMs: 1_796_882_000_000,
            bundleSha256: "abcdef1234567890abcdef1234567890",
            bundleVersion: "0.0.2+newsha",
            bundleBuiltAt: 1_796_882_000_000,
            canBuildBundle: true,
            canReceiveBundle: false,
            restartMethod: "none",
            managedBySupervisor: false,
            canBuildAndroid: true,
            androidApkAvailable: true,
            androidApkSize: 6_600_000,
            androidApkMtimeMs: 1_796_882_500_000,
            androidApkSha256: "1234567890abcdef1234567890abcdef",
            androidApkVersion: "0.1.1",
            androidApkBuiltAt: 1_796_882_500_000,
          },
        },
        {
          id: "router",
          name: "Router",
          isLocal: false,
          hostAddress: "192.168.1.2:51510",
          reachable: true,
          supported: true,
          error: null,
          version: "0.0.1+oldsha",
          builtAt: 1_796_880_000_000,
          relayOrigin: null,
          icon: null,
          iconColor: null,
          info: {
            version: "0.0.1+oldsha",
            builtAt: 1_796_880_000_000,
            platform: "linux",
            runtimeMode: "bundle",
            bundlePath: "/opt/hostdeck.mjs",
            bundleAvailable: true,
            bundleSize: 2_000_000,
            bundleMtimeMs: 1_796_880_000_000,
            bundleSha256: "0000000011111111",
            bundleVersion: "0.0.1+oldsha",
            bundleBuiltAt: 1_796_880_000_000,
            canBuildBundle: false,
            canReceiveBundle: true,
            restartMethod: "systemd-exit",
            managedBySupervisor: true,
            canBuildAndroid: false,
            androidApkAvailable: false,
            androidApkSize: null,
            androidApkMtimeMs: null,
            androidApkSha256: null,
            androidApkVersion: null,
            androidApkBuiltAt: null,
          },
        },
        {
          id: "phone",
          name: "Mi 6",
          isLocal: false,
          hostAddress: "192.168.1.50:51510",
          reachable: true,
          supported: true,
          error: null,
          version: "0.1.0+android-root",
          builtAt: 1_796_870_000_000,
          relayOrigin: null,
          icon: null,
          iconColor: null,
          info: {
            version: "0.1.0+android-root",
            builtAt: 1_796_870_000_000,
            platform: "android",
            runtimeMode: "bundle",
            bundlePath: "",
            bundleAvailable: false,
            bundleSize: null,
            bundleMtimeMs: null,
            bundleSha256: null,
            bundleVersion: null,
            bundleBuiltAt: null,
            canBuildBundle: false,
            canReceiveBundle: true,
            restartMethod: "process-exit",
            managedBySupervisor: true,
            canBuildAndroid: false,
            androidApkAvailable: false,
            androidApkSize: null,
            androidApkMtimeMs: null,
            androidApkSha256: null,
            androidApkVersion: null,
            androidApkBuiltAt: null,
          },
        },
        {
          id: "mini",
          name: "Mac-mini.local",
          isLocal: false,
          hostAddress: "192.168.1.30:51510",
          reachable: false,
          supported: true,
          error: "连接超时",
          version: null,
          builtAt: null,
          relayOrigin: null,
          icon: null,
          iconColor: null,
          info: null,
        },
      ],
    })

    mockStartGlobalSelfDeploySync.mockResolvedValue({
      jobId: "job-1",
      sourceHostId: "local",
      sourceHostName: "9700x-9.local",
      sourceVersion: "0.0.2+newsha",
      sourceBuiltAt: 1_796_882_000_000,
      bundleSha256: "abcdef1234567890abcdef1234567890",
      bundleSize: 2_048_000,
      restart: true,
      phase: "deploying",
      status: "running",
      error: null,
      createdAt: 1_796_883_000_000,
      updatedAt: 1_796_883_000_000,
      finishedAt: null,
      targets: [
        {
          hostId: "router",
          hostName: "Router",
          isLocal: false,
          kind: "single",
          status: "pending",
          bytesSent: 0,
          totalBytes: 2_048_000,
          message: null,
          error: null,
          verifiedVersion: null,
          verifiedBuiltAt: null,
          startedAt: null,
          finishedAt: null,
        },
        {
          hostId: "phone",
          hostName: "Mi 6",
          isLocal: false,
          kind: "android",
          status: "pending",
          bytesSent: 0,
          totalBytes: 6_600_000,
          message: null,
          error: null,
          verifiedVersion: null,
          verifiedBuiltAt: null,
          startedAt: null,
          finishedAt: null,
        },
      ],
    })

    renderPage()

    // 只渲染一套表格，且隐藏多余底层细节（重启方式、StatCard 等）
    expect(await screen.findByRole("table")).toBeTruthy()
    expect(screen.getAllByRole("table")).toHaveLength(1)
    expect(screen.getByText("连接超时")).toBeTruthy()
    expect(screen.getByText("不可达")).toBeTruthy()
    expect(screen.queryByText("systemd 自动拉起")).toBeNull()
    expect(screen.queryByText("可作同步源")).toBeNull()
    // 源码主机同时可编单文件与 Android 时展示「编译」入口
    expect(screen.getByRole("button", { name: "编译" })).toBeTruthy()
    expect(screen.getByText("Android")).toBeTruthy()

    // 自动选中最新源并默认勾选版本不同的服务端与 Android 目标主机
    const routerCheckbox = screen.getByRole("checkbox", {
      name: "选择 Router 作为同步目标",
    })
    const phoneCheckbox = screen.getByRole("checkbox", {
      name: "选择 Mi 6 作为同步目标",
    })
    expect(routerCheckbox.getAttribute("aria-checked")).toBe("true")
    expect(phoneCheckbox.getAttribute("aria-checked")).toBe("true")
    expect(screen.getByText(/（服务端 1 · Android 1）/)).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "同步并重启选中主机" }))
    expect(await screen.findByText("确认部署到 2 台主机？")).toBeTruthy()
    expect(screen.getByText(/Android APK：/)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "开始部署并重启" }))

    await waitFor(() => {
      expect(mockStartGlobalSelfDeploySync).toHaveBeenCalledWith({
        sourceHostId: "local",
        targetHostIds: ["router", "phone"],
        restart: true,
      })
    })
  })
})
