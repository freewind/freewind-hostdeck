// @vitest-environment jsdom
import type {
  GlobalDataSyncExecuteBody,
  GlobalDataSyncExecuteResult,
  GlobalDataSyncResponse,
  GlobalSelfDeployResponse,
  GlobalSelfDeploySyncBody,
  SelfDeployBuildTarget,
  SelfDeployJob,
  SelfDeployNodeInfo,
} from "@shared/api-contract"
import { setActiveHostId } from "@shared/client-api/host-target"
import { GLOBAL_HOST_ID, LOCAL_HOST_ID } from "@shared/hosts"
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
const mockFetchGlobalSelfDeploy =
  vi.fn<() => Promise<GlobalSelfDeployResponse>>()
const mockFetchLatestSelfDeployJob =
  vi.fn<() => Promise<{ job: SelfDeployJob | null }>>()
const mockStartGlobalSelfDeploySync =
  vi.fn<(body: GlobalSelfDeploySyncBody) => Promise<SelfDeployJob>>()
const mockRestartSelfSystemService =
  vi.fn<(hostId?: string) => Promise<{ message: string }>>()
const mockBuildSelfDeployBundleOnHost =
  vi.fn<
    (
      hostId: string,
      target?: SelfDeployBuildTarget
    ) => Promise<SelfDeployNodeInfo>
  >()

