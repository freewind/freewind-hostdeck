// @vitest-environment jsdom
import type {
  PiDaemonProcessDetail,
  PiDaemonProcessInfo,
  PiDaemonStatus,
} from "@shared/api-contract"
import {
  controlPiDaemonService,
  fetchPiDaemonProcess,
  fetchPiDaemonProcesses,
  fetchPiDaemonStatus,
  fetchSystemServiceLogs,
  rpcPiDaemonProcess,
  stopPiDaemonProcess,
  subscribePiDaemonEvents,
} from "@shared/client-api"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { PiDaemonPage } from "./PiDaemonPage"

vi.mock("@shared/client-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/client-api")>()
  return {
    ...actual,
    fetchPiDaemonStatus: vi.fn(),
    fetchPiDaemonProcesses: vi.fn(),
    fetchPiDaemonProcess: vi.fn(),
    rpcPiDaemonProcess: vi.fn(),
    abortPiDaemonProcess: vi.fn(),
    stopPiDaemonProcess: vi.fn(),
    controlPiDaemonService: vi.fn(),
    subscribePiDaemonEvents: vi.fn(),
    fetchSystemServiceLogs: vi.fn(),
  }
})

vi.mock("@web/hooks/use-pwa-status", () => ({
  usePwaStatus: () => ({ online: true }),
}))

const onlineStatus: PiDaemonStatus = {
  baseUrl: "http://127.0.0.1:56435",
  port: 56435,
  reachable: true,
  error: null,
  health: { ok: true, pid: 111, processCount: 2 },
  service: {
    label: "com.freewind.pi-harness.daemon",
    plistPath:
      "/Users/me/Library/LaunchAgents/com.freewind.pi-harness.daemon.plist",
    plistExists: true,
    loaded: true,
    running: true,
    pid: 4321,
    lastExitCode: null,
  },
}

const alpha: PiDaemonProcessInfo = {
  id: "proc-alpha",
  pid: 2222,
  cwd: "/Users/me/alpha",
  sessionId: "sess-alpha",
  sessionFile: "/tmp/sess-alpha.jsonl",
  bridgePort: 6001,
  startedAt: Date.now() - 65_000,
  alive: true,
  exitReason: null,
  seq: 12,
}

const beta: PiDaemonProcessInfo = {
  id: "proc-beta",
  pid: 3333,
  cwd: "/Users/me/beta",
  sessionId: "sess-beta",
  sessionFile: "",
  bridgePort: null,
  startedAt: Date.now() - 3_600_000,
  alive: true,
  exitReason: null,
  seq: 4,
}

const alphaDetail: PiDaemonProcessDetail = {
  process: alpha,
  latestStatuses: [
    { statusKey: "harness.bridge", statusText: '{"port":6001}' },
  ],
  turnEvents: [{ seq: 3, event: { type: "agent_start" } }],
}

const renderPage = () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <PiDaemonPage />
    </QueryClientProvider>
  )
}

