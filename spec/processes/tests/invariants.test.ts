import { describe, expect, it } from "vitest"
import { createSeededRng } from "../../_shared/invariants"
import { createProcessesStore } from "../src/processesMachine"
import {
  type MachineOverview,
  PROCESSES_LIMITS,
  type ProcessEntry,
} from "../src/protocol"
import type { ProcessesEvent } from "../src/types"
import { deriveProcessesView } from "../src/view"

const sampleOverview: MachineOverview = {
  sampledAt: 1735689600000,
  system: {
    hostname: "freewind-mac",
    model: "Mac15,6",
    chip: "Apple M3 Pro",
    osVersion: "macOS 15.3",
    uptimeSeconds: 12000,
    userCount: 1,
  },
  cpu: {
    loadAverage: [1.5, 1.2, 1.0],
    coreCount: 12,
    coreUsage: [20, 40],
  },
  memory: {
    total: 1000,
    used: 500,
    wired: 200,
    compressed: 100,
    free: 500,
    swapTotal: 200,
    swapUsed: 0,
  },
  disk: [
    {
      name: "Macintosh HD",
      mount: "/",
      total: 1000,
      used: 400,
      free: 600,
    },
  ],
  network: {
    interfaceName: "en0",
    address: "192.168.1.20",
    downloadRate: 1024,
    uploadRate: 512,
    totalDown: 10000,
    totalUp: 5000,
  },
}

const sampleProcesses: readonly ProcessEntry[] = [
  {
    pid: 1,
    ppid: 0,
    name: "launchd",
    command: "/sbin/launchd",
    path: "/sbin/launchd",
    user: "root",
    state: "sleeping",
    kind: "daemon",
    cpu: 0.4,
    memoryBytes: 2048,
    threads: 6,
    ports: [],
    startedAt: 1735600000,
  },
  {
    pid: 101,
    ppid: 1,
    name: "node",
    command: "/opt/homebrew/bin/node app.js",
    path: "/opt/homebrew/bin/node",
    user: "peng",
    state: "running",
    kind: "service",
    cpu: 28.0,
    memoryBytes: 8192,
    threads: 10,
    ports: [51509],
    startedAt: 1735680000,
  },
  {
    pid: 102,
    ppid: 101,
    name: "worker Helper",
    command: "node worker.js",
    path: "/opt/homebrew/bin/node",
    user: "peng",
    state: "sleeping",
    kind: "helper",
    cpu: 4.5,
    memoryBytes: 4096,
    threads: null,
    ports: [],
    startedAt: 1735681000,
  },
]

const checkInvariants = (
  store: ReturnType<typeof createProcessesStore>
): void => {
  const state = store.getState()
  const view = deriveProcessesView(state)

  // 1. 轮询间隔与自动刷新开关严格一致
  if (state.autoRefresh) {
    expect(view.polling.intervalMs).toBe(PROCESSES_LIMITS.refreshIntervalMs)
    expect(view.AutoRefreshToggle.label).toBe("自动刷新")
  } else {
    expect(view.polling.intervalMs).toBeNull()
    expect(view.AutoRefreshToggle.label).toBe("已暂停")
  }

  // 2. 终止流三态互斥与防重入不变量
  expect(view.TerminateConfirmDialog.open).toBe(
    state.terminateFlow.kind === "confirming"
  )
  expect(view.TerminateConfirmDialog.killBusy).toBe(
    state.terminateFlow.kind === "submitting"
  )
  expect(view.TerminateConfirmDialog.confirmDisabled).toBe(
    view.TerminateConfirmDialog.killBusy
  )
  if (view.TerminateConfirmDialog.open) {
    expect(view.TerminateConfirmDialog.targetPids.length).toBeGreaterThan(0)
    expect(view.TerminateConfirmDialog.signal).not.toBeNull()
    expect(view.TerminateConfirmDialog.confirmLabel).not.toBeNull()
  }

  // 3. 资源详情卡与骨架屏互斥
  expect(view.ResourcesCollapsibleTrigger.open).toBe(state.resourcesOpen)
  expect(view.ResourcesCollapsiblePanel.open).toBe(state.resourcesOpen)
  if (state.resourcesOpen) {
    expect(view.ResourcesSkeletonGrid.visible).toBe(
      !view.ProcessOverviewCards.visible
    )
  } else {
    expect(view.ResourcesSkeletonGrid.visible).toBe(false)
    expect(view.ProcessOverviewCards.visible).toBe(false)
  }

  // 4. 列表行数、内存基数与批量栏不变量
  expect(view.ProcessTable.rows.length).toBeLessThanOrEqual(
    state.processes.length
  )
  expect(view.ProcessTable.peakMemoryBytes).toBeGreaterThanOrEqual(1)
  expect(view.BatchActionBar.visible).toBe(view.BatchActionBar.checkedCount > 0)
  expect(view.BatchActionBar.checkedCount).toBeLessThanOrEqual(
    state.processes.length
  )

  // 5. 详情抽屉父子关系一致
  expect(view.ProcessDetailSheet.open).toBe(
    view.ProcessDetailSheet.selected !== null
  )
  if (view.ProcessDetailSheet.selected !== null) {
    const selected = view.ProcessDetailSheet.selected
    if (view.ProcessDetailSheet.parent !== null) {
      expect(view.ProcessDetailSheet.parent.pid).toBe(selected.ppid)
    }
    for (const child of view.ProcessDetailSheet.children) {
      expect(child.ppid).toBe(selected.pid)
    }
  }
}

