// @vitest-environment jsdom
import type {
  AiPersonaList,
  AndroidQqStatusResponse,
  DockerContainersResponse,
  GroupStageSceneDetail,
  GroupStageScenesResponse,
  HostsOverviewResponse,
  HostsStatusResponse,
  LinuxQqHistoryQuery,
  LinuxQqHistoryResponse,
  LinuxQqInstancesResponse,
  LinuxQqSessionsResponse,
  NapcatSettings,
  NapcatStatusResponse,
} from "@shared/api-contract"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { napcatKeys } from "@web/features/napcat/queries"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { GlobalGroupStagePage } from "./GlobalGroupStagePage"

const mockFetchHosts = vi.fn<() => Promise<HostsOverviewResponse>>()
const mockFetchHostsStatus = vi.fn<() => Promise<HostsStatusResponse>>()
const mockFetchDockerContainers =
  vi.fn<(hostId?: string) => Promise<DockerContainersResponse>>()
const mockFetchLinuxQqInstances =
  vi.fn<(hostId?: string) => Promise<LinuxQqInstancesResponse>>()
const mockFetchLinuxQqSessions =
  vi.fn<(name: string, hostId?: string) => Promise<LinuxQqSessionsResponse>>()
const mockFetchLinuxQqHistory =
  vi.fn<
    (
      name: string,
      query?: Partial<LinuxQqHistoryQuery>,
      hostId?: string
    ) => Promise<LinuxQqHistoryResponse>
  >()
const mockFetchNapcatStatus =
  vi.fn<(instance?: string, hostId?: string) => Promise<NapcatStatusResponse>>()
const mockFetchNapcatSettings =
  vi.fn<(instance?: string, hostId?: string) => Promise<NapcatSettings>>()
const mockFetchAndroidQqStatus =
  vi.fn<(serial?: string) => Promise<AndroidQqStatusResponse>>()
const mockFetchGroupStageScenes =
  vi.fn<() => Promise<GroupStageScenesResponse>>()
const mockFetchGroupStageScene =
  vi.fn<(sceneId: string) => Promise<GroupStageSceneDetail>>()
const mockFetchAiPersonasForHost =
  vi.fn<(hostId?: string) => Promise<AiPersonaList>>()

vi.mock("@shared/client-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/client-api")>()
  return {
    ...actual,
    fetchHosts: () => mockFetchHosts(),
    fetchHostsStatus: () => mockFetchHostsStatus(),
    fetchDockerContainers: (hostId?: string) =>
      mockFetchDockerContainers(hostId),
    fetchLinuxQqInstances: (hostId?: string) =>
      mockFetchLinuxQqInstances(hostId),
    fetchLinuxQqSessions: (name: string, hostId?: string) =>
      mockFetchLinuxQqSessions(name, hostId),
    fetchLinuxQqHistory: (
      name: string,
      query?: Partial<LinuxQqHistoryQuery>,
      hostId?: string
    ) => mockFetchLinuxQqHistory(name, query, hostId),
    fetchNapcatStatus: (instance?: string, hostId?: string) =>
      mockFetchNapcatStatus(instance, hostId),
    fetchNapcatSettings: (instance?: string, hostId?: string) =>
      mockFetchNapcatSettings(instance, hostId),
    fetchAndroidQqStatus: (serial?: string) => mockFetchAndroidQqStatus(serial),
    fetchGroupStageScenes: () => mockFetchGroupStageScenes(),
    fetchGroupStageScene: (sceneId: string) =>
      mockFetchGroupStageScene(sceneId),
    fetchAiPersonasForHost: (hostId?: string) =>
      mockFetchAiPersonasForHost(hostId),
  }
})

