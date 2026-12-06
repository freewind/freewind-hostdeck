import { describe, expect, it } from "vitest"
import { createSeededRng } from "../../_shared/invariants"
import { createMcpServersStore, isServerBusy } from "../src/mcpServersMachine"
import type { McpServer } from "../src/protocol"
import type { McpServersEvent } from "../src/types"
import { deriveMcpServersView } from "../src/view"

const makeServer = (overrides: {
  id: string
  name: string
  transport: "stdio" | "http"
  enabled?: boolean
  state?: McpServer["status"]["state"]
  hasCapabilities?: boolean
}): McpServer => ({
  config: {
    id: overrides.id,
    name: overrides.name,
    description: "",
    transport: overrides.transport,
    command: overrides.transport === "stdio" ? "node" : "",
    args: overrides.transport === "stdio" ? ["server.js"] : [],
    cwd: null,
    env: [],
    url: overrides.transport === "http" ? "https://example.com/mcp" : "",
    headers: [],
    enabled: overrides.enabled ?? true,
    tags: [],
    timeoutSeconds: null,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
  },
  status: {
    state: overrides.state ?? "disconnected",
    connectedAt: overrides.state === "connected" ? 1_700_000_001_000 : null,
    lastError: overrides.state === "failed" ? "连接超时" : null,
  },
  serverInfo:
    overrides.state === "connected"
      ? {
          name: overrides.name,
          version: "1.0.0",
          protocolVersion: "2025-03-26",
        }
      : null,
  capabilities: overrides.hasCapabilities
    ? {
        tools: [
          {
            name: "read_data",
            title: "只读查询",
            description: "",
            inputSchema: { type: "object", properties: {}, required: [] },
            annotations: {
              readOnly: true,
              destructive: false,
              idempotent: true,
            },
          },
          {
            name: "danger_op",
            title: "危险写入",
            description: "",
            inputSchema: { type: "object", properties: {}, required: [] },
            annotations: {
              readOnly: false,
              destructive: true,
              idempotent: false,
            },
          },
        ],
        resources: [],
        resourceTemplates: [],
        prompts: [],
        fetchedAt: 1_700_000_001_000,
      }
    : null,
})

const checkInvariants = (store: ReturnType<typeof createMcpServersStore>) => {
  const state = store.getState()
  const view = deriveMcpServersView(state)

  // 1. 互斥弹窗不变量：同一时刻最多打开 1 个弹窗
  const openModalCount = [
    view.ServerFormDialog.open,
    view.DeleteServerConfirmDialog.open,
    view.DestructiveToolConfirmDialog.open,
  ].filter(Boolean).length
  expect(openModalCount).toBeLessThanOrEqual(1)

  // 2. 选中的服务器不悬空
  if (state.selectedServerId !== null) {
    expect(state.servers.map((s) => s.config.id)).toContain(
      state.selectedServerId
    )
  }

  // 3. 停用服务器不允许连接，也不会处于 connecting
  for (const server of state.servers) {
    if (!server.config.enabled) {
      expect(server.status.state).not.toBe("connecting")
    }
  }

  // 4. 正在连接/断开的服务器必须禁用编辑与删除按钮
  if (
    view.selectedServer &&
    isServerBusy(state, view.selectedServer.config.id)
  ) {
    expect(view.EditServerButton.disabled).toBe(true)
    expect(view.DeleteServerButton.disabled).toBe(true)
  }

  // 5. 未连接服务器不可调用能力（callDisabledReason 非空）
  if (view.selectedServer && view.selectedServer.status.state !== "connected") {
    expect(view.callDisabledReason).not.toBeNull()
  }

  // 6. 非 stdio 服务器或非 records 分区绝不展示子进程日志面板
  if (
    view.selectedServer?.config.transport !== "stdio" ||
    state.activeTab !== "records"
  ) {
    expect(view.ServerLogsPanel.visible).toBe(false)
  }

  // 7. 破坏性工具确认框未提交时，不能已启动该危险工具的 busyToolCall
  if (
    state.overlay.kind === "destructiveToolConfirm" &&
    !state.overlay.submitting
  ) {
    expect(state.busyToolCall).toBeNull()
  }
}

