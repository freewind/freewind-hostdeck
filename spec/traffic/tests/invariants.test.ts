import { describe, expect, it } from "vitest"
import { createSeededRng } from "../../_shared/invariants"
import { REALTIME_SNAPSHOT_ID, TRAFFIC_LIMITS } from "../src/protocol"
import { createTrafficStore } from "../src/trafficMachine"
import type { TrafficEvent } from "../src/types"
import { deriveTrafficView } from "../src/view"

const checkInvariants = (store: ReturnType<typeof createTrafficStore>) => {
  const state = store.getState()
  const view = deriveTrafficView(state)

  // 1. 桌面端自动隐藏移动抽屉触发器与抽屉
  if (state.isDesktop) {
    expect(view.SnapshotDrawerTrigger.visible).toBe(false)
    expect(view.SnapshotDrawerSheet.open).toBe(false)
    expect(view.SnapshotSidebar.visibleInline).toBe(true)
  } else {
    expect(view.SnapshotDrawerTrigger.visible).toBe(true)
    expect(view.SnapshotSidebar.visibleInline).toBe(false)
  }

  // 2. 选中快照时必须停掉 5 秒明细轮询，实时模式下保持 5000ms
  if (
    state.selectedIds.length === 0 ||
    state.selectedIds.includes(REALTIME_SNAPSHOT_ID)
  ) {
    expect(view.polling.groupsIntervalMs).toBe(
      TRAFFIC_LIMITS.realtimeDetailsRefreshMs
    )
  } else {
    expect(view.polling.groupsIntervalMs).toBeNull()
  }

  // 3. 保存按钮与多选操作栏互斥；合并按钮至少需要 2 份快照
  expect(view.SaveSnapshotButton.visible).toBe(!state.selectionMode)
  expect(view.SelectionActionBar.visible).toBe(state.selectionMode)
  if (view.RateSummaryBar.selectedSnapshotCount < 2 || view.snapshotWriteBusy) {
    expect(view.SelectionActionBar.mergeDisabled).toBe(true)
  }

  // 4. 明细不可用时空态不能被当成无流量，且确认弹窗状态与 confirmFlow 严格同步
  expect(view.ConfirmActionDialog.open).toBe(state.confirmFlow.kind !== "idle")
  if (state.groupsError !== null) {
    expect(view.ProcessTableEmpty.mode).toBe("failed")
    expect(view.ProcessDetailTable.visible).toBe(false)
  }
}

describe("Traffic state machine invariants", () => {
  it("无意义事件保持原状态引用不变且不触发订阅通知", () => {
    const store = createTrafficStore({ isDesktop: true })
    let notified = 0
    store.subscribe(() => {
      notified += 1
    })

    const prev = store.getState()
    expect(store.dispatch({ type: "SET_DESKTOP", isDesktop: true })).toBe(prev)
    expect(
      store.dispatch({ type: "SET_SNAPSHOT_DRAWER_OPEN", open: true })
    ).toBe(prev)
    expect(store.dispatch({ type: "EXIT_SELECTION" })).toBe(prev)
    expect(store.dispatch({ type: "SET_IGNORE_PROXY", enabled: true })).toBe(
      prev
    )
    expect(store.dispatch({ type: "CANCEL_CONFIRM" })).toBe(prev)
    expect(
      store.dispatch({ type: "REQUEST_KILL_PROCESSES", label: "x", pids: [] })
    ).toBe(prev)
    expect(notified).toBe(0)
  })

  it("确定性伪随机事件流每步保持全部不变量", () => {
    const store = createTrafficStore()
    const pool: readonly TrafficEvent[] = [
      { type: "SET_DESKTOP", isDesktop: true },
      { type: "SET_DESKTOP", isDesktop: false },
      { type: "SET_SNAPSHOT_DRAWER_OPEN", open: true },
      { type: "CLOSE_TOP_OVERLAY" },
      {
        type: "STATUS_OK",
        status: {
          running: true,
          intervalSeconds: 1,
          sampledAt: 1765000001,
          downloadRate: 1024,
          uploadRate: 512,
        },
      },
      { type: "STATUS_ERR", message: "status err" },
      {
        type: "SNAPSHOTS_OK",
        snapshots: [
          {
            id: "s2",
            savedAt: 200,
            fromAt: 100,
            toAt: 200,
            rangeText: "02 ~ 03",
            savedBy: "manual",
            bytesIn: 10,
            bytesOut: 20,
            groups: [],
          },
          {
            id: "s1",
            savedAt: 100,
            fromAt: 0,
            toAt: 100,
            rangeText: "01 ~ 02",
            savedBy: "scheduled",
            bytesIn: 5,
            bytesOut: 10,
            groups: [],
          },
        ],
      },
      { type: "GROUPS_LOADING" },
      {
        type: "GROUPS_OK",
        groups: [
          { name: "FlClash", bytesIn: 100, bytesOut: 200, children: [] },
          { name: "node", bytesIn: 50, bytesOut: 80, children: [] },
        ],
      },
      { type: "GROUPS_ERR", message: "lsof failed" },
      { type: "SELECT_SNAPSHOT", id: "realtime" },
      { type: "SELECT_SNAPSHOT", id: "s2" },
      { type: "SELECT_SNAPSHOT", id: "s1", additive: true },
      { type: "START_SELECTION", id: "s2" },
      { type: "TOGGLE_SELECTION", id: "s1" },
      { type: "EXIT_SELECTION" },
      { type: "SET_IGNORE_PROXY", enabled: true },
      { type: "SET_IGNORE_PROXY", enabled: false },
      { type: "TOGGLE_EXPANDED", name: "node" },
      { type: "SET_SORT", key: "name" },
      { type: "SET_SORT", key: "total" },
      { type: "START_SAVE_SNAPSHOT" },
      { type: "SNAPSHOT_WRITE_ACCEPTED", taskId: "t1" },
      {
        type: "SNAPSHOT_SAVE_COMPLETED",
        result: { snapshotId: "s3", rangeText: "03 ~ 04" },
      },
      { type: "REQUEST_MERGE_SELECTED" },
      { type: "REQUEST_DELETE_SELECTED" },
      {
        type: "REQUEST_DELETE_SNAPSHOT",
        snapshotId: "s1",
        rangeText: "01 ~ 02",
      },
      { type: "REQUEST_KILL_PROCESSES", label: "node", pids: [123] },
      { type: "CONFIRM_ACTION" },
      { type: "CANCEL_CONFIRM" },
      { type: "SNAPSHOT_WRITE_ERR", message: "conflict" },
      { type: "SNAPSHOT_DELETE_COMPLETED", result: { snapshotIds: ["s2"] } },
      {
        type: "KILL_OK",
        results: [{ pid: 123, succeeded: true, message: "ok" }],
      },
      { type: "KILL_ERR", message: "timeout" },
    ]

    const nextInt = createSeededRng(2026)
    for (let step = 0; step < 200; step += 1) {
      const event = pool[nextInt(pool.length)]
      if (event) store.dispatch(event)
      checkInvariants(store)
    }
  })
})