describe("PiDaemonPage", () => {
  beforeEach(() => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation(() => ({
        matches: true,
        media: "",
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    })
    vi.mocked(subscribePiDaemonEvents).mockImplementation(async (options) => {
      options.onOpen?.()
      await new Promise<void>((resolve) => {
        if (options.signal.aborted) {
          resolve()
          return
        }
        options.signal.addEventListener("abort", () => resolve(), {
          once: true,
        })
      })
    })
  })

  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it("展示服务状态与进程列表，可按关键词筛选并打开详情与按需 RPC", async () => {
    vi.mocked(fetchPiDaemonStatus).mockResolvedValue(onlineStatus)
    vi.mocked(fetchPiDaemonProcesses).mockResolvedValue({
      processes: [alpha, beta],
    })
    vi.mocked(fetchPiDaemonProcess).mockResolvedValue(alphaDetail)
    vi.mocked(rpcPiDaemonProcess).mockResolvedValue({
      method: "getState",
      data: { sessionId: "sess-alpha", isStreaming: false },
    })

    const user = userEvent.setup()
    renderPage()

    expect(await screen.findByText("在线")).toBeTruthy()
    expect(await screen.findByText("/Users/me/alpha")).toBeTruthy()
    expect(screen.getByText("proc-alpha")).toBeTruthy()
    expect(screen.getByText("/Users/me/beta")).toBeTruthy()
    expect(screen.getByText("共 2 个 · 运行中 2 个")).toBeTruthy()

    await user.type(screen.getByLabelText("搜索托管进程"), "sess-beta")
    expect(screen.queryByText("/Users/me/alpha")).toBeNull()
    expect(screen.getByText("/Users/me/beta")).toBeTruthy()

    await user.clear(screen.getByLabelText("搜索托管进程"))
    await user.click(
      screen.getByRole("button", { name: "查看进程 /Users/me/alpha 详情" })
    )

    const sheet = await screen.findByRole("dialog")
    expect(within(sheet).getByText("Pi 进程详情")).toBeTruthy()
    await waitFor(() =>
      expect(fetchPiDaemonProcess).toHaveBeenCalledWith("proc-alpha")
    )
    expect(await within(sheet).findByText("/tmp/sess-alpha.jsonl")).toBeTruthy()

    await user.click(within(sheet).getByRole("button", { name: /读取状态/ }))
    expect(await within(sheet).findByText(/isStreaming/)).toBeTruthy()
    expect(rpcPiDaemonProcess).toHaveBeenCalledWith(
      "proc-alpha",
      "getState",
      []
    )
    expect(await screen.findByText("实时")).toBeTruthy()
  })

  it("确认后停止进程并关闭详情", async () => {
    vi.mocked(fetchPiDaemonStatus).mockResolvedValue(onlineStatus)
    vi.mocked(fetchPiDaemonProcesses).mockResolvedValue({
      processes: [alpha],
    })
    vi.mocked(fetchPiDaemonProcess).mockResolvedValue(alphaDetail)
    vi.mocked(stopPiDaemonProcess).mockResolvedValue({
      message: "已停止进程 proc-alpha",
    })

    const user = userEvent.setup()
    renderPage()

    await user.click(
      await screen.findByRole("button", {
        name: "查看进程 /Users/me/alpha 详情",
      })
    )
    await waitFor(async () => {
      expect(fetchPiDaemonProcess).toHaveBeenCalledWith("proc-alpha")
      expect(await screen.findByRole("dialog")).toBeTruthy()
    })
    const sheet = await screen.findByRole("dialog")
    await within(sheet).findByText("Pi 进程详情")

    await user.click(within(sheet).getByRole("button", { name: "停止进程" }))
    const dialog = await screen.findByRole("alertdialog")
    expect(within(dialog).getByText("停止进程？")).toBeTruthy()
    expect(stopPiDaemonProcess).not.toHaveBeenCalled()

    await user.click(within(dialog).getByRole("button", { name: "停止进程" }))
    await waitFor(() =>
      expect(stopPiDaemonProcess).toHaveBeenCalledWith("proc-alpha")
    )
  })

  it("SSE 事件到达时刷新已打开的进程详情", async () => {
    vi.mocked(fetchPiDaemonStatus).mockResolvedValue(onlineStatus)
    vi.mocked(fetchPiDaemonProcesses).mockResolvedValue({ processes: [alpha] })
    vi.mocked(fetchPiDaemonProcess).mockResolvedValue(alphaDetail)
    let handlers: Parameters<typeof subscribePiDaemonEvents>[0] | null = null
    vi.mocked(subscribePiDaemonEvents).mockImplementation(async (options) => {
      handlers = options
      options.onOpen?.()
      await new Promise<void>((resolve) => {
        if (options.signal.aborted) {
          resolve()
          return
        }
        options.signal.addEventListener("abort", () => resolve(), {
          once: true,
        })
      })
    })

    const user = userEvent.setup()
    renderPage()

    await user.click(
      await screen.findByRole("button", {
        name: "查看进程 /Users/me/alpha 详情",
      })
    )
    const sheet = await screen.findByRole("dialog")
    await within(sheet).findByText("Pi 进程详情")
    await waitFor(() => expect(fetchPiDaemonProcess).toHaveBeenCalledTimes(1))

    await act(async () => {
      handlers?.onEvent({
        type: "pi_event",
        processId: "proc-alpha",
        sessionId: "sess-alpha",
        seq: 5,
        event: { type: "agent_start" },
      })
    })
    await waitFor(() => expect(fetchPiDaemonProcess).toHaveBeenCalledTimes(2))
  })

  it("压缩会话上下文需二次确认", async () => {
    vi.mocked(fetchPiDaemonStatus).mockResolvedValue(onlineStatus)
    vi.mocked(fetchPiDaemonProcesses).mockResolvedValue({ processes: [alpha] })
    vi.mocked(fetchPiDaemonProcess).mockResolvedValue(alphaDetail)
    vi.mocked(rpcPiDaemonProcess).mockResolvedValue({
      method: "compact",
      data: { tokensBefore: 1000 },
    })

    const user = userEvent.setup()
    renderPage()

    await user.click(
      await screen.findByRole("button", {
        name: "查看进程 /Users/me/alpha 详情",
      })
    )
    const sheet = await screen.findByRole("dialog")
    await within(sheet).findByText("Pi 进程详情")

    await user.click(within(sheet).getByRole("button", { name: "压缩上下文" }))
    const dialog = await screen.findByRole("alertdialog")
    expect(within(dialog).getByText("压缩会话上下文？")).toBeTruthy()
    expect(rpcPiDaemonProcess).not.toHaveBeenCalled()

    await user.click(within(dialog).getByRole("button", { name: "压缩上下文" }))
    await waitFor(() =>
      expect(rpcPiDaemonProcess).toHaveBeenCalledWith(
        "proc-alpha",
        "compact",
        []
      )
    )
  })

  it("打开日志抽屉时读取 daemon 的 stderr 日志", async () => {
    vi.mocked(fetchPiDaemonStatus).mockResolvedValue(onlineStatus)
    vi.mocked(fetchPiDaemonProcesses).mockResolvedValue({ processes: [] })
    vi.mocked(fetchSystemServiceLogs).mockResolvedValue({
      label: "com.freewind.pi-harness.daemon",
      domain: "user",
      stream: "stderr",
      path: "/tmp/pi-harness-daemon.stderr.log",
      exists: true,
      size: 128,
      modified: 1_700_000_000,
      truncated: false,
      content: "daemon error line",
    })

    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole("button", { name: "查看日志" }))
    expect(await screen.findByText("pi-daemon 日志")).toBeTruthy()
    expect(
      await screen.findByText(/\/tmp\/pi-harness-daemon\.stderr\.log/)
    ).toBeTruthy()
    expect(fetchSystemServiceLogs).toHaveBeenCalledWith(
      {
        label: "com.freewind.pi-harness.daemon",
        domain: "user",
        stream: "stderr",
        lines: 300,
      },
      expect.objectContaining({ signal: expect.anything() })
    )
  })

  it("daemon 离线时展示离线状态且不请求进程列表", async () => {
    vi.mocked(fetchPiDaemonStatus).mockResolvedValue({
      ...onlineStatus,
      reachable: false,
      error: "无法连接 pi-daemon（http://127.0.0.1:56435）：fetch failed",
      health: null,
    })

    renderPage()

    expect(await screen.findByText("pi-daemon 离线")).toBeTruthy()
    expect(await screen.findByText("无法读取托管进程")).toBeTruthy()
    expect(fetchPiDaemonProcesses).not.toHaveBeenCalled()
  })

  it("服务停止需二次确认并携带请求标识调用", async () => {
    vi.mocked(fetchPiDaemonStatus).mockResolvedValue(onlineStatus)
    vi.mocked(fetchPiDaemonProcesses).mockResolvedValue({ processes: [] })
    vi.mocked(controlPiDaemonService).mockResolvedValue({
      kind: "completed",
      status: 200,
      body: { message: "已停止 pi-daemon 服务" },
    })

    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole("button", { name: "停止服务" }))
    const dialog = await screen.findByRole("alertdialog")
    expect(within(dialog).getByText("停止 pi-daemon 服务？")).toBeTruthy()
    expect(controlPiDaemonService).not.toHaveBeenCalled()

    await user.click(within(dialog).getByRole("button", { name: "停止服务" }))
    await waitFor(() => expect(controlPiDaemonService).toHaveBeenCalled())
    const [requestId, body] =
      vi.mocked(controlPiDaemonService).mock.calls[0] ?? []
    expect(typeof requestId).toBe("string")
    expect(body).toEqual({ action: "stop" })
  })
})
