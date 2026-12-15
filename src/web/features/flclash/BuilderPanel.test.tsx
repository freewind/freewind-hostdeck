// @vitest-environment jsdom
import type {
  FlClashBuilderOverview,
  FlClashProfileApplyResponse,
  FlClashProfilePreview,
} from "@shared/api-contract"
import {
  applyFlClashProfile,
  importFlClashBuilderRuntime,
  previewFlClashProfile,
} from "@shared/client-api"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { BuilderPanel } from "./BuilderPanel"

const sampleOverview: FlClashBuilderOverview = {
  clientKind: "mihomo",
  configPath: "/home/freewind/.config/mihomo/config.yaml",
  writable: true,
  activeProfileId: "runtime-default",
  lastAppliedAt: 1700000000,
  lastBackupPath: "/home/freewind/.config/mihomo/config.yaml.bak.1",
  subscriptions: [
    {
      id: "Kitty Network",
      url: "https://sub.example.com/kitty",
      interval: 3600,
      filter: "",
      excludeFilter: "(剩余流量|到期)",
      healthCheckEnabled: true,
      healthCheckUrl: "https://www.gstatic.com/generate_204",
      healthCheckInterval: 600,
      filePath: "",
      createdAt: 1700000000,
      updatedAt: 1700000000,
    },
  ],
  proxyGroups: [
    {
      name: "自动选择",
      type: "url-test",
      use: ["Kitty Network"],
      proxies: [],
      filter: "",
      excludeFilter: "",
      url: "https://www.gstatic.com/generate_204",
      interval: 300,
      tolerance: 50,
      lazy: false,
      createdAt: 1700000000,
      updatedAt: 1700000000,
    },
  ],
  ruleSets: [
    {
      slug: "ai-rules",
      name: "AI 规则",
      description: "",
      defaultTarget: "自动选择",
      rules: [{ type: "DOMAIN-SUFFIX", value: "openai.com" }],
      localFilePath: "/tmp/ai-rules.yaml",
      createdAt: 1700000000,
      updatedAt: 1700000000,
    },
  ],
  profiles: [
    {
      id: "runtime-default",
      name: "路由器当前方案",
      description: "基线方案",
      subscriptionIds: ["Kitty Network"],
      proxyGroupNames: ["自动选择"],
      ruleSetBindings: [{ slug: "ai-rules", target: null }],
      matchTarget: "自动选择",
      createdAt: 1700000000,
      updatedAt: 1700000000,
      lastAppliedAt: 1700000000,
    },
    {
      id: "backup-plan",
      name: "精简备用方案",
      description: "",
      subscriptionIds: ["Kitty Network"],
      proxyGroupNames: ["自动选择"],
      ruleSetBindings: [],
      matchTarget: "自动选择",
      createdAt: 1700000000,
      updatedAt: 1700000000,
      lastAppliedAt: null,
    },
  ],
}

let currentOverview: FlClashBuilderOverview = sampleOverview

vi.mock("@shared/client-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/client-api")>()
  return {
    ...actual,
    fetchFlClashBuilder: vi.fn(async () => currentOverview),
    importFlClashBuilderRuntime: vi.fn(async () => ({
      message: "已导入 1 个订阅",
      importedSubscriptions: 1,
      importedGroups: 1,
      importedRuleSets: 1,
      profileId: "runtime-default",
    })),
    previewFlClashProfile: vi.fn(
      async (): Promise<FlClashProfilePreview> => ({
        profileId: "backup-plan",
        profileName: "精简备用方案",
        providerCount: 1,
        groupCount: 1,
        ruleCount: 1,
        warnings: [],
        previewYaml: "mode: rule\nrules:\n  - MATCH,自动选择\n",
      })
    ),
    applyFlClashProfile: vi.fn(
      async (): Promise<FlClashProfileApplyResponse> => ({
        message: "已切换至方案「精简备用方案」并热重载 Mihomo",
        profileId: "backup-plan",
        configPath: "/home/freewind/.config/mihomo/config.yaml",
        backupPath: "/home/freewind/.config/mihomo/config.yaml.bak.2",
        reloaded: true,
        appliedAt: 1700000100,
      })
    ),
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

describe("BuilderPanel", () => {
  it("展示组装方案并支持预览 YAML 与二次确认后启用热重载", async () => {
    const user = userEvent.setup()
    renderWithClient(<BuilderPanel onOpenRuleSets={vi.fn()} />)

    await screen.findByText("路由器当前方案")
    expect(screen.getByText("当前启用")).toBeTruthy()

    const previewButtons = screen.getAllByRole("button", { name: "预览 YAML" })
    await user.click(previewButtons[1])
    await waitFor(() => {
      expect(previewFlClashProfile).toHaveBeenCalledWith("backup-plan")
    })
    await screen.findByText(/组装配置预览 · 精简备用方案/)
    await user.keyboard("{Escape}")

    await user.click(screen.getByRole("button", { name: "启用并热重载" }))
    await screen.findByText(/确认切换到方案「精简备用方案」并热重载？/)
    await user.click(screen.getByRole("button", { name: "确认写入并热重载" }))

    await waitFor(() => {
      expect(applyFlClashProfile).toHaveBeenCalledWith("backup-plan")
    })
  })

  it("空状态下支持一键从运行配置导入，桌面端 FlClash 禁用写回热重载", async () => {
    currentOverview = {
      clientKind: "flclash",
      configPath: "/Users/test/flclash/config.yaml",
      writable: false,
      activeProfileId: null,
      lastAppliedAt: null,
      lastBackupPath: null,
      subscriptions: [],
      proxyGroups: [],
      ruleSets: [],
      profiles: [
        {
          id: "desktop-test",
          name: "桌面测试方案",
          description: "",
          subscriptionIds: [],
          proxyGroupNames: [],
          ruleSetBindings: [],
          matchTarget: "DIRECT",
          createdAt: 1700000000,
          updatedAt: 1700000000,
          lastAppliedAt: null,
        },
      ],
    }

    const user = userEvent.setup()
    renderWithClient(<BuilderPanel onOpenRuleSets={vi.fn()} />)

    await screen.findByText("桌面端仅支持组装与预览")
    const applyBtn = screen.getByRole("button", { name: "启用并热重载" })
    expect((applyBtn as HTMLButtonElement).disabled).toBe(true)

    // 先触发 reimport（因为已有 1 个 profile，会弹二次确认）
    await user.click(screen.getByRole("button", { name: "从运行配置导入" }))
    await screen.findByText("确认从运行配置重新导入？")
    await user.click(screen.getByRole("button", { name: "确认重新导入" }))
    await waitFor(() => {
      expect(importFlClashBuilderRuntime).toHaveBeenCalledTimes(1)
    })
  })
})
