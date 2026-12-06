import { describe, expect, it } from "vitest"
import { createFlClashStore } from "../src/flclashMachine"
import type { FlClashEvent } from "../src/types"
import { deriveFlClashView } from "../src/view"

const checkInvariants = (store: ReturnType<typeof createFlClashStore>) => {
  const state = store.getState()
  const view = deriveFlClashView(state)

  // 1. 互斥弹窗不变量：同一时刻最多一个弹窗打开
  const openModalCount = [
    view.CloseConnectionConfirmModal.open,
    view.CloseAllConnectionsConfirmModal.open,
    view.DeleteRuleSetConfirmModal.open,
    view.ProfileFileDialog.open,
    view.ExportReuseDialog.open,
    view.ImportRulesDialog.open,
  ].filter(Boolean).length
  expect(openModalCount).toBeLessThanOrEqual(1)

  // 2. 激活规则集不悬空
  if (state.activeRuleSetSlug !== null) {
    expect(state.ruleSetSlugs).toContain(state.activeRuleSetSlug)
  }

  // 3. 控制器不可用时，热切换模式和全断按钮必须禁用
  if (state.controllerAvailability.state !== "available") {
    expect(view.ModeSwitchControl.disabled).toBe(true)
    expect(view.CloseAllConnectionsButton.disabled).toBe(true)
  }

  // 4. 提交中的确认弹窗不可被直接关闭
  if (view.CloseConnectionConfirmModal.submitting) {
    expect(view.CloseConnectionConfirmModal.canDismiss).toBe(false)
  }
  if (view.CloseAllConnectionsConfirmModal.submitting) {
    expect(view.CloseAllConnectionsConfirmModal.canDismiss).toBe(false)
  }
  if (view.DeleteRuleSetConfirmModal.submitting) {
    expect(view.DeleteRuleSetConfirmModal.canDismiss).toBe(false)
  }
}

describe("FlClash state machine invariants", () => {
  it("确定性伪随机事件流每步保持全部不变量且收尾不卡死", () => {
    const store = createFlClashStore({
      ruleSetSlugs: ["ai-us", "direct-extra"],
      activeRuleSetSlug: "ai-us",
    })

    const pool: readonly FlClashEvent[] = [
      { type: "SELECT_TAB", tab: "status" },
      { type: "SELECT_TAB", tab: "providers" },
      { type: "SELECT_TAB", tab: "ruleSets" },
      { type: "SELECT_TAB", tab: "routing" },
      { type: "SELECT_TAB", tab: "resources" },
      { type: "SELECT_STATUS_SUBTAB", subTab: "proxies" },
      { type: "SELECT_STATUS_SUBTAB", subTab: "connections" },
      {
        type: "SYNC_RUNTIME",
        availability: { state: "available", message: null },
        mode: "rule",
        connectionTotal: 5,
      },
      {
        type: "SYNC_RUNTIME",
        availability: { state: "controller_disabled", message: null },
        mode: null,
        connectionTotal: 0,
      },
      { type: "REQUEST_SET_MODE", mode: "global" },
      { type: "SET_MODE_OK", mode: "global" },
      { type: "SET_MODE_ERR", message: "timeout" },
      { type: "OPEN_CLOSE_ALL_CONNECTIONS" },
      {
        type: "OPEN_CLOSE_CONNECTION",
        connectionId: "c1",
        destination: "example.com",
        process: "curl",
      },
      { type: "CONFIRM_CLOSE_CONNECTIONS" },
      { type: "CLOSE_CONNECTIONS_OK" },
      { type: "CLOSE_CONNECTIONS_ERR", message: "failed" },
      {
        type: "OPEN_DELETE_RULE_SET",
        slug: "ai-us",
        name: "AI",
        ruleCount: 3,
      },
      { type: "CONFIRM_DELETE_RULE_SET" },
      { type: "DELETE_RULE_SET_OK", slug: "ai-us" },
      { type: "SYNC_RULE_SETS", slugs: ["ai-us", "direct-extra"] },
      {
        type: "OPEN_EXPORT_REUSE",
        mounts: [{ slug: "ai-us", target: "DIRECT" }],
      },
      { type: "OPEN_IMPORT_RULES", source: "runtimeConfig" },
      { type: "CONFIRM_IMPORT_RULES" },
      { type: "IMPORT_RULES_OK", targetSlug: "ai-us" },
      { type: "CLOSE_OVERLAY" },
    ]

    let seed = 42
    const nextInt = (max: number): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed % max
    }

    for (let step = 0; step < 120; step += 1) {
      const event = pool[nextInt(pool.length)]
      if (event) store.dispatch(event)
      checkInvariants(store)
    }

    // 结束态回收：发完完成事件并关闭弹窗后，绝不卡死在中间态
    store.dispatch({ type: "CLOSE_CONNECTIONS_OK" })
    store.dispatch({ type: "DELETE_RULE_SET_ERR", message: "cancelled" })
    store.dispatch({ type: "IMPORT_RULES_ERR", message: "cancelled" })
    store.dispatch({ type: "CLOSE_OVERLAY" })
    expect(store.getState().overlay.kind).toBe("none")
    checkInvariants(store)
  })
})
