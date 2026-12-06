import { describe, expect, it } from "vitest"
import { createSeededRng } from "../../_shared/invariants"
import { createPortsStore } from "../src/portsMachine"
import { PORTS_LIMITS, type PortBinding } from "../src/protocol"
import type { PortsEvent } from "../src/types"
import { derivePortsView } from "../src/view"

const sampleBindings: readonly PortBinding[] = [
  {
    key: "node#1200#5173#IPv4#24",
    port: 5173,
    protocol: "TCP",
    family: "IPv4",
    address: "127.0.0.1",
    peer: null,
    state: "LISTEN",
    pid: 1200,
    processName: "node",
    user: "peng",
    startedBy: "zsh",
    command: "node vite",
    cwd: "/Users/peng/app",
    startedAt: 1765000000,
  },
  {
    key: "FlClashCore#2400#7890#IPv4#12",
    port: 7890,
    protocol: "TCP",
    family: "IPv4",
    address: "0.0.0.0",
    peer: null,
    state: "LISTEN",
    pid: 2400,
    processName: "FlClashCore",
    user: "peng",
    startedBy: "FlClash",
    command: "FlClashCore",
    cwd: "/",
    startedAt: 1764990000,
  },
]

const checkInvariants = (store: ReturnType<typeof createPortsStore>) => {
  const state = store.getState()
  const view = derivePortsView(state)

  // 1. 桌面端与手机端视图切换控件互斥
  expect(view.ViewSelectControl.visible).toBe(!state.isDesktop)
  expect(view.QuickViewsSidebar.visible).toBe(state.isDesktop)
  expect(view.FilterBarRegion.inline).toBe(state.isDesktop)

  // 2. 自动刷新开关与轮询间隔严格同步
  expect(view.polling.intervalMs).toBe(
    state.autoRefresh ? PORTS_LIMITS.refreshIntervalSeconds * 1000 : null
  )

  // 3. 确认弹窗与空态互斥推导一致
  expect(view.KillConfirmDialog.open).toBe(state.killFlow.kind !== "idle")
  expect(view.KillConfirmDialog.busy).toBe(state.killFlow.kind === "submitting")
  expect(view.PortEmptyState.visible).toBe(!view.PortGroupTable.visible)

  // 4. 当前视图计数在无冲突条件下与过滤后的分组数量一致
  expect(view.PortGroupTable.count).toBe(
    view.QuickViewsSidebar.viewCounts[state.view]
  )
}

describe("Ports state machine invariants", () => {
  it("无意义事件保持原状态引用不变且不触发订阅通知", () => {
    const store = createPortsStore({ isDesktop: true })
    let notified = 0
    store.subscribe(() => {
      notified += 1
    })

    const prev = store.getState()
    expect(store.dispatch({ type: "SET_DESKTOP", isDesktop: true })).toBe(prev)
    expect(store.dispatch({ type: "SET_MOBILE_FILTER_OPEN", open: true })).toBe(
      prev
    )
    expect(store.dispatch({ type: "SET_VIEW", view: "all" })).toBe(prev)
    expect(store.dispatch({ type: "SET_PROTOCOL", protocol: "all" })).toBe(prev)
    expect(store.dispatch({ type: "SET_AUTO_REFRESH", enabled: true })).toBe(
      prev
    )
    expect(store.dispatch({ type: "CANCEL_KILL" })).toBe(prev)
    expect(store.dispatch({ type: "CONFIRM_KILL" })).toBe(prev)
    expect(
      store.dispatch({
        type: "REQUEST_KILL",
        port: 5173,
        pids: [],
        processNames: [],
      })
    ).toBe(prev)
    expect(notified).toBe(0)
  })

  it("确定性伪随机事件流每步保持全部不变量", () => {
    const store = createPortsStore()
    const pool: readonly PortsEvent[] = [
      { type: "SET_DESKTOP", isDesktop: true },
      { type: "SET_DESKTOP", isDesktop: false },
      { type: "SET_MOBILE_FILTER_OPEN", open: true },
      { type: "SET_MOBILE_FILTER_OPEN", open: false },
      { type: "CLOSE_TOP_OVERLAY" },
      {
        type: "BINDINGS_OK",
        bindings: sampleBindings,
        updatedAtMs: 1765000200000,
      },
      { type: "BINDINGS_ERR", message: "lsof timeout" },
      { type: "REQUEST_REFRESH" },
      { type: "SET_VIEW", view: "all" },
      { type: "SET_VIEW", view: "exposed" },
      { type: "SET_VIEW", view: "dev" },
      { type: "SET_SEARCH", search: "vite" },
      { type: "SET_SEARCH", search: "" },
      { type: "SET_PROTOCOL", protocol: "TCP" },
      { type: "SET_PROTOCOL", protocol: "all" },
      { type: "SET_SCOPE", scope: "listening" },
      { type: "SET_SCOPE", scope: "all" },
      { type: "SET_EXPOSURE", exposure: "exposed" },
      { type: "SET_EXPOSURE", exposure: "all" },
      { type: "TOGGLE_EXPANDED", port: 5173 },
      { type: "SELECT_PORT", port: 7890 },
      { type: "SELECT_PORT", port: null },
      { type: "SET_AUTO_REFRESH", enabled: false },
      { type: "SET_AUTO_REFRESH", enabled: true },
      { type: "SET_SORT", key: "port" },
      { type: "SET_SORT", key: "service" },
      { type: "SET_SORT", key: "processCount" },
      {
        type: "REQUEST_KILL",
        port: 5173,
        pids: [1200],
        processNames: ["node"],
      },
      { type: "CANCEL_KILL" },
      { type: "CONFIRM_KILL" },
      {
        type: "KILL_OK",
        results: [{ pid: 1200, succeeded: true, message: "ok" }],
      },
      { type: "KILL_ERR", message: "500" },
    ]

    const nextInt = createSeededRng(7890)
    for (let step = 0; step < 200; step += 1) {
      const event = pool[nextInt(pool.length)]
      if (event) store.dispatch(event)
      checkInvariants(store)
    }
  })
})
