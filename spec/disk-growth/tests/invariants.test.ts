import { describe, expect, it } from "vitest"
import { createSeededRng } from "../../_shared/invariants"
import { createDiskGrowthStore } from "../src/diskGrowthMachine"
import type { ScanSnapshot } from "../src/protocol"
import type { DiskGrowthEvent } from "../src/types"
import { deriveDiskGrowthView } from "../src/view"

const sampleSnapshots: readonly ScanSnapshot[] = [
  {
    id: 40,
    startedAt: 1735948800,
    finishedAt: 1735948860,
    totalSize: 120000000,
    dirCount: 130,
    fileCount: 1500,
    errorCount: 0,
    foldedCount: 12,
  },
  {
    id: 30,
    startedAt: 1735862400,
    finishedAt: 1735862460,
    totalSize: 110000000,
    dirCount: 125,
    fileCount: 1450,
    errorCount: 0,
    foldedCount: 11,
  },
  {
    id: 20,
    startedAt: 1735776000,
    finishedAt: 1735776060,
    totalSize: 100000000,
    dirCount: 120,
    fileCount: 1400,
    errorCount: 0,
    foldedCount: 10,
  },
  {
    id: 10,
    startedAt: 1735689600,
    finishedAt: 1735689660,
    totalSize: 90000000,
    dirCount: 115,
    fileCount: 1350,
    errorCount: 0,
    foldedCount: 9,
  },
]

const isContiguousSnapshotSlice = (
  snapshots: readonly ScanSnapshot[],
  ids: readonly number[]
): boolean => {
  if (ids.length === 0) return true
  const indexes = ids.map((id) => snapshots.findIndex((s) => s.id === id))
  if (indexes.some((idx) => idx < 0)) return false
  const min = Math.min(...indexes)
  const max = Math.max(...indexes)
  const expected = snapshots.slice(min, max + 1).map((s) => s.id)
  return (
    expected.length === ids.length &&
    expected.every((id, idx) => id === ids[idx])
  )
}

const checkInvariants = (store: ReturnType<typeof createDiskGrowthStore>) => {
  const state = store.getState()
  const view = deriveDiskGrowthView(state)

  // 1. 互斥危险弹窗不变量：同一时刻最多打开一个确认弹窗
  const openModalCount = [
    view.DeleteSnapshotConfirmModal.open,
    view.MergeSnapshotsConfirmModal.open,
    view.TrashEntryConfirmModal.open,
  ].filter(Boolean).length
  expect(openModalCount).toBeLessThanOrEqual(1)

  // 2. 桌面端不挂载窄屏抽屉，移动端展示抽屉触发器
  if (state.isDesktop) {
    expect(state.mobileSnapshotDrawerOpen).toBe(false)
    expect(view.MobileSnapshotDrawer.open).toBe(false)
    expect(view.MobileSnapshotDrawerTrigger.visible).toBe(false)
    expect(view.DesktopSnapshotSidebar.visible).toBe(true)
  } else {
    expect(view.DesktopSnapshotSidebar.visible).toBe(false)
    expect(view.MobileSnapshotDrawerTrigger.visible).toBe(true)
  }

  // 3. 提交中的确认弹窗不可关闭且确认按钮禁用
  if (view.DeleteSnapshotConfirmModal.submitting) {
    expect(view.DeleteSnapshotConfirmModal.canDismiss).toBe(false)
    expect(view.DeleteSnapshotConfirmModal.confirmDisabled).toBe(true)
  }
  if (view.MergeSnapshotsConfirmModal.submitting) {
    expect(view.MergeSnapshotsConfirmModal.canDismiss).toBe(false)
    expect(view.MergeSnapshotsConfirmModal.confirmDisabled).toBe(true)
  }
  if (view.TrashEntryConfirmModal.submitting) {
    expect(view.TrashEntryConfirmModal.canDismiss).toBe(false)
    expect(view.TrashEntryConfirmModal.confirmDisabled).toBe(true)
  }

  // 4. 扫描进行中不允许确认删除或合并快照
  if (state.scanBusy) {
    expect(view.TriggerScanButton.disabled).toBe(true)
    expect(view.DeleteSnapshotConfirmModal.confirmDisabled).toBe(true)
    expect(view.MergeSnapshotsConfirmModal.confirmDisabled).toBe(true)
  }

  // 5. 根路径 "" 始终保留在展开集中且无重复
  expect(state.expanded[0]).toBe("")
  expect(new Set(state.expanded).size).toBe(state.expanded.length)

  // 6. 多选模式下勾选的快照 ID 始终是列表中的连续区间
  if (state.multiSelect) {
    expect(isContiguousSnapshotSlice(state.snapshots, state.checked)).toBe(true)
    expect(state.selection).toEqual(state.checked)
  }

  // 7. 分布图、平铺搜索表与树表三者互斥展示
  const activePanels = [
    view.GrowthTreeTable.visible,
    view.SearchResultTableRegion.visible,
    view.IcicleChartPanel.visible,
  ].filter(Boolean).length
  expect(activePanels).toBe(1)

  // 8. 聚焦回退标记与栈严格一致
  expect(view.IcicleChartPanel.canGoUp).toBe(state.focusStack.length > 0)
}