beforeEach(() => {
  window.localStorage.clear()
  mockFetchHosts.mockResolvedValue({
    local: {
      id: "local",
      instanceId: "local-1",
      displayName: "9700x-9.local",
      listenHost: "0.0.0.0",
      port: 51510,
      primaryIp: "192.168.1.59",
      expiresAt: null,
      icon: null,
      iconColor: null,
      networkKind: null,
      interfaces: [],
    },
    hosts: [
      {
        id: "host-e3",
        name: "e3",
        host: "192.168.1.123",
        port: 51510,
        source: "manual",
        instanceId: "e3-1",
        enabled: true,
        position: 0,
        expiresAt: null,
        icon: null,
        iconColor: null,
        networkKind: null,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: "host-mi6",
        name: "Xiaomi MI 6",
        host: "192.168.1.89",
        port: 51510,
        source: "manual",
        instanceId: "mi6-1",
        enabled: true,
        position: 1,
        expiresAt: null,
        icon: null,
        iconColor: null,
        networkKind: null,
        createdAt: 1,
        updatedAt: 1,
      },
    ],
    discovered: [],
    scannedSubnets: [],
    lastScannedAt: null,
    hostOrder: ["local", "host-e3", "host-mi6"],
  })
  mockFetchHostsStatus.mockResolvedValue({
    checkedAt: Date.now(),
    localPlatform: "darwin",
    hosts: [
      {
        id: "host-e3",
        reachable: true,
        platform: "linux",
        latencyMs: 3,
      },
      {
        id: "host-mi6",
        reachable: true,
        platform: "android",
        latencyMs: 8,
      },
    ],
  })
  mockFetchDockerContainers.mockImplementation(async (hostId) => {
    if (hostId === "host-e3") {
      return {
        available: true,
        unavailableReason: null,
        unavailableMessage: null,
        skipped: [],
        containers: [
          {
            id: "napcat2id",
            name: "napcat-2",
            displayName: "糖有点多",
            image: "mlikiowa/napcat-docker:latest",
            command: "",
            state: "running",
            status: "Up 2 hours",
            createdAt: 0,
            startedAt: 0,
            ports: [],
            mounts: [],
            restartPolicy: "always",
            cpuPercent: "0.5%",
            memoryUsage: "150MiB / 512MiB",
            diskSize: null,
            labels: {} as Record<string, string>,
          },
          {
            id: "linuxqq2id",
            name: "linux-qq-2",
            displayName: "官方 QQ 2",
            image: "freewind/linux-qq:latest",
            command: "",
            state: "running",
            status: "Up 2 hours",
            createdAt: 0,
            startedAt: 0,
            ports: [],
            mounts: [],
            restartPolicy: "always",
            cpuPercent: "1.2%",
            memoryUsage: "200MiB / 512MiB",
            diskSize: null,
            labels: { "hostdeck.kind": "linux-qq" } as Record<string, string>,
          },
          {
            id: "otherid",
            name: "nginx",
            displayName: null,
            image: "nginx:latest",
            command: "",
            state: "running",
            status: "Up 2 hours",
            createdAt: 0,
            startedAt: 0,
            ports: [],
            mounts: [],
            restartPolicy: "always",
            cpuPercent: null,
            memoryUsage: null,
            diskSize: null,
            labels: {} as Record<string, string>,
          },
        ],
      }
    }
    return {
      available: true,
      unavailableReason: null,
      unavailableMessage: null,
      skipped: [],
      containers: [],
    }
  })
  mockFetchNapcatStatus.mockResolvedValue({
    instance: "napcat-2",
    sampledAt: Date.now(),
    baseUrl: "http://127.0.0.1:3002",
    source: "database",
    connected: false,
    wsConnected: false,
    wsError: null,
    selfId: null,
    nickname: null,
    online: false,
    good: false,
    error: null,
    instanceDir: null,
    webUiUrl: null,
    autoLoginAccount: null,
  })
  mockFetchNapcatSettings.mockResolvedValue({
    baseUrl: "http://127.0.0.1:3002",
    wsUrl: "ws://127.0.0.1:3003",
    accessToken: "",
    source: "database",
    aiProviderId: "",
    aiModelId: "",
    aiThinkingLevel: "",
    aiPersonaId: "",
    aiSystemPrompt: "",
    autoReplyPrivate: false,
    autoReplyGroup: false,
  })
  mockFetchAndroidQqStatus.mockImplementation(async (serial) => ({
    sampledAt: Date.now(),
    connected: true,
    serial: serial ?? "192.168.1.89:5555",
    model: "MI_6",
    agentUrl: "http://192.168.1.89:51510",
    devices: [{ serial: "192.168.1.89:5555", model: "MI_6" }],
    screen: "home_messages",
    chatTitle: null,
    canSend: false,
    width: 1080,
    height: 1920,
    error: null,
  }))
  mockFetchGroupStageScenes.mockResolvedValue({ scenes: [] })
  mockFetchAiPersonasForHost.mockResolvedValue({ personas: [] })
  mockFetchLinuxQqInstances.mockResolvedValue({
    sampledAt: Date.now(),
    imageName: "freewind/linux-qq:latest",
    imageReady: true,
    instances: [
      {
        name: "linux-qq-2",
        displayName: "官方 QQ 2",
        image: "freewind/linux-qq:latest",
        state: "running",
        statusText: "Up 2 hours",
        cpuPercent: "1.2%",
        memoryUsage: "200MiB / 512MiB",
        vncPort: 5902,
        hostname: "linux-qq-2",
        restartPolicy: "always",
        geometry: "1024x768",
        memoryLimit: "768m",
        proxyUrl: null,
        instanceDir: null,
        machineId: null,
        aiPersonaId: "",
        aiProviderId: "",
        aiModelId: "",
        aiThinkingLevel: "",
        notes: "主力测试号",
      },
    ],
  })
  mockFetchLinuxQqSessions.mockResolvedValue({
    sampledAt: Date.now(),
    stage: "main",
    selfName: "糖有点多",
    selfQq: "3536087600",
    selfAvatar: null,
    activeChat: "Freewind",
    activeChatQq: "23246779",
    sessions: [
      {
        name: "Freewind",
        qq: "23246779",
        lastTime: "09:42",
        preview: "22",
        avatar: null,
      },
    ],
  })
  mockFetchLinuxQqHistory.mockResolvedValue({
    chatName: "Freewind",
    selfName: "糖有点多",
    selfQq: "3536087600",
    chats: [],
    avatars: {},
    peerQqs: { Freewind: "23246779" },
    total: 0,
    items: [],
  })
})

