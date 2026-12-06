import { describe, expect, it } from "vitest"
import { createSeededRng } from "../../_shared/invariants"
import { TASK_KINDS, type TaskRecordDto } from "../src/protocol"
import { TASK_POLICY } from "../src/storage"
import { createTasksStore } from "../src/tasksMachine"
import type { TasksEvent } from "../src/types"
import { deriveTasksView } from "../src/view"

const makeTask = (
  id: string,
  requestId: string | null,
  status: TaskRecordDto["status"],
  target = "scan:/"
): TaskRecordDto => ({
  id,
  requestId,
  kind: TASK_KINDS.diskScan,
  target,
  status,
  progress:
    status === "running"
      ? {
          done: 10,
          total: null,
          bytesDone: 2048,
          bytesTotal: null,
          stage: "统计文件",
          currentTarget: "/Users/demo",
        }
      : null,
  message: status === "done" ? "ok" : null,
  error: status === "failed" || status === "unknown" ? "error" : null,
  result: null,
  startedAt: 1735689600,
  finishedAt: status === "running" ? null : 1735689610,
  updatedAt: 1735689610,
})

const checkInvariants = (store: ReturnType<typeof createTasksStore>) => {
  const state = store.getState()
  const view = deriveTasksView(state)

  // 1. 抽屉开关与历史栈浮层严格一致
  if (state.sheetMode === "open") {
    expect(state.overlay).toEqual({
      kind: "task_center_sheet",
      historyPushed: true,
    })
    expect(view.TaskCenterSheet.open).toBe(true)
    expect(view.TaskCenterSheet.historyOverlayPushed).toBe(true)
  } else {
    expect(state.overlay).toEqual({ kind: "none" })
    expect(view.TaskCenterSheet.open).toBe(false)
    expect(view.TaskCenterSheet.historyOverlayPushed).toBe(false)
  }

  // 2. 未认证时抽屉必须关闭、入口隐藏、写动作与轮询全停
  if (!state.authenticated) {
    expect(state.sheetMode).toBe("closed")
    expect(view.TaskCenterTriggerButton.visible).toBe(false)
    expect(view.TaskActionGuardSlot.canStartWrite).toBe(false)
    expect(view.polling.activeEnabled).toBe(false)
    expect(view.polling.recentEnabled).toBe(false)
    expect(view.polling.recoveryEnabled).toBe(false)
  }

  // 3. 离线时全部轮询关闭、不允许发起写操作、不可点重新核实
  if (!state.online) {
    expect(view.polling.activeEnabled).toBe(false)
    expect(view.polling.recentEnabled).toBe(false)
    expect(view.polling.recoveryEnabled).toBe(false)
    expect(view.TaskActionGuardSlot.canStartWrite).toBe(false)
    expect(view.VerifyRecoveryButton.disabled).toBe(true)
  }

  // 4. PWA 更新保护严格等于「存在进行中请求或未决待核实记录」
  expect(view.pwaUpdateBlocked).toBe(
    state.inFlightAction !== null || state.pendingRequests.length > 0
  )

  // 5. 待核实列表按 requestId 唯一
  const reqIds = state.pendingRequests.map((item) => item.requestId)
  expect(new Set(reqIds).size).toBe(reqIds.length)

  // 6. 已通知队列不超限且无重复
  expect(state.notifiedTaskIds.length).toBeLessThanOrEqual(
    TASK_POLICY.notifiedDedupLimit
  )
  expect(new Set(state.notifiedTaskIds).size).toBe(state.notifiedTaskIds.length)

  // 7. 进度投影绝不伪造百分比，且非 running 不订阅秒级时钟
  for (const card of view.TaskCardsList.items) {
    if (!card.progressVisible) {
      expect(card.clockSubscribed).toBe(false)
    }
    if (card.progressIndeterminate) {
      expect(card.progressRatio).toBeNull()
    }
    if (card.progressRatio !== null) {
      expect(card.progressRatio).toBeGreaterThanOrEqual(0)
      expect(card.progressRatio).toBeLessThanOrEqual(100)
    }
  }
}

