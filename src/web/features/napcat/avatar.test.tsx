// @vitest-environment jsdom
import type {
  NapcatContactsResponse,
  NapcatMessagesQuery,
  NapcatMessagesResponse,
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
  within,
} from "@testing-library/react"
import { QqAvatar } from "@web/components/qq"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { getAvatarFallbackText, getQqAvatarUrl, isSelfAccount } from "./avatar"
import { NapcatInstanceColumn } from "./NapcatInstanceColumn"

const mockFetchStatus =
  vi.fn<(instance?: string) => Promise<NapcatStatusResponse>>()
const mockFetchContacts =
  vi.fn<(instance?: string) => Promise<NapcatContactsResponse>>()
const mockFetchSettings =
  vi.fn<(instance?: string) => Promise<NapcatSettings>>()
const mockFetchMessages =
  vi.fn<(query: NapcatMessagesQuery) => Promise<NapcatMessagesResponse>>()

vi.mock("@shared/client-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/client-api")>()
  return {
    ...actual,
    fetchNapcatStatus: (instance?: string) => mockFetchStatus(instance),
    fetchNapcatContacts: (instance?: string) => mockFetchContacts(instance),
    fetchNapcatSettings: (instance?: string) => mockFetchSettings(instance),
    fetchNapcatMessages: (query: NapcatMessagesQuery) =>
      mockFetchMessages(query),
  }
})

afterEach(cleanup)

describe("napcat avatar & self helpers", () => {
  it("按类型构造 qlogo 头像直链并过滤非法 ID", () => {
    expect(getQqAvatarUrl("private", "3536087600")).toBe(
      "https://q1.qlogo.cn/g?b=qq&nk=3536087600&s=100"
    )
    expect(getQqAvatarUrl("private", " 23246779 ", 640)).toBe(
      "https://q1.qlogo.cn/g?b=qq&nk=23246779&s=640"
    )
    expect(getQqAvatarUrl("group", "123456")).toBe(
      "https://p.qlogo.cn/gh/123456/123456/100"
    )
    expect(getQqAvatarUrl("private", "")).toBeNull()
    expect(getQqAvatarUrl("private", "abc")).toBeNull()
    expect(getQqAvatarUrl("group", null)).toBeNull()
  })

  it("仅在私聊且 QQ 号匹配 selfId 时判定为本人", () => {
    expect(isSelfAccount("private", "3536087600", "3536087600")).toBe(true)
    expect(isSelfAccount("private", " 3536087600 ", "3536087600")).toBe(true)
    expect(isSelfAccount("private", "23246779", "3536087600")).toBe(false)
    expect(isSelfAccount("group", "3536087600", "3536087600")).toBe(false)
    expect(isSelfAccount("private", "3536087600", null)).toBe(false)
    expect(isSelfAccount("private", "abc", "abc")).toBe(false)
  })

  it("生成兜底文字", () => {
    expect(getAvatarFallbackText("糖有点多", "3536087600")).toBe("糖")
    expect(getAvatarFallbackText("freewind", "23246779")).toBe("F")
    expect(getAvatarFallbackText("", "23246779")).toBe("79")
    expect(getAvatarFallbackText("", "")).toBe("?")
  })
})

describe("QqAvatar", () => {
  it("渲染真实头像 img 并支持 no-referrer、懒加载及加载失败兜底", () => {
    const { container } = render(
      <QqAvatar
        src={getQqAvatarUrl("private", "23246779")}
        name="Freewind"
        fallbackText="23246779"
        size="md"
      />
    )
    const img = container.querySelector("img")
    expect(img).not.toBeNull()
    expect(img?.getAttribute("src")).toBe(
      "https://q1.qlogo.cn/g?b=qq&nk=23246779&s=100"
    )
    expect(img?.getAttribute("referrerpolicy")).toBe("no-referrer")
    expect(img?.getAttribute("loading")).toBe("lazy")
    expect(screen.getByText("F")).toBeTruthy()

    if (img) fireEvent.error(img)
    expect(img?.hasAttribute("data-error")).toBe(true)
    expect(screen.getByText("F")).toBeTruthy()
  })

  it("无有效 ID 时仅渲染兜底内容", () => {
    const { container } = render(
      <QqAvatar
        src={null}
        name="napcat-2"
        fallbackIcon={<span data-testid="bot-fallback">B</span>}
      />
    )
    expect(container.querySelector("img")).toBeNull()
    expect(screen.getByTestId("bot-fallback")).toBeTruthy()
  })
})