vi.mock("@shared/client-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/client-api")>()
  return {
    ...actual,
    fetchGlobalDataSync: () => mockFetchGlobalDataSync(),
    executeGlobalDataSync: (body: GlobalDataSyncExecuteBody) =>
      mockExecuteGlobalDataSync(body),
    fetchGlobalSelfDeploy: () => mockFetchGlobalSelfDeploy(),
    fetchLatestSelfDeployJob: () => mockFetchLatestSelfDeployJob(),
    startGlobalSelfDeploySync: (body: GlobalSelfDeploySyncBody) =>
      mockStartGlobalSelfDeploySync(body),
    restartSelfSystemService: (hostId?: string) =>
      mockRestartSelfSystemService(hostId),
    buildSelfDeployBundleOnHost: (
      hostId: string,
      target?: SelfDeployBuildTarget
    ) => mockBuildSelfDeployBundleOnHost(hostId, target),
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

const emptyDeployResponse: GlobalSelfDeployResponse = {
  sampledAt: 1_796_883_000_000,
  hosts: [],
}

describe("GlobalDataSyncPage", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockFetchGlobalSelfDeploy.mockResolvedValue(emptyDeployResponse)
    mockFetchLatestSelfDeployJob.mockResolvedValue({ job: null })
    mockFetchGlobalDataSync.mockResolvedValue({
      sampledAt: 1_796_883_000_000,
      items: [],
    })
  })

  afterEach(() => {
    cleanup()
  })

  it("shows 程序部署 as the first default tab and supports dual-mode mixed deploy", async () => {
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
      ],
    })

    mockFetchGlobalDataSync.mockResolvedValue({
      sampledAt: 1_796_883_000_000,
      items: [
        {
          key: "password-vault",
          label: "密码库密文",
          description: "同步加密密码库",
          fileName: "freewind-password-vault.enc",
          status: "synced",
          recommendedSourceHostId: null,
          hosts: [],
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
      targets: [],
    })

    renderPage()

    // 第一个 Tab 是程序部署且默认激活
    const tabs = await screen.findAllByRole("tab")
    expect(tabs[0]?.textContent).toContain("程序部署")
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true")
    const buildButton = await screen.findByRole("button", { name: "编译" })
    expect(buildButton).toBeTruthy()
    expect(screen.getByText(/（服务端 1 · Android 1）/)).toBeTruthy()

    mockBuildSelfDeployBundleOnHost.mockResolvedValue({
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
      restartMethod: "launchd",
      managedBySupervisor: true,
      canBuildAndroid: true,
      androidApkAvailable: true,
      androidApkSize: 12_000_000,
      androidApkMtimeMs: 1_796_882_000_000,
      androidApkSha256: "1234567890abcdef1234567890abcdef",
      androidApkVersion: "0.0.2+newsha",
      androidApkBuiltAt: 1_796_882_000_000,
    })
    fireEvent.click(buildButton)
    await waitFor(() => {
      expect(mockBuildSelfDeployBundleOnHost).toHaveBeenCalledWith(
        "local",
        "single"
      )
    })

    fireEvent.click(screen.getByRole("button", { name: "同步并重启选中主机" }))
    expect(await screen.findByText("确认部署到 2 台主机？")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "开始部署并重启" }))

    await waitFor(() => {
      expect(mockStartGlobalSelfDeploySync).toHaveBeenCalledWith({
        sourceHostId: "local",
        targetHostIds: ["router", "phone"],
        restart: true,
      })
    })
  })

  it("requires manual source selection on diverged state, defaults only missing targets, and submits pinned ETags", async () => {
    mockFetchGlobalDataSync.mockResolvedValue({
      sampledAt: 1_796_883_000_000,
      items: [
        {
          key: "password-vault",
          label: "密码库密文",
          description: "同步 data/freewind-password-vault.enc",
          fileName: "freewind-password-vault.enc",
          status: "diverged",
          recommendedSourceHostId: null,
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

    fireEvent.click(await screen.findByRole("tab", { name: /密码库密文/ }))

    expect(await screen.findByText("检测到多版本分叉")).toBeTruthy()
    expect(screen.getByRole("button", { name: "输入主密码合并" })).toBeTruthy()

    // 未选源主机前不可执行同步
    const syncBtn = screen.getByRole("button", { name: "同步选中主机" })
    expect(syncBtn.hasAttribute("disabled")).toBe(true)

    // 手动选择本机作为源主机后，仅默认勾选缺失的 Router，不默认勾选会被覆盖的 NAS
    const firstSetSource = screen.getAllByRole("button", {
      name: "设为源主机",
    })[0]
    if (!firstSetSource) throw new Error("missing set source button")
    fireEvent.click(firstSetSource)
    const nasCheckbox = screen.getByRole("checkbox", {
      name: "选择同步目标 NAS",
    })
    const routerCheckbox = screen.getByRole("checkbox", {
      name: "选择同步目标 Router",
    })
    expect(nasCheckbox.getAttribute("aria-checked")).toBe("false")
    expect(routerCheckbox.getAttribute("aria-checked")).toBe("true")

    // 手动勾选 NAS 后再提交
    fireEvent.click(nasCheckbox)
    fireEvent.click(syncBtn)
    expect(
      await screen.findByText("确认执行「密码库密文」跨主机同步？")
    ).toBeTruthy()
    expect(screen.getByText(/覆盖旧版并保留 \.bak/)).toBeTruthy()
    expect(screen.getByText(/首次写入/)).toBeTruthy()
    expect(screen.getByText(/不会在 HostDeck/)).toBeTruthy()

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

  it("switches between data sync item tabs and shows unreachable hosts in the table", async () => {
    mockFetchGlobalDataSync.mockResolvedValue({
      sampledAt: 1_796_883_000_000,
      items: [
        {
          key: "password-vault",
          label: "密码库密文",
          description: "同步加密密码库文件",
          fileName: "freewind-password-vault.enc",
          status: "partial",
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
              etag: "etag-local",
              size: 2048,
              summary: null,
              updatedAt: "2026-12-27T06:30:00.000Z",
              icon: null,
              iconColor: null,
            },
            {
              id: "mini",
              name: "Mac-mini.local",
              isLocal: false,
              hostAddress: "192.168.1.30:51510",
              reachable: false,
              supported: true,
              error: "连接超时",
              relayOrigin: null,
              exists: false,
              fileName: null,
              etag: null,
              size: 0,
              summary: null,
              updatedAt: null,
              icon: null,
              iconColor: null,
            },
          ],
        },
        {
          key: "host-config",
          label: "主机配置信息",
          description: "同步主机配置",
          fileName: "host-config.json",
          status: "synced",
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
              fileName: "host-config.json",
              etag: "etag-cfg",
              size: 512,
              summary: "3 台主机",
              updatedAt: "2026-12-27T07:00:00.000Z",
              icon: null,
              iconColor: null,
            },
          ],
        },
      ],
    })

    renderPage()

    fireEvent.click(await screen.findByRole("tab", { name: /密码库密文/ }))
    expect(await screen.findByText("连接超时")).toBeTruthy()
    expect(screen.getByText("不可达")).toBeTruthy()
    expect(screen.getByRole("table")).toBeTruthy()

    // 切换到主机配置信息 tab，仅展示当前选中项
    fireEvent.click(screen.getByRole("tab", { name: /主机配置信息/ }))
    expect(await screen.findByText("host-config.json")).toBeTruthy()
    expect(screen.getByText("3 台主机")).toBeTruthy()
    expect(screen.queryByText("连接超时")).toBeNull()
  })

  it("hides completed deploy banner and per-row completed badges after job succeeds", async () => {
    mockFetchGlobalSelfDeploy.mockResolvedValue({
      sampledAt: 1_796_883_000_000,
      hosts: [
        {
          id: "router",
          name: "Router",
          isLocal: false,
          hostAddress: "192.168.1.2:51510",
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
            platform: "linux",
            runtimeMode: "bundle",
            bundlePath: "/opt/hostdeck.mjs",
            bundleAvailable: true,
            bundleSize: 2_000_000,
            bundleMtimeMs: 1_796_882_000_000,
            bundleSha256: "abcdef1234567890",
            bundleVersion: "0.0.2+newsha",
            bundleBuiltAt: 1_796_882_000_000,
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
      ],
    })
    mockFetchLatestSelfDeployJob.mockResolvedValue({
      job: {
        jobId: "job-done",
        sourceHostId: "local",
        sourceHostName: "9700x-9.local",
        sourceVersion: "0.0.2+newsha",
        sourceBuiltAt: 1_796_882_000_000,
        bundleSha256: "abcdef1234567890",
        bundleSize: 2_000_000,
        restart: true,
        phase: "done",
        status: "succeeded",
        error: null,
        createdAt: 1_796_883_000_000,
        updatedAt: 1_796_883_010_000,
        finishedAt: 1_796_883_010_000,
        targets: [
          {
            hostId: "router",
            hostName: "Router",
            isLocal: false,
            kind: "single",
            status: "succeeded",
            bytesSent: 2_000_000,
            totalBytes: 2_000_000,
            message: "完成",
            error: null,
            verifiedVersion: "0.0.2+newsha",
            verifiedBuiltAt: 1_796_882_000_000,
            startedAt: 1_796_883_000_000,
            finishedAt: 1_796_883_010_000,
          },
        ],
      },
    })

    renderPage()

    expect((await screen.findAllByText("Router")).length).toBeGreaterThan(0)
    expect(screen.queryByText("全部成功")).toBeNull()
    expect(screen.queryByText("已完成")).toBeNull()
  })

  it("renders all five tab headers immediately while data sync is still loading", () => {
    mockFetchGlobalDataSync.mockReturnValue(new Promise(() => {}))
    mockFetchGlobalSelfDeploy.mockReturnValue(new Promise(() => {}))

    renderPage()

    const tabs = screen.getAllByRole("tab")
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      "程序部署",
      "密码库密文",
      "主机配置信息",
      "资源下载索引",
      "账号资产管理",
    ])
  })

  it("distinguishes stale source bundle from lagging targets and avoids auto-selecting same-running hosts", async () => {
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
          version: "0.0.1+newrun",
          builtAt: 1_796_882_000_000,
          relayOrigin: null,
          icon: null,
          iconColor: null,
          info: {
            version: "0.0.1+newrun",
            builtAt: 1_796_882_000_000,
            platform: "darwin",
            runtimeMode: "source",
            bundlePath: "/tmp/hostdeck.mjs",
            bundleAvailable: true,
            bundleSize: 2_000_000,
            bundleMtimeMs: 1_796_880_000_000,
            bundleSha256: "oldpkgsha",
            bundleVersion: "0.0.1+oldpkg",
            bundleBuiltAt: 1_796_880_000_000,
            canBuildBundle: true,
            canReceiveBundle: false,
            restartMethod: "none",
            managedBySupervisor: false,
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
          id: "router",
          name: "Router",
          isLocal: false,
          hostAddress: "192.168.1.2:51510",
          reachable: true,
          supported: true,
          error: null,
          version: "0.0.1+newrun",
          builtAt: 1_796_882_000_000,
          relayOrigin: null,
          icon: null,
          iconColor: null,
          info: {
            version: "0.0.1+newrun",
            builtAt: 1_796_882_000_000,
            platform: "linux",
            runtimeMode: "bundle",
            bundlePath: "/opt/hostdeck.mjs",
            bundleAvailable: true,
            bundleSize: 2_000_000,
            bundleMtimeMs: 1_796_882_000_000,
            bundleSha256: "newrunsha",
            bundleVersion: "0.0.1+newrun",
            bundleBuiltAt: 1_796_882_000_000,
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
      ],
    })

    renderPage()

    // 手动选中包已过期的源码主机作为源
    fireEvent.click(
      await screen.findByRole("button", {
        name: "选择 9700x-9.local 作为同步源",
      })
    )
    expect(await screen.findByText("安装包已过期")).toBeTruthy()
    expect(screen.getByText("包已过期")).toBeTruthy()
    expect(screen.getByText("已同步")).toBeTruthy()
    expect(screen.queryByText("待重编源")).toBeNull()
    expect(screen.queryByText("落后于源")).toBeNull()
    expect(screen.getByRole("button", { name: "重新编译" })).toBeTruthy()
    const routerCheckbox = screen.getByRole("checkbox", {
      name: "选择 Router 作为同步目标",
    })
    expect(routerCheckbox.getAttribute("aria-checked")).toBe("false")
  })

  it("keeps completed badge instead of flashing behind while selfDeploy snapshot is still stale", async () => {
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
          version: "0.0.1+newsha",
          builtAt: 1_796_882_000_000,
          relayOrigin: null,
          icon: null,
          iconColor: null,
          info: {
            version: "0.0.1+newsha",
            builtAt: 1_796_882_000_000,
            platform: "darwin",
            runtimeMode: "source",
            bundlePath: "/tmp/hostdeck.mjs",
            bundleAvailable: true,
            bundleSize: 2_000_000,
            bundleMtimeMs: 1_796_882_050_000,
            bundleSha256: "newpkgsha",
            bundleVersion: "0.0.1+newsha",
            bundleBuiltAt: 1_796_882_050_000,
            canBuildBundle: true,
            canReceiveBundle: false,
            restartMethod: "launchd",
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
          id: "router",
          name: "Router",
          isLocal: false,
          hostAddress: "192.168.1.2:51510",
          reachable: true,
          supported: true,
          error: null,
          version: "0.0.1+oldsha",
          builtAt: 1_796_881_000_000,
          relayOrigin: null,
          icon: null,
          iconColor: null,
          info: {
            version: "0.0.1+oldsha",
            builtAt: 1_796_881_000_000,
            platform: "linux",
            runtimeMode: "bundle",
            bundlePath: "/opt/hostdeck.mjs",
            bundleAvailable: true,
            bundleSize: 2_000_000,
            bundleMtimeMs: 1_796_881_000_000,
            bundleSha256: "oldpkgsha",
            bundleVersion: "0.0.1+oldsha",
            bundleBuiltAt: 1_796_881_000_000,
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
      ],
    })
    mockFetchLatestSelfDeployJob.mockResolvedValue({
      job: {
        jobId: "job-just-done",
        sourceHostId: "local",
        sourceHostName: "9700x-9.local",
        sourceVersion: "0.0.1+newsha",
        sourceBuiltAt: 1_796_882_050_000,
        bundleSha256: "newpkgsha",
        bundleSize: 2_000_000,
        restart: true,
        phase: "done",
        status: "succeeded",
        error: null,
        createdAt: 1_796_883_000_000,
        updatedAt: 1_796_883_010_000,
        finishedAt: 1_796_883_010_000,
        targets: [
          {
            hostId: "router",
            hostName: "Router",
            isLocal: false,
            kind: "single",
            status: "succeeded",
            bytesSent: 2_000_000,
            totalBytes: 2_000_000,
            message: "完成",
            error: null,
            verifiedVersion: "0.0.1+newsha",
            verifiedBuiltAt: 1_796_882_050_000,
            startedAt: 1_796_883_000_000,
            finishedAt: 1_796_883_010_000,
          },
        ],
      },
    })

    renderPage()

    expect((await screen.findAllByText("Router")).length).toBeGreaterThan(0)
    expect(screen.getByText("已完成")).toBeTruthy()
    expect(screen.queryByText("落后于源")).toBeNull()
    expect(screen.getByText("待重启")).toBeTruthy()
    // 顶部「单文件包已更新」banner 已移除，改为在源主机行内直接提供「重启生效」
    expect(screen.queryByText("单文件包已更新，服务尚未重启")).toBeNull()
    expect(screen.getByRole("button", { name: "重启生效" })).toBeTruthy()
    // 全局视图下（activeHostId = "global"）点击本机「重启生效」必须显式传 LOCAL_HOST_ID
    setActiveHostId(GLOBAL_HOST_ID)
    mockRestartSelfSystemService.mockResolvedValue({ message: "ok" })
    fireEvent.click(screen.getByRole("button", { name: "重启生效" }))
    fireEvent.click(await screen.findByRole("button", { name: "重启服务" }))
    await waitFor(() => {
      expect(mockRestartSelfSystemService).toHaveBeenCalledWith(LOCAL_HOST_ID)
    })
    setActiveHostId(LOCAL_HOST_ID)
    // 待重启本机可被勾选且默认选中
    const localCheckbox = screen.getByRole("checkbox", {
      name: "选择 9700x-9.local 作为同步目标",
    })
    expect(localCheckbox.getAttribute("aria-checked")).toBe("true")
    expect(screen.getByText(/含本机最后重启/)).toBeTruthy()

    mockStartGlobalSelfDeploySync.mockResolvedValue({
      jobId: "job-with-local",
      sourceHostId: "local",
      sourceHostName: "9700x-9.local",
      sourceVersion: "0.0.1+newsha",
      sourceBuiltAt: 1_796_882_050_000,
      bundleSha256: "newpkgsha",
      bundleSize: 2_000_000,
      restart: true,
      phase: "deploying",
      status: "running",
      error: null,
      createdAt: 1_796_883_020_000,
      updatedAt: 1_796_883_020_000,
      finishedAt: null,
      targets: [],
    })
    fireEvent.click(screen.getByRole("button", { name: "同步并重启选中主机" }))
    expect(
      await screen.findByText(
        "执行顺序：先部署远程主机（Router），完成后再重启本机 9700x-9.local。"
      )
    ).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "开始部署并重启" }))
    await waitFor(() => {
      expect(mockStartGlobalSelfDeploySync).toHaveBeenCalledWith({
        sourceHostId: "local",
        targetHostIds: ["local", "router"],
        restart: true,
      })
    })
  })
})
