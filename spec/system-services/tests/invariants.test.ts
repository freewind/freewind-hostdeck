import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { createSeededRng } from "../../_shared/invariants"
import type { SystemService } from "../src/protocol"
import { createSystemServicesStore } from "../src/systemServicesMachine"
import type { SystemServicesEvent } from "../src/types"
import { deriveSystemServicesView } from "../src/view"

const fixturePath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../fixtures/services-sample.json"
)
const sample = JSON.parse(readFileSync(fixturePath, "utf8")) as {
  services: SystemService[]
}

const checkInvariants = (
  store: ReturnType<typeof createSystemServicesStore>
) => {
  const state = store.getState()
  const view = deriveSystemServicesView(state)

  // 1. requiresRoot 服务永远不会进入 confirmAction 确认窗或非 reveal 的 submitting 状态
  if (state.overlay.kind === "confirmAction") {
    const overlayFilePath = state.overlay.filePath
    const target = state.services.find(
      (item) => item.filePath === overlayFilePath
    )
    if (target) {
      expect(target.requiresRoot).toBe(false)
    }
  }
  if (
    state.actionStatus.kind === "submitting" &&
    state.actionStatus.action !== "reveal"
  ) {
    const actionFilePath = state.actionStatus.filePath
    const target = state.services.find(
      (item) => item.filePath === actionFilePath
    )
    if (target) {
      expect(target.requiresRoot).toBe(false)
    }
  }

  // 2. 确认框正在提交时不可直接关闭
  if (view.ConfirmActionDialog.busy) {
    expect(view.ConfirmActionDialog.canDismiss).toBe(false)
  }

  // 3. 抽屉展示的选中路径必须与服务列表存在性一致
  if (view.ServiceInspectorSheet.open) {
    expect(view.ServiceWorkbenchList.selectedFilePath).toBe(
      view.ServiceInspectorSheet.filePath
    )
    expect(
      state.services.some(
        (item) => item.filePath === view.ServiceInspectorSheet.filePath
      )
    ).toBe(true)
  } else {
    expect(view.ServiceWorkbenchList.selectedFilePath).toBeNull()
  }

  // 4. 动作进行中列表行操作与抽屉操作均禁用
  if (view.isPending) {
    expect(view.ServiceWorkbenchList.actionsDisabled).toBe(true)
    expect(view.ServiceInspectorSheet.actionsDisabled).toBe(true)
  }
}

describe("System Services state machine invariants", () => {
  it("无意义事件原样返回上一状态引用且不触发订阅", () => {
    const store = createSystemServicesStore()
    let notified = 0
    store.subscribe(() => {
      notified += 1
    })

    const before = store.getState()
    expect(store.dispatch({ type: "CANCEL_CONFIRM" })).toBe(before)
    expect(store.dispatch({ type: "CLOSE_INSPECTOR" })).toBe(before)
    expect(
      store.dispatch({
        type: "OPEN_INSPECTOR",
        filePath: "/not/found.plist",
      })
    ).toBe(before)
    expect(notified).toBe(0)
  })

  it("确定性伪随机事件流每步保持不变量且可收敛回空闲态", () => {
    const store = createSystemServicesStore({
      loadStatus: "ready",
      services: sample.services,
    })

    const userPath =
      "/Users/demo/Library/LaunchAgents/com.freewind.computer-manager.plist"
    const dupCopyPath =
      "/Users/demo/Library/LaunchAgents/com.example.worker copy.plist"
    const rootPath = "/Library/LaunchDaemons/com.apple.system.daemon.plist"

    const pool: readonly SystemServicesEvent[] = [
      { type: "SET_KEYWORD", keyword: "worker" },
      { type: "SET_KEYWORD", keyword: "" },
      { type: "SET_STATE_FILTER", filter: "failed" },
      { type: "SET_STATE_FILTER", filter: "all" },
      { type: "SET_SCOPE_FILTER", filter: "mine" },
      { type: "SET_SCOPE_FILTER", filter: "all" },
      { type: "SET_SORT_BY", sortBy: "name" },
      { type: "SET_SORT_BY", sortBy: "smart" },
      { type: "OPEN_INSPECTOR", filePath: dupCopyPath, tab: "logs" },
      { type: "OPEN_INSPECTOR", filePath: rootPath, tab: "overview" },
      { type: "SET_INSPECTOR_TAB", tab: "plist" },
      { type: "SET_LOGS_STREAM", stream: "stdout" },
      { type: "SET_LOGS_FILTER", filter: "error" },
      { type: "CLOSE_INSPECTOR" },
      {
        type: "REQUEST_SERVICE_ACTION",
        action: "unload",
        filePath: dupCopyPath,
      },
      {
        type: "REQUEST_SERVICE_ACTION",
        action: "stop",
        filePath: rootPath,
      },
      {
        type: "REQUEST_SERVICE_ACTION",
        action: "start",
        filePath: userPath,
        requestId: "req_sys_inv_0001",
      },
      {
        type: "REQUEST_REVEAL",
        filePath: rootPath,
        requestId: "req_sys_inv_0002",
      },
      { type: "CONFIRM_ACTION", requestId: "req_sys_inv_0003" },
      { type: "CANCEL_CONFIRM" },
      { type: "ACTION_ACCEPTED", taskId: "task-inv-1" },
      { type: "ACTION_ERR", message: "timeout" },
      { type: "ACTION_UNKNOWN", message: "network lost" },
      { type: "RECONCILE_TASK_OK", message: "done" },
    ]

    const nextInt = createSeededRng(2026)
    for (let step = 0; step < 180; step += 1) {
      const event = pool[nextInt(pool.length)]
      if (event) store.dispatch(event)
      checkInvariants(store)
    }

    store.dispatch({ type: "ACTION_ERR", message: "abort" })
    store.dispatch({ type: "RECONCILE_TASK_OK", message: "reset" })
    store.dispatch({ type: "CANCEL_CONFIRM" })
    store.dispatch({ type: "CLOSE_INSPECTOR" })
    expect(store.getState().overlay.kind).toBe("none")
    expect(store.getState().actionStatus.kind).toBe("idle")
    expect(store.getState().inspected).toBeNull()
    checkInvariants(store)
  })
})