describe("MCP Servers state machine invariants", () => {
  it("无意义事件保持状态引用不变且不触发订阅", () => {
    const store = createMcpServersStore()
    let notified = 0
    store.subscribe(() => {
      notified += 1
    })

    const before = store.getState()
    expect(store.dispatch({ type: "CLOSE_OVERLAY" })).toBe(before)
    expect(store.dispatch({ type: "SELECT_SERVER", serverId: null })).toBe(
      before
    )
    expect(store.dispatch({ type: "SELECT_TAB", tab: "tools" })).toBe(before)
    expect(notified).toBe(0)
  })

  it("确定性伪随机事件流每步保持不变量", () => {
    const stdioConnected = makeServer({
      id: "srv-stdio",
      name: "alpha-stdio",
      transport: "stdio",
      state: "connected",
      hasCapabilities: true,
    })
    const httpDisconnected = makeServer({
      id: "srv-http",
      name: "beta-http",
      transport: "http",
      state: "disconnected",
      hasCapabilities: true,
    })
    const disabledServer = makeServer({
      id: "srv-off",
      name: "gamma-disabled",
      transport: "stdio",
      enabled: false,
      state: "disconnected",
    })

    const store = createMcpServersStore({
      loadStatus: "ready",
      servers: [stdioConnected, httpDisconnected, disabledServer],
      selectedServerId: "srv-stdio",
    })

    const pool: readonly McpServersEvent[] = [
      { type: "SET_SERVER_KEYWORD", keyword: "alpha" },
      { type: "SET_SERVER_KEYWORD", keyword: "" },
      { type: "SET_TOOL_KEYWORD", keyword: "read" },
      { type: "SET_TOOL_KEYWORD", keyword: "" },
      { type: "SELECT_SERVER", serverId: "srv-http" },
      { type: "SELECT_SERVER", serverId: "srv-off" },
      { type: "SELECT_SERVER", serverId: "srv-stdio" },
      { type: "SELECT_TAB", tab: "tools" },
      { type: "SELECT_TAB", tab: "resources" },
      { type: "SELECT_TAB", tab: "prompts" },
      { type: "SELECT_TAB", tab: "records" },
      { type: "REQUEST_CONNECT", serverId: "srv-off" },
      { type: "REQUEST_CONNECT", serverId: "srv-http" },
      {
        type: "CONNECT_OK",
        server: {
          ...httpDisconnected,
          status: {
            state: "connected",
            connectedAt: 1_700_000_005_000,
            lastError: null,
          },
        },
      },
      { type: "REQUEST_DISCONNECT", serverId: "srv-http" },
      { type: "DISCONNECT_OK", server: httpDisconnected },
      { type: "OPEN_CREATE_SERVER" },
      { type: "OPEN_EDIT_SERVER", serverId: "srv-stdio" },
      { type: "OPEN_DELETE_SERVER", serverId: "srv-http" },
      {
        type: "REQUEST_TOOL_CALL",
        serverId: "srv-stdio",
        toolName: "read_data",
        args: {},
      },
      {
        type: "REQUEST_TOOL_CALL",
        serverId: "srv-stdio",
        toolName: "danger_op",
        args: { force: true },
      },
      { type: "CONFIRM_DESTRUCTIVE_TOOL_CALL" },
      {
        type: "TOOL_CALL_OK",
        record: {
          id: "call-inv-1",
          serverId: "srv-stdio",
          serverName: "alpha-stdio",
          kind: "tool",
          name: "danger_op",
          status: "timeout-unknown",
          startedAt: 1_700_000_010_000,
          durationMs: 60000,
          request: { force: true },
          content: [],
          error: "结果未知",
        },
      },
      { type: "CLOSE_OVERLAY" },
    ]

    const nextInt = createSeededRng(202612)
    for (let step = 0; step < 180; step += 1) {
      const event = pool[nextInt(pool.length)]
      if (event) store.dispatch(event)
      checkInvariants(store)
    }
  })
})