describe("NapcatInstanceColumn 本人 badge 与真实头像", () => {
  beforeEach(() => {
    mockFetchStatus.mockResolvedValue({
      instance: "napcat-2",
      sampledAt: Date.now(),
      baseUrl: "http://127.0.0.1:3002",
      source: "auto-discovered",
      connected: true,
      wsConnected: true,
      wsError: null,
      selfId: "3536087600",
      nickname: "糖有点多",
      online: true,
      good: true,
      error: null,
      instanceDir: null,
      webUiUrl: null,
      autoLoginAccount: "3536087600",
    })
    mockFetchSettings.mockResolvedValue({
      baseUrl: "http://127.0.0.1:3002",
      wsUrl: "ws://127.0.0.1:3003",
      accessToken: "",
      source: "auto-discovered",
      aiProviderId: "",
      aiModelId: "",
      aiThinkingLevel: "",
      aiPersonaId: "",
      aiSystemPrompt: "",
      autoReplyPrivate: false,
      autoReplyGroup: false,
    })
    mockFetchContacts.mockResolvedValue({
      sampledAt: Date.now(),
      friends: [
        { userId: "3536087600", nickname: "糖有点多", remark: "" },
        { userId: "23246779", nickname: "Freewind", remark: "" },
      ],
      groups: [
        {
          groupId: "123456",
          groupName: "测试群",
          memberCount: 20,
          maxMemberCount: 200,
        },
      ],
    })
    mockFetchMessages.mockImplementation(async (query) => ({
      sampledAt: Date.now(),
      type: query.type,
      targetId: query.targetId,
      messages: [
        {
          messageId: "m1",
          time: 1700000000000,
          senderId: "3536087600",
          senderName: "糖有点多",
          isSelf: true,
          text: "你好",
        },
        {
          messageId: "m2",
          time: 1700000001000,
          senderId: "23246779",
          senderName: "Freewind",
          isSelf: false,
          text: "收到",
        },
      ],
      note: null,
    }))
  })

  it("栏头、下拉列表、会话头部与对话气泡均渲染真实头像且仅本人显示「本人」badge", async () => {
    const qc = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })
    const { container } = render(
      <QueryClientProvider client={qc}>
        <NapcatInstanceColumn
          instance={{
            name: "napcat-2",
            displayName: "糖有点多 3536087600",
            state: "running",
            instanceDir: null,
            webUiUrl: null,
          }}
        />
      </QueryClientProvider>
    )

    await waitFor(() => {
      expect(
        container.querySelector(
          'img[src="https://q1.qlogo.cn/g?b=qq&nk=3536087600&s=100"]'
        )
      ).not.toBeNull()
    })

    const input = screen.getByLabelText("napcat-2 选择好友或群聊")
    await waitFor(() => {
      expect(input.getAttribute("placeholder")).toContain("选择好友 (2)")
    })

    fireEvent.keyDown(input, { key: "ArrowDown" })

    const selfOption = (await screen.findByText("好友 · 3536087600")).closest(
      '[role="option"]'
    ) as HTMLElement
    const friendOption = screen
      .getByText("好友 · 23246779")
      .closest('[role="option"]') as HTMLElement
    const groupOption = screen
      .getByText("群聊 · 123456 · 20 人")
      .closest('[role="option"]') as HTMLElement

    expect(within(selfOption).getByText("本人")).toBeTruthy()
    expect(
      selfOption.querySelector(
        'img[src="https://q1.qlogo.cn/g?b=qq&nk=3536087600&s=100"]'
      )
    ).not.toBeNull()

    expect(within(friendOption).queryByText("本人")).toBeNull()
    expect(
      friendOption.querySelector(
        'img[src="https://q1.qlogo.cn/g?b=qq&nk=23246779&s=100"]'
      )
    ).not.toBeNull()

    expect(within(groupOption).queryByText("本人")).toBeNull()
    expect(
      groupOption.querySelector(
        'img[src="https://p.qlogo.cn/gh/123456/123456/100"]'
      )
    ).not.toBeNull()

    // 选中本人后，会话头部显示「本人」badge，且消息气泡含双方真实头像
    fireEvent.click(selfOption)
    await waitFor(() => {
      expect(screen.getByText("收到")).toBeTruthy()
    })
    expect(screen.getByText("本人")).toBeTruthy()
    expect(
      container.querySelectorAll(
        'img[src="https://q1.qlogo.cn/g?b=qq&nk=3536087600&s=100"]'
      ).length
    ).toBeGreaterThanOrEqual(3)
    expect(
      container.querySelector(
        'img[src="https://q1.qlogo.cn/g?b=qq&nk=23246779&s=100"]'
      )
    ).not.toBeNull()
  })

  it("实例卡片右上角下拉菜单展示相关后台链接并在新标签页打开", async () => {
    mockFetchSettings.mockResolvedValue({
      baseUrl: "http://127.0.0.1:3002",
      wsUrl: "ws://127.0.0.1:3003",
      accessToken: "tok_123",
      source: "auto-discovered",
      aiProviderId: "",
      aiModelId: "",
      aiThinkingLevel: "",
      aiPersonaId: "",
      aiSystemPrompt: "",
      autoReplyPrivate: false,
      autoReplyGroup: false,
    })

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    render(
      <QueryClientProvider client={qc}>
        <NapcatInstanceColumn
          instance={{
            name: "napcat-2",
            displayName: "糖有点多",
            state: "running",
            instanceDir: "/home/freewind/napcat/instances/2",
            webUiUrl: "http://127.0.0.1:6100/webui?token=abc",
          }}
        />
      </QueryClientProvider>
    )

    const trigger = await screen.findByRole("button", {
      name: "napcat-2 后台链接",
    })
    fireEvent.click(trigger)

    const webUiLink = await screen.findByRole("menuitem", {
      name: "NapCat WebUI 登录",
    })
    expect(webUiLink.tagName).toBe("A")
    expect(webUiLink.getAttribute("href")).toBe(
      "http://localhost:6100/webui?token=abc"
    )
    expect(webUiLink.getAttribute("target")).toBe("_blank")
    expect(webUiLink.getAttribute("rel")).toBe("noreferrer")

    await waitFor(() => {
      const httpLink = screen.getByRole("menuitem", {
        name: /OneBot11 HTTP 状态/,
      })
      expect(httpLink.tagName).toBe("A")
      expect(httpLink.getAttribute("href")).toBe(
        "http://localhost:3002/get_status?access_token=tok_123"
      )
      expect(httpLink.getAttribute("target")).toBe("_blank")
      expect(httpLink.textContent).toContain("http://localhost:3002/get_status")
      expect(httpLink.textContent).not.toContain("tok_123")
    })

    const dockerLink = screen.getByRole("menuitem", { name: "Docker 容器" })
    expect(dockerLink.getAttribute("href")).toBe(
      "/?feature=docker&dockerContainer=napcat-2"
    )
    expect(dockerLink.getAttribute("target")).toBe("_blank")

    const personasLink = screen.getByRole("menuitem", { name: "AI 角色定义" })
    expect(personasLink.getAttribute("href")).toBe("/?feature=ai-personas")
    expect(personasLink.getAttribute("target")).toBe("_blank")

    const piLink = screen.getByRole("menuitem", { name: "Pi Agent 模型" })
    expect(piLink.getAttribute("href")).toBe("/?feature=pi")
    expect(piLink.getAttribute("target")).toBe("_blank")
  })
})
