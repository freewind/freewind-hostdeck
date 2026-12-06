import { describe, expect, it } from "vitest"
import { createSeededRng } from "../../_shared/invariants"
import { createFrpStore } from "../src/frpMachine"
import { configSignature, type FrpConfig } from "../src/protocol"
import type { FrpEvent } from "../src/types"
import { deriveFrpView } from "../src/view"

const makeConfig = (proxies: FrpConfig["proxies"]): FrpConfig => {
  const server = {
    serverAddr: "1.2.3.4",
    serverPort: 7000,
    authMethod: "token",
    authToken: "secret",
    configPath: "/Users/test/frpc.toml",
    binaryPath: "/opt/homebrew/bin/frpc",
    launchdLabel: "com.pengli.frpc-xianyu",
    state: "running" as const,
    pid: 1001,
    startedAt: 1700000000,
  }
  return {
    server,
    proxies,
    savedSignature: configSignature({ server, proxies }),
  }
}

const baseConfig = makeConfig([
  {
    name: "web",
    type: "tcp",
    localIP: "127.0.0.1",
    localPort: 8080,
    remotePort: 18080,
  },
  {
    name: "ssh",
    type: "tcp",
    localIP: "127.0.0.1",
    localPort: 22,
    remotePort: 22022,
  },
])

const checkInvariants = (store: ReturnType<typeof createFrpStore>) => {
  const state = store.getState()
  const view = deriveFrpView(state)

  // 1. 互斥弹窗不变量：同一时刻最多打开 1 个弹窗
  const openModalCount = [
    view.ProxyFormModal.open,
    view.DiscardDraftConfirmModal.open,
    view.DeleteProxyConfirmModal.open,
  ].filter(Boolean).length
  expect(openModalCount).toBeLessThanOrEqual(1)

  // 2. 选中隧道不悬空
  const active = state.draft ?? state.persisted
  if (state.selectedName !== null && active !== null) {
    expect(active.proxies.map((proxy) => proxy.name)).toContain(
      state.selectedName
    )
  }

  // 3. 保存进行中必须禁止编辑、刷新、放弃草稿与重复提交保存
  if (view.saving) {
    expect(view.AddProxyButton.disabled).toBe(true)
    expect(view.RefreshConfigButton.disabled).toBe(true)
    expect(view.DiscardDraftButton.disabled).toBe(true)
    expect(view.SaveConfigButton.disabled).toBe(true)
  }

  // 4. 任一弹窗打开时，保存按钮必须禁用
  if (openModalCount > 0) {
    expect(view.SaveConfigButton.disabled).toBe(true)
  }

  // 5. 放弃草稿重读期间不可直接关闭确认框
  if (view.DiscardDraftConfirmModal.reloading) {
    expect(view.DiscardDraftConfirmModal.canDismiss).toBe(false)
  }
}

describe("FRP state machine invariants", () => {
  it("无意义事件保持状态引用不变且不触发订阅", () => {
    const store = createFrpStore()
    let notified = 0
    store.subscribe(() => {
      notified += 1
    })

    const before = store.getState()
    const after = store.dispatch({ type: "CLOSE_OVERLAY" })
    expect(after).toBe(before)
    expect(notified).toBe(0)
  })

  it("确定性伪随机事件流每步保持不变量且可收敛回空闲态", () => {
    const store = createFrpStore({
      loadStatus: "ready",
      persisted: baseConfig,
      savedSignature: baseConfig.savedSignature,
    })

    const pool: readonly FrpEvent[] = [
      { type: "SET_SEARCH", search: "8080" },
      { type: "SET_SEARCH", search: "" },
      { type: "SET_TYPE_FILTER", filter: "tcp" },
      { type: "SET_TYPE_FILTER", filter: "all" },
      { type: "SELECT_PROXY", name: "web" },
      { type: "SELECT_PROXY", name: null },
      { type: "TOGGLE_SERVER_DETAILS" },
      { type: "TOGGLE_TOML_PREVIEW" },
      { type: "OPEN_CREATE_PROXY" },
      { type: "OPEN_EDIT_PROXY", name: "web" },
      {
        type: "SUBMIT_PROXY_FORM",
        form: {
          name: "extra",
          type: "http",
          localIP: "127.0.0.1",
          localPort: "3000",
          remotePort: "33000",
        },
      },
      { type: "OPEN_DELETE_PROXY", name: "extra" },
      { type: "CONFIRM_DELETE_PROXY" },
      { type: "OPEN_DISCARD_DRAFT" },
      { type: "CONFIRM_DISCARD_DRAFT" },
      { type: "DISCARD_DRAFT_ERR", message: "disk busy" },
      { type: "DISCARD_DRAFT_OK", config: baseConfig },
      { type: "REQUEST_SAVE", requestId: "req_frp_invariant_01" },
      { type: "SAVE_ACCEPTED", taskId: "task-1" },
      { type: "SAVE_UNKNOWN", message: "network lost" },
      { type: "SAVE_ERR", message: "write failed" },
      { type: "RECONCILE_SAVED_OK", config: baseConfig },
      { type: "START_PROBE", name: "web" },
      { type: "START_PROBE_ALL" },
      {
        type: "PROBE_RESULT",
        name: "web",
        probe: {
          reachable: true,
          latencyMs: 12,
          message: "ok",
          checkedAt: 1700000123,
        },
      },
      { type: "PROBE_ERR", name: "ssh" },
      { type: "FINISH_PROBE_ALL" },
      { type: "CLOSE_OVERLAY" },
    ]

    const nextInt = createSeededRng(2026)
    for (let step = 0; step < 160; step += 1) {
      const event = pool[nextInt(pool.length)]
      if (event) store.dispatch(event)
      checkInvariants(store)
    }

    store.dispatch({ type: "DISCARD_DRAFT_ERR", message: "abort" })
    store.dispatch({ type: "RECONCILE_SAVED_OK", config: baseConfig })
    store.dispatch({ type: "FINISH_PROBE_ALL" })
    store.dispatch({ type: "CLOSE_OVERLAY" })
    expect(store.getState().overlay.kind).toBe("none")
    expect(store.getState().saveStatus.kind).toBe("idle")
    checkInvariants(store)
  })
})