describe("Processes state machine invariants", () => {
  it("无意义事件保持原状态引用不变且不触发订阅通知", () => {
    const store = createProcessesStore({
      scope: "all",
      search: "",
      autoRefresh: true,
      resourcesOpen: false,
      checkedPids: [],
      selectedPid: null,
    })
    let notified = 0
    store.subscribe(() => {
      notified += 1
    })

    const before = store.getState()
    expect(store.dispatch({ type: "SET_SCOPE", scope: "all" })).toBe(before)
    expect(store.dispatch({ type: "SET_SEARCH", search: "" })).toBe(before)
    expect(store.dispatch({ type: "SET_AUTO_REFRESH", enabled: true })).toBe(
      before
    )
    expect(store.dispatch({ type: "SET_RESOURCES_OPEN", open: false })).toBe(
      before
    )
    expect(store.dispatch({ type: "CLEAR_CHECKED" })).toBe(before)
    expect(store.dispatch({ type: "SELECT_PROCESS", pid: null })).toBe(before)
    expect(
      store.dispatch({ type: "REQUEST_TERMINATE", pids: [], force: false })
    ).toBe(before)
    expect(notified).toBe(0)
  })

  it("确定性伪随机事件流每步保持全部不变量且收尾不卡死", () => {
    const store = createProcessesStore()
    const pool: readonly ProcessesEvent[] = [
      { type: "LIST_FETCH_START" },
      {
        type: "LIST_OK",
        processes: sampleProcesses,
        overview: sampleOverview,
        currentUser: "peng",
        updatedAtMs: 1735689600000,
      },
      { type: "LIST_ERR", message: "ps failed" },
      { type: "TICK_CLOCK", nowMs: 1735689605000 },
      { type: "SET_SCOPE", scope: "all" },
      { type: "SET_SCOPE", scope: "mine" },
      { type: "SET_SCOPE", scope: "system" },
      { type: "SET_SCOPE", scope: "ports" },
      { type: "SET_SEARCH", search: "node" },
      { type: "SET_SEARCH", search: "" },
      { type: "TOGGLE_AUTO_REFRESH" },
      { type: "REQUEST_REFRESH" },
      { type: "TOGGLE_RESOURCES_OPEN" },
      { type: "SET_SORT", key: "name" },
      { type: "SET_SORT", key: "cpu" },
      { type: "SET_SORT", key: "memory" },
      { type: "TOGGLE_CHECKED", pid: 101, checked: true },
      { type: "TOGGLE_CHECKED", pid: 101, checked: false },
      { type: "SET_CHECKED_ALL_VISIBLE", checked: true },
      { type: "CLEAR_CHECKED" },
      { type: "SELECT_PROCESS", pid: 101 },
      { type: "SELECT_PROCESS", pid: 102 },
      { type: "SELECT_PROCESS", pid: null },
      { type: "REQUEST_TERMINATE", pids: [101, 102], force: false },
      { type: "REQUEST_TERMINATE", pids: [1], force: true },
      { type: "CANCEL_TERMINATE" },
      { type: "CONFIRM_TERMINATE" },
      {
        type: "KILL_OK",
        results: [
          { pid: 101, succeeded: true, message: "已发送结束信号" },
          { pid: 1, succeeded: false, message: "该进程受保护，不能结束" },
        ],
      },
      { type: "KILL_ERR", message: "network timeout" },
    ]

    const nextInt = createSeededRng(314)
    for (let step = 0; step < 160; step += 1) {
      const event = pool[nextInt(pool.length)]
      if (event) store.dispatch(event)
      checkInvariants(store)
    }

    // 收尾解锁验证：任何终止中间态都必须可 cleanly 回到 idle
    store.dispatch({ type: "CANCEL_TERMINATE" })
    store.dispatch({ type: "KILL_ERR", message: "aborted" })
    store.dispatch({ type: "SELECT_PROCESS", pid: null })
    store.dispatch({ type: "CLEAR_CHECKED" })

    const finalState = store.getState()
    expect(finalState.terminateFlow.kind).toBe("idle")
    expect(finalState.selectedPid).toBeNull()
    expect(finalState.checkedPids).toEqual([])
    checkInvariants(store)
  })
})