describe("Disk Growth state machine invariants", () => {
  it("无意义事件原样返回原状态引用", () => {
    const store = createDiskGrowthStore({
      isDesktop: true,
      snapshots: sampleSnapshots,
    })
    const before = store.getState()
    expect(store.dispatch({ type: "TOGGLE_EXPANDED", path: "" })).toBe(before)
    expect(store.dispatch({ type: "COLLAPSE_ALL" })).toBe(before)
    expect(store.dispatch({ type: "OPEN_MOBILE_DRAWER" })).toBe(before)
    expect(store.dispatch({ type: "CLOSE_MOBILE_DRAWER" })).toBe(before)
    expect(store.dispatch({ type: "LEAVE_FOCUS" })).toBe(before)
    expect(store.dispatch({ type: "CLOSE_OVERLAY" })).toBe(before)
  })

  it("确定性伪随机事件流（150 步）每步保持不变量且收尾不卡死", () => {
    const store = createDiskGrowthStore({
      isDesktop: true,
      snapshots: sampleSnapshots,
    })

    const pool: readonly DiskGrowthEvent[] = [
      { type: "SET_VIEWPORT", isDesktop: false },
      { type: "SET_VIEWPORT", isDesktop: true },
      { type: "OPEN_MOBILE_DRAWER" },
      { type: "CLOSE_MOBILE_DRAWER" },
      { type: "SET_VIEW", view: "growth" },
      { type: "SET_VIEW", view: "size" },
      { type: "SET_VIEW", view: "icicle" },
      { type: "SET_SORT", key: "name" },
      { type: "SET_SORT", key: "size" },
      { type: "SET_SORT", key: "delta" },
      { type: "TOGGLE_EXPANDED", path: "/Users" },
      { type: "TOGGLE_EXPANDED", path: "/Users/demo" },
      { type: "COLLAPSE_ALL" },
      { type: "SET_KEYWORD", keyword: "" },
      { type: "SET_KEYWORD", keyword: "cache" },
      { type: "SELECT_SNAPSHOT", id: 30 },
      { type: "ENTER_MULTI_SELECT", index: 0 },
      { type: "SELECT_MULTI_RANGE", index: 2 },
      { type: "EXIT_MULTI_SELECT" },
      { type: "ENTER_FOCUS", path: "/Users" },
      { type: "ENTER_FOCUS", path: "/Users/demo" },
      { type: "LEAVE_FOCUS" },
      { type: "START_MANUAL_SCAN" },
      { type: "SCAN_ACCEPTED", taskId: "task_1", stage: "统计文件" },
      { type: "SCAN_PROGRESS", stage: "汇总目录", bytesDone: 4096 },
      { type: "SCAN_FAILED", message: "aborted" },
      {
        type: "SCAN_COMPLETED",
        result: {
          snapshotId: null,
          saved: false,
          baselineSnapshotId: 40,
          deltaTotalSize: 512,
          deltaFileCount: 1,
          fileCount: 1501,
          dirCount: 130,
          totalSize: 120000512,
        },
      },
      { type: "OPEN_DELETE_SNAPSHOT", id: 30, label: "snap-30" },
      { type: "OPEN_MERGE_SNAPSHOTS" },
      { type: "OPEN_TRASH_ENTRY", path: "/Users/demo/tmp.log" },
      { type: "CONFIRM_OVERLAY" },
      { type: "DELETE_SCANS_ERR", message: "failed" },
      { type: "TRASH_ENTRY_ERR", message: "denied" },
      { type: "TRASH_ENTRY_OK", message: "trashed" },
      { type: "REQUEST_REVEAL_ENTRY", path: "/Users/demo" },
      { type: "REVEAL_ENTRY_DONE", message: "revealed" },
      { type: "CLOSE_OVERLAY" },
    ]

    const nextInt = createSeededRng(2026)
    for (let step = 0; step < 150; step += 1) {
      const event = pool[nextInt(pool.length)]
      if (event) store.dispatch(event)
      checkInvariants(store)
    }

    // 收尾清理
    store.dispatch({ type: "SCAN_FAILED", message: "cleanup" })
    store.dispatch({ type: "DELETE_SCANS_ERR", message: "cleanup" })
    store.dispatch({ type: "TRASH_ENTRY_ERR", message: "cleanup" })
    store.dispatch({ type: "REVEAL_ENTRY_DONE", message: "cleanup" })
    store.dispatch({ type: "CLOSE_OVERLAY" })
    store.dispatch({ type: "CLOSE_MOBILE_DRAWER" })

    const finalState = store.getState()
    expect(finalState.overlay.kind).toBe("none")
    expect(finalState.scanBusy).toBe(false)
    expect(finalState.deleteScansBusy).toBe(false)
    expect(finalState.trashBusy).toBe(false)
    expect(finalState.revealBusy).toBe(false)
    checkInvariants(store)
  })
})