describe("Tasks state machine invariants", () => {
  it("无意义事件原样返回原状态引用且 unknown 不触发完成回调", () => {
    const store = createTasksStore({
      authenticated: true,
      online: true,
      sheetMode: "closed",
    })
    const before = store.getState()
    expect(store.dispatch({ type: "CLOSE_SHEET" })).toBe(before)
    expect(store.dispatch({ type: "HISTORY_POP_OVERLAY" })).toBe(before)
    expect(
      store.dispatch({ type: "ACTION_COMPLETED_FAST", requestId: "missing" })
    ).toBe(before)

    store.dispatch({
      type: "BEGIN_ACTION",
      requestId: "req_unknown_only_01",
      kind: TASK_KINDS.diskScan,
      target: "scan:/",
      startedAt: 1000,
    })
    store.dispatch({
      type: "ACTION_ACCEPTED",
      requestId: "req_unknown_only_01",
      taskId: "task_u1",
      kind: TASK_KINDS.diskScan,
      target: "scan:/",
      startedAt: 1,
    })
    store.dispatch({
      type: "TASK_DETAIL_UPDATED",
      task: makeTask("task_u1", "req_unknown_only_01", "unknown"),
    })
    expect(store.getState().completionCallbacksRun).toBe(0)
    expect(store.getState().pendingRequests.length).toBe(1)
    expect(deriveTasksView(store.getState()).TaskActionGuardSlot.busy).toBe(
      true
    )
  })

  it("确定性伪随机事件流（150 步）每步保持不变量且收尾不卡死", () => {
    const store = createTasksStore()
    const pool: readonly TasksEvent[] = [
      { type: "OPEN_SHEET" },
      { type: "CLOSE_SHEET" },
      { type: "HISTORY_POP_OVERLAY" },
      { type: "SET_AUTHENTICATED", authenticated: false },
      { type: "SET_AUTHENTICATED", authenticated: true },
      { type: "SET_ONLINE", online: false },
      { type: "SET_ONLINE", online: true },
      { type: "SET_VISIBILITY", visible: false },
      { type: "SET_VISIBILITY", visible: true },
      {
        type: "SYNC_ACTIVE_TASKS",
        tasks: [makeTask("t_run_1", "req_1", "running")],
      },
      { type: "RECENT_LOAD_START" },
      {
        type: "SYNC_RECENT_TASKS_OK",
        tasks: [
          makeTask("t_run_1", "req_1", "running"),
          makeTask("t_done_1", "req_2", "done"),
        ],
      },
      { type: "SYNC_RECENT_TASKS_ERR", message: "network failed" },
      {
        type: "BEGIN_ACTION",
        requestId: "req_1",
        kind: TASK_KINDS.diskScan,
        target: "scan:/",
        startedAt: 1735689600000,
      },
      {
        type: "BEGIN_ACTION",
        requestId: "req_blocked",
        kind: TASK_KINDS.diskScan,
        target: "scan:/",
        startedAt: 1735689600100,
        storageWritable: false,
      },
      { type: "ACTION_COMPLETED_FAST", requestId: "req_1" },
      {
        type: "ACTION_ACCEPTED",
        requestId: "req_1",
        taskId: "t_run_1",
        kind: TASK_KINDS.diskScan,
        target: "scan:/",
        startedAt: 1735689600,
      },
      { type: "ACTION_REJECTED_BEFORE_START", requestId: "req_1" },
      { type: "ACTION_RESULT_UNKNOWN", requestId: "req_1" },
      { type: "START_RECOVERY" },
      {
        type: "RECOVERY_SYNC_TASK",
        requestId: "req_1",
        task: makeTask("t_run_1", "req_1", "unknown"),
      },
      {
        type: "RECOVERY_SYNC_TASK",
        requestId: "req_1",
        task: makeTask("t_run_1", "req_1", "done"),
      },
      { type: "RECOVERY_FINISH", unresolved: 0 },
      {
        type: "TASK_DETAIL_UPDATED",
        task: makeTask("t_run_1", "req_1", "partial"),
      },
    ]

    const nextInt = createSeededRng(77)
    for (let step = 0; step < 150; step += 1) {
      const event = pool[nextInt(pool.length)]
      if (event) store.dispatch(event)
      checkInvariants(store)
    }

    // 清理收尾，验证状态机可回到干净空闲态
    store.dispatch({ type: "SET_AUTHENTICATED", authenticated: true })
    store.dispatch({ type: "SET_ONLINE", online: true })
    store.dispatch({ type: "ACTION_REJECTED_BEFORE_START", requestId: "req_1" })
    store.dispatch({
      type: "RECOVERY_SYNC_TASK",
      requestId: "req_1",
      task: makeTask("t_run_1", "req_1", "done"),
    })
    store.dispatch({ type: "RECOVERY_FINISH", unresolved: 0 })
    store.dispatch({ type: "CLOSE_SHEET" })

    const finalState = store.getState()
    expect(finalState.sheetMode).toBe("closed")
    expect(finalState.overlay).toEqual({ kind: "none" })
    expect(finalState.inFlightAction).toBeNull()
    expect(finalState.recoveryStatus).toBe("idle")
    checkInvariants(store)
  })
})