afterEach(cleanup)

describe("GlobalGroupStagePage", () => {
  it("napcatKeys 按 hostId 隔离缓存键且兼容无 hostId 用法", () => {
    expect(napcatKeys.status("napcat-1")).toEqual([
      "napcat",
      "instance",
      "napcat-1",
      "status",
    ])
    expect(napcatKeys.status("napcat-1", "local")).not.toEqual(
      napcatKeys.status("napcat-1", "host-e3")
    )
    expect(napcatKeys.messages("napcat-1", "group", "100", "host-e3")).toEqual([
      "napcat",
      "host",
      "host-e3",
      "instance",
      "napcat-1",
      "messages",
      "group",
      "100",
    ])
  })

  it("跨主机发现机器人与真机，支持加入分栏、并排展示、持久化与移除", async () => {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    render(
      <QueryClientProvider client={qc}>
        <GlobalGroupStagePage />
      </QueryClientProvider>
    )

    await waitFor(() => {
      expect(screen.getByText("糖有点多")).toBeTruthy()
      expect(screen.getByText("官方 QQ 2 · 主力测试号")).toBeTruthy()
      expect(screen.getByText("Xiaomi MI 6")).toBeTruthy()
    })
    expect(mockFetchDockerContainers).toHaveBeenCalledWith("local")
    expect(mockFetchDockerContainers).toHaveBeenCalledWith("host-e3")
    expect(screen.queryByText("nginx")).toBeNull()

    // TreeTable 按机器分组且默认展开，支持折叠/展开，并展示备注列与跳转到对应 Docker 容器的链接
    expect(screen.getByRole("treegrid")).toBeTruthy()
    expect(screen.getByRole("columnheader", { name: "备注" })).toBeTruthy()
    await waitFor(() => {
      expect(screen.getByText("官方 QQ 2 · 主力测试号")).toBeTruthy()
    })
    expect(screen.getByText("e3")).toBeTruthy()
    expect(screen.getByText("192.168.1.123")).toBeTruthy()
    expect(screen.getByText("真机 / Android 设备")).toBeTruthy()
    expect(
      screen
        .getByRole("link", { name: "查看 e3 的 napcat-2 容器" })
        .getAttribute("href")
    ).toBe("/?host=host-e3&feature=docker&dockerContainer=napcat-2")
    expect(
      screen
        .getByRole("link", { name: "查看 e3 的 linux-qq-2 容器" })
        .getAttribute("href")
    ).toBe("/?host=host-e3&feature=docker&dockerContainer=linux-qq-2")

    // 折叠与重新展开第一个机器分组（e3）
    const collapseButtons = screen.getAllByRole("button", { name: "收起" })
    fireEvent.click(collapseButtons[0])
    expect(screen.queryByText("糖有点多")).toBeNull()
    expect(screen.queryByText("官方 QQ 2 · 主力测试号")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "展开" }))
    expect(screen.getByText("糖有点多")).toBeTruthy()
    expect(screen.getByText("官方 QQ 2 · 主力测试号")).toBeTruthy()

    const joinButtons = screen.getAllByRole("button", { name: "加入分栏" })
    expect(joinButtons.length).toBe(3)

    fireEvent.click(joinButtons[0])
    await waitFor(() => {
      expect(screen.getByText("1 个分栏")).toBeTruthy()
      expect(mockFetchNapcatStatus).toHaveBeenCalledWith("napcat-2", "host-e3")
    })

    fireEvent.click(screen.getByRole("button", { name: "添加端" }))
    fireEvent.click(await screen.findByRole("menuitem", { name: /官方 QQ 2/ }))
    await waitFor(() => {
      expect(screen.getByText("2 个分栏")).toBeTruthy()
      expect(mockFetchLinuxQqSessions).toHaveBeenCalledWith(
        "linux-qq-2",
        "host-e3"
      )
    })

    fireEvent.click(screen.getByRole("button", { name: "添加端" }))
    fireEvent.click(
      await screen.findByRole("menuitem", { name: /Xiaomi MI 6/ })
    )
    await waitFor(() => {
      expect(screen.getByText("3 个分栏")).toBeTruthy()
      expect(screen.getByAltText("Xiaomi MI 6 实时画面")).toBeTruthy()
    })

    const stored = JSON.parse(
      window.localStorage.getItem("hostdeck.group-stage.slots") ?? "[]"
    ) as { id: string }[]
    expect(stored.map((item) => item.id)).toEqual([
      "napcat:host-e3:napcat-2",
      "linux-qq:host-e3:linux-qq-2",
      "android:192.168.1.89:5555",
    ])

    fireEvent.click(screen.getByRole("button", { name: "移除 e3 napcat-2" }))
    expect(screen.getByText("2 个分栏")).toBeTruthy()
  })

  it("不在编排台重复绑定 AI 角色，而是只读展示各 QQ 实例自身绑定的角色", async () => {
    mockFetchAiPersonasForHost.mockImplementation(async (hostId) => {
      if (hostId === "host-e3") {
        return {
          personas: [
            {
              id: "persona-late-wind",
              name: "晚风",
              shortName: "晚",
              avatarColor: "#3b82f6",
              badge: "主聊",
              origin: "both",
              tagline: "",
              gender: "男",
              age: 28,
              city: "杭州",
              occupation: "工程师",
              privacyStyle: "",
              stylePrompt: "自然聊天",
              antiBaitHint: "",
              inlineFaceHint: "",
              known: [],
              blindSpots: [],
              strengths: [],
              hobbies: [],
              catchphrases: [],
              keywords: [],
              examples: [],
              sourceNames: [],
              sourceAccounts: [],
              hourlyWeights: Array.from({ length: 24 }, () => 50),
              peakHours: "09:00-22:00",
              medianLen: 12,
              burstProb: 0.2,
              quoteProb: 0.2,
              stickerProb: 0.1,
              useInlineFaces: false,
              allowPeriod: false,
              defaultMood: "正常",
              createdAt: 1,
              updatedAt: 1,
            },
          ],
        }
      }
      return { personas: [] }
    })
    mockFetchLinuxQqInstances.mockResolvedValue({
      sampledAt: Date.now(),
      imageName: "freewind/linux-qq:latest",
      imageReady: true,
      instances: [
        {
          name: "linux-qq-2",
          displayName: "官方 QQ 2",
          image: "freewind/linux-qq:latest",
          state: "running",
          statusText: "Up 2 hours",
          cpuPercent: "1.2%",
          memoryUsage: "200MiB / 512MiB",
          vncPort: 5902,
          hostname: "linux-qq-2",
          restartPolicy: "always",
          geometry: "1024x768",
          memoryLimit: "768m",
          proxyUrl: null,
          instanceDir: null,
          machineId: null,
          aiPersonaId: "persona-late-wind",
          aiProviderId: "",
          aiModelId: "",
          aiThinkingLevel: "",
          notes: "",
        },
      ],
    })
    mockFetchGroupStageScenes.mockResolvedValue({
      scenes: [
        {
          id: "scene-1",
          name: "测试场景",
          targetGroupId: "",
          targetGroupName: "Freewind",
          rawMaterial: "",
          styleNotes: "",
          pacing: "normal",
          targetTurns: 10,
          providerId: "",
          modelId: "",
          thinkingLevel: "",
          slots: [
            {
              id: "linux-qq:host-e3:linux-qq-2",
              kind: "linux-qq",
              hostId: "host-e3",
              hostLabel: "e3",
              hostAddress: "192.168.1.123",
              instanceName: "linux-qq-2",
              displayName: "官方 QQ 2",
              state: "running",
              targetIdOverride: "",
            },
          ],
          createdAt: 1,
          updatedAt: 1,
          lineCount: 0,
          sentCount: 0,
          runStatus: "idle",
        },
      ],
    })
    mockFetchGroupStageScene.mockResolvedValue({
      scene: {
        id: "scene-1",
        name: "测试场景",
        targetGroupId: "",
        targetGroupName: "Freewind",
        rawMaterial: "",
        styleNotes: "",
        pacing: "normal",
        targetTurns: 10,
        providerId: "",
        modelId: "",
        thinkingLevel: "",
        slots: [
          {
            id: "linux-qq:host-e3:linux-qq-2",
            kind: "linux-qq",
            hostId: "host-e3",
            hostLabel: "e3",
            hostAddress: "192.168.1.123",
            instanceName: "linux-qq-2",
            displayName: "官方 QQ 2",
            state: "running",
            targetIdOverride: "",
          },
        ],
        createdAt: 1,
        updatedAt: 1,
      },
      lines: [],
      run: {
        status: "idle",
        dryRun: false,
        activeLineId: null,
        nextSendAt: null,
        startedAt: null,
        finishedAt: null,
        error: null,
        logs: [],
      },
    })

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    render(
      <QueryClientProvider client={qc}>
        <GlobalGroupStagePage />
      </QueryClientProvider>
    )

    await waitFor(() => {
      expect(mockFetchLinuxQqInstances).toHaveBeenCalledWith("host-e3")
      expect(mockFetchAiPersonasForHost).toHaveBeenCalledWith("host-e3")
      expect(screen.getByText("晚风 · 主聊")).toBeTruthy()
      expect(screen.getByText("晚风")).toBeTruthy()
    })
    expect(screen.queryByRole("combobox", { name: /关联 AI 角色/ })).toBeNull()
    expect(screen.queryByText("不绑定 AI 角色")).toBeNull()
    expect(screen.queryByPlaceholderText(/定位（/)).toBeNull()
    expect(
      screen.getByRole("link", { name: "去调整" }).getAttribute("href")
    ).toBe("/?host=host-e3&feature=linux-qq")
  })

  it("Docker 不可用（未安装/未运行/无权限）的主机在发现页静默跳过，真实故障才进错误框", async () => {
    mockFetchHosts.mockResolvedValue({
      local: {
        id: "local",
        instanceId: "local-1",
        displayName: "9700x-9.local",
        listenHost: "0.0.0.0",
        port: 51510,
        primaryIp: "192.168.1.59",
        expiresAt: null,
        icon: null,
        iconColor: null,
        networkKind: null,
        interfaces: [],
      },
      hosts: [
        {
          id: "host-no-docker",
          name: "ali-server",
          host: "10.100.0.5",
          port: 51510,
          source: "manual",
          instanceId: "ali-1",
          enabled: true,
          position: 0,
          expiresAt: null,
          icon: null,
          iconColor: null,
          networkKind: null,
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: "host-perm",
          name: "perm-box",
          host: "10.100.0.6",
          port: 51510,
          source: "manual",
          instanceId: "perm-1",
          enabled: true,
          position: 1,
          expiresAt: null,
          icon: null,
          iconColor: null,
          networkKind: null,
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: "host-boom",
          name: "boom-box",
          host: "10.100.0.7",
          port: 51510,
          source: "manual",
          instanceId: "boom-1",
          enabled: true,
          position: 2,
          expiresAt: null,
          icon: null,
          iconColor: null,
          networkKind: null,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      discovered: [],
      scannedSubnets: [],
      lastScannedAt: null,
      hostOrder: ["local", "host-no-docker", "host-perm", "host-boom"],
    })
    mockFetchHostsStatus.mockResolvedValue({
      checkedAt: Date.now(),
      localPlatform: "darwin",
      hosts: [
        {
          id: "host-no-docker",
          reachable: true,
          platform: "linux",
          latencyMs: 5,
        },
        { id: "host-perm", reachable: true, platform: "linux", latencyMs: 6 },
        { id: "host-boom", reachable: true, platform: "linux", latencyMs: 7 },
      ],
    })
    mockFetchDockerContainers.mockImplementation(async (hostId) => {
      if (hostId === "host-no-docker") {
        return {
          available: false,
          unavailableReason: "not_installed",
          unavailableMessage: "未安装 Docker，请先安装",
          skipped: [],
          containers: [],
        }
      }
      if (hostId === "host-perm") {
        return {
          available: false,
          unavailableReason: "permission_denied",
          unavailableMessage: "没有访问 Docker 的权限",
          skipped: [],
          containers: [],
        }
      }
      if (hostId === "host-boom") {
        throw new Error("命令超时")
      }
      return {
        available: true,
        unavailableReason: null,
        unavailableMessage: null,
        skipped: [],
        containers: [],
      }
    })

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    render(
      <QueryClientProvider client={qc}>
        <GlobalGroupStagePage />
      </QueryClientProvider>
    )

    await waitFor(() => {
      expect(screen.getByText("部分主机或设备发现失败")).toBeTruthy()
      expect(
        screen.getByText(/boom-box Docker 发现失败：命令超时/)
      ).toBeTruthy()
      expect(screen.getByText("ali-server")).toBeTruthy()
      expect(screen.getByText("perm-box")).toBeTruthy()
      expect(screen.getByText("boom-box")).toBeTruthy()
      expect(
        screen.getByRole("img", { name: "ali-server 未安装 Docker，请先安装" })
      ).toBeTruthy()
      expect(
        screen.getByRole("img", { name: "perm-box 没有访问 Docker 的权限" })
      ).toBeTruthy()
      expect(
        screen.getByRole("img", { name: "boom-box 命令超时" })
      ).toBeTruthy()
    })
    expect(screen.queryByText("部分主机 Docker 当前不可用")).toBeNull()
  })
})
