import { describe, expect, it } from "vitest"
import { createSeededRng } from "../../_shared/invariants"
import { createDashboardStore } from "../src/dashboardMachine"
import { DASHBOARD_LIMITS, type DashboardOverview } from "../src/protocol"
import type { DashboardEvent } from "../src/types"
import { deriveDashboardView } from "../src/view"

const sampleOverview: DashboardOverview = {
  sampledAt: 1700000000000,
  refreshIntervalSeconds: 4,
  system: {
    hostname: "mac-studio",
    model: "Mac14,13",
    chip: "Apple M2 Max",
    osVersion: "macOS 15.3",
    uptimeSeconds: 12000,
    userCount: 1,
  },
  cpu: {
    loadAverage: [1.2, 1.1, 0.9],
    coreCount: 12,
    coreUsage: [10, 20, 30, 40],
  },
  memory: {
    total: 32 * 1024 ** 3,
    used: 20 * 1024 ** 3,
    wired: 6 * 1024 ** 3,
    compressed: 3 * 1024 ** 3,
    free: 3 * 1024 ** 3,
    swapTotal: 4 * 1024 ** 3,
    swapUsed: 3 * 1024 ** 3,
  },
  disk: [
    {
      name: "系统盘",
      mount: "/",
      total: 1000 * 1024 ** 3,
      used: 500 * 1024 ** 3,
      free: 500 * 1024 ** 3,
    },
  ],
  network: {
    interfaceName: "en0",
    address: "192.168.1.5",
    downloadRate: 1024,
    uploadRate: 512,
    totalDown: 10000,
    totalUp: 5000,
  },
}

const checkInvariants = (store: ReturnType<typeof createDashboardStore>) => {
  const state = store.getState()
  const view = deriveDashboardView(state)

  // 1. 暂停态必须停掉全部三路轮询，轮询态全部为正数
  if (state.refreshMode === "paused") {
    expect(view.polling.overviewIntervalMs).toBeNull()
    expect(view.polling.processesIntervalMs).toBeNull()
    expect(view.polling.portsIntervalMs).toBeNull()
  } else {
    expect(view.polling.overviewIntervalMs).toBeGreaterThan(0)
    expect(view.polling.processesIntervalMs).toBeGreaterThan(0)
    expect(view.polling.portsIntervalMs).toBeGreaterThan(0)
  }

  // 2. 骨架屏与指标卡片严格互斥
  expect(view.MetricsSkeletonGrid.visible).toBe(!view.CpuMetricCard.visible)
  expect(view.CpuMetricCard.visible).toBe(view.MemoryMetricCard.visible)
  expect(view.DiskMetricCard.visible).toBe(view.NetworkMetricCard.visible)

  // 3. 端口摘要绝不超过配置上限
  expect(view.ListeningPortsTable.summaryRows.length).toBeLessThanOrEqual(
    DASHBOARD_LIMITS.portSummaryLimit
  )
  expect(view.ListeningPortsTable.truncated).toBe(
    state.ports.length > DASHBOARD_LIMITS.portSummaryLimit
  )

  // 4. 错误横幅显隐与任一错误存在严格一致
  const hasError =
    state.overviewError !== null ||
    state.processesError !== null ||
    state.portsError !== null
  expect(view.ErrorAlertBanner.visible).toBe(hasError)
}

describe("Dashboard state machine invariants", () => {
  it("无意义事件保持原状态引用不变且不触发订阅通知", () => {
    const store = createDashboardStore()
    let notified = 0
    store.subscribe(() => {
      notified += 1
    })

    const prev = store.getState()
    const next = store.dispatch({ type: "SET_PAUSED", paused: false })
    expect(next).toBe(prev)
    expect(notified).toBe(0)
  })

  it("确定性伪随机事件流每步保持全部不变量", () => {
    const store = createDashboardStore()
    const pool: readonly DashboardEvent[] = [
      { type: "TOGGLE_PAUSED" },
      { type: "SET_PAUSED", paused: true },
      { type: "SET_PAUSED", paused: false },
      { type: "SET_PROCESS_SORT", key: "cpu" },
      { type: "SET_PROCESS_SORT", key: "memory" },
      { type: "SET_PROCESS_SORT", key: "name" },
      { type: "REQUEST_REFRESH" },
      { type: "OVERVIEW_OK", overview: sampleOverview },
      { type: "OVERVIEW_ERR", message: "overview timeout" },
      {
        type: "PROCESSES_OK",
        processes: [
          {
            pid: 1,
            name: "launchd",
            user: "root",
            cpu: 0.4,
            memory: 2048,
            command: "/sbin/launchd",
          },
          {
            pid: 42,
            name: "node",
            user: "peng",
            cpu: 25.0,
            memory: 500000,
            command: "node app.js",
          },
        ],
      },
      { type: "PROCESSES_ERR", message: "ps failed" },
      {
        type: "PORTS_OK",
        ports: Array.from({ length: 9 }, (_, index) => ({
          port: 3000 + index,
          process: `svc-${index}`,
          pid: 100 + index,
          address: "*",
        })),
      },
      { type: "PORTS_ERR", message: "lsof failed" },
      { type: "NAVIGATE_FEATURE", feature: "processes" },
      { type: "NAVIGATE_FEATURE", feature: "ports" },
    ]

    const nextInt = createSeededRng(101)
    for (let step = 0; step < 120; step += 1) {
      const event = pool[nextInt(pool.length)]
      if (event) store.dispatch(event)
      checkInvariants(store)
    }
  })
})
