import { describe, expect, it } from "vitest"
import { createSeededRng } from "../../_shared/invariants"
import { createCaddyStore } from "../src/caddyMachine"
import type { CaddyRulesResponse, CaddyVersionSummary } from "../src/protocol"
import type { CaddyEvent } from "../src/types"
import { deriveCaddyView } from "../src/view"

const baseData = (
  overrides?: Partial<CaddyRulesResponse>
): CaddyRulesResponse => ({
  status: {
    processRunning: true,
    version: "v2.9.1",
    configFile: "/Users/demo/.config/caddy/Caddyfile",
    binaryPath: "/Users/demo/bin/caddy",
    launchdLabel: "com.freewind.caddy",
    adminUrl: "http://127.0.0.1:2019",
    adminReachable: true,
    managedRegionPresent: true,
    readAt: 1735689600,
  },
  rules: [
    {
      id: "r1",
      name: "Web",
      note: "",
      matchKind: "host",
      host: "web.example.com",
      pathPrefix: null,
      stripPrefix: false,
      upstream: "127.0.0.1:51510",
      enabled: true,
      sortOrder: 0,
      createdAt: 1735689500,
      updatedAt: 1735689500,
    },
    {
      id: "r2",
      name: "Paused",
      note: "",
      matchKind: "path",
      host: null,
      pathPrefix: "/paused/*",
      stripPrefix: true,
      upstream: "127.0.0.1:4000",
      enabled: false,
      sortOrder: 1,
      createdAt: 1735689510,
      updatedAt: 1735689510,
    },
  ],
  externalRules: [
    {
      id: "ext-1",
      matchKind: "path",
      host: null,
      pathPrefix: "/ext/*",
      stripPrefix: false,
      upstream: "127.0.0.1:9000",
      line: 8,
    },
  ],
  unsupportedLines: 0,
  unsupportedSamples: [],
  appliedSignature: null,
  appliedAt: null,
  currentSignature: "sig-1",
  hasUnappliedChanges: true,
  managedRegionDrifted: false,
  changes: {
    added: [],
    updated: [],
    removed: [],
    enabled: [],
    disabled: [],
  },
  previewText: "",
  writable: true,
  blockedReason: null,
  ...overrides,
})

const sampleVersions: readonly CaddyVersionSummary[] = [
  {
    id: "v1",
    appliedAt: 1735689500,
    status: "success",
    message: "ok",
    ruleCount: 2,
  },
]

const checkInvariants = (store: ReturnType<typeof createCaddyStore>): void => {
  const state = store.getState()
  const view = deriveCaddyView(state)

  // 1. 互斥弹窗不变量：同一时刻至多打开一个弹窗
  const openModalCount = [
    view.RuleFormModal.open,
    view.DisableRuleConfirmModal.open,
    view.DeleteRuleConfirmModal.open,
    view.ApplyConfigConfirmModal.open,
    view.RestoreVersionConfirmModal.open,
  ].filter(Boolean).length
  expect(openModalCount).toBeLessThanOrEqual(1)

  // 2. 离线全局禁写不变量
  if (!state.online) {
    expect(view.writeDisabledReason).not.toBeNull()
    if (view.ready) {
      expect(view.OfflineAlert.visible).toBe(true)
    }
    expect(view.AddRuleButton.disabled).toBe(true)
    expect(view.ImportExternalRulesButton.disabled).toBe(true)
    expect(view.RuleListRegion.rowActionsDisabled).toBe(true)
    expect(view.ApplyConfigButton.disabled).toBe(true)
    expect(view.VersionPanelCard.restoreDisabled).toBe(true)
  }

  // 3. 写入或应用进行中时，对应弹窗不可关闭
  if (view.ruleBusy) {
    if (view.RuleFormModal.open)
      expect(view.RuleFormModal.canDismiss).toBe(false)
    if (view.DisableRuleConfirmModal.open) {
      expect(view.DisableRuleConfirmModal.canDismiss).toBe(false)
    }
    if (view.DeleteRuleConfirmModal.open) {
      expect(view.DeleteRuleConfirmModal.canDismiss).toBe(false)
    }
  }
  if (view.applyBusy) {
    if (view.ApplyConfigConfirmModal.open) {
      expect(view.ApplyConfigConfirmModal.canDismiss).toBe(false)
    }
    if (view.RestoreVersionConfirmModal.open) {
      expect(view.RestoreVersionConfirmModal.canDismiss).toBe(false)
    }
  }

  // 4. 闸门阻塞或无未应用变更时，禁止应用
  if (
    state.data === null ||
    !state.data.writable ||
    !state.data.hasUnappliedChanges
  ) {
    expect(view.ApplyConfigButton.disabled).toBe(true)
    expect(view.ApplyConfigConfirmModal.canConfirm).toBe(false)
  }

  // 5. applyBusy 与 applyUnknownResult 互斥
  expect(view.applyBusy && view.applyUnknownResult).toBe(false)

  // 6. 分区视图互斥：最多只有一个分区激活，未就绪时不展示任何分区
  const visibleTabRegions = [
    view.AddRuleButton.visible,
    view.ApplyPanelCard.visible,
    view.VersionPanelCard.visible,
  ].filter(Boolean).length
  expect(visibleTabRegions).toBe(view.ready ? 1 : 0)
}

describe("Caddy state machine invariants", () => {
  it("无意义事件保持原状态引用不变且不通知订阅者", () => {
    const store = createCaddyStore({
      online: true,
      tab: "rules",
      data: baseData({ writable: false, blockedReason: "blocked" }),
    })
    let notified = 0
    store.subscribe(() => {
      notified += 1
    })

    const before = store.getState()
    expect(store.dispatch({ type: "SET_ONLINE", online: true })).toBe(before)
    expect(store.dispatch({ type: "SELECT_TAB", tab: "rules" })).toBe(before)
    expect(store.dispatch({ type: "CLOSE_OVERLAY" })).toBe(before)
    expect(store.dispatch({ type: "OPEN_APPLY_CONFIRM" })).toBe(before)
    expect(store.dispatch({ type: "CLEAR_ACTION_FAILURE" })).toBe(before)
    expect(notified).toBe(0)
  })

  it("确定性伪随机事件流每步保持全部不变量且收尾不卡死", () => {
    const store = createCaddyStore({
      loadStatus: "ready",
      data: baseData(),
      versionsLoadStatus: "ready",
      versions: sampleVersions,
    })

    const pool: readonly CaddyEvent[] = [
      { type: "SET_ONLINE", online: false },
      { type: "SET_ONLINE", online: true },
      { type: "SELECT_TAB", tab: "rules" },
      { type: "SELECT_TAB", tab: "preview" },
      { type: "SELECT_TAB", tab: "versions" },
      { type: "FETCH_RULES_START" },
      { type: "FETCH_RULES_OK", data: baseData() },
      {
        type: "FETCH_RULES_OK",
        data: baseData({ writable: false, blockedReason: "未接管" }),
      },
      { type: "FETCH_RULES_ERR", message: "network error" },
      { type: "SET_RULE_SEARCH", search: "web" },
      { type: "SET_RULE_SEARCH", search: "" },
      { type: "TOGGLE_EXTERNAL_RULES" },
      { type: "CLEAR_ACTION_FAILURE" },
      { type: "OPEN_CREATE_RULE" },
      { type: "OPEN_EDIT_RULE", ruleId: "r1" },
      {
        type: "SUBMIT_RULE_FORM",
        input: {
          name: "",
          note: "",
          matchKind: "host",
          host: "bad.example.com",
          pathPrefix: null,
          stripPrefix: false,
          upstream: "127.0.0.1:8080",
          enabled: true,
        },
      },
      {
        type: "SUBMIT_RULE_FORM",
        input: {
          name: "New Rule",
          note: "",
          matchKind: "host",
          host: "new.example.com",
          pathPrefix: null,
          stripPrefix: false,
          upstream: "127.0.0.1:8080",
          enabled: true,
        },
      },
      { type: "RULE_FORM_OK", data: baseData() },
      { type: "RULE_FORM_ERR", message: "409 conflict" },
      { type: "ENABLE_RULE_START", ruleId: "r2" },
      { type: "OPEN_DISABLE_RULE", ruleId: "r1" },
      { type: "CONFIRM_DISABLE_RULE" },
      { type: "OPEN_DELETE_RULE", ruleId: "r2" },
      { type: "CONFIRM_DELETE_RULE" },
      { type: "IMPORT_RULES_START" },
      { type: "RULE_MUTATION_OK", data: baseData() },
      { type: "RULE_MUTATION_ERR", message: "mutation failed" },
      { type: "OPEN_APPLY_CONFIRM" },
      { type: "CONFIRM_APPLY", requestId: "req_apply_1" },
      { type: "OPEN_RESTORE_CONFIRM", versionId: "v1" },
      { type: "CONFIRM_RESTORE", requestId: "req_restore_1" },
      { type: "APPLY_TASK_ACCEPTED", taskId: "task-1" },
      {
        type: "APPLY_TASK_OK",
        data: baseData({ hasUnappliedChanges: false }),
        versions: sampleVersions,
      },
      { type: "APPLY_TASK_ERR", message: "reload failed" },
      { type: "APPLY_TASK_UNKNOWN", message: "reload timed out" },
      {
        type: "RECONCILE_APPLY_OK",
        data: baseData({ hasUnappliedChanges: false }),
        versions: sampleVersions,
      },
      { type: "CLOSE_OVERLAY" },
    ]

    const nextInt = createSeededRng(2026)
    for (let step = 0; step < 160; step += 1) {
      const event = pool[nextInt(pool.length)]
      if (event) store.dispatch(event)
      checkInvariants(store)
    }

    // 收尾解锁验证：无论当前处于任何进行中/未知态，均应可干净收敛回空闲
    store.dispatch({ type: "SET_ONLINE", online: true })
    store.dispatch({ type: "RULE_FORM_ERR", message: "aborted" })
    store.dispatch({ type: "RULE_MUTATION_ERR", message: "aborted" })
    store.dispatch({ type: "APPLY_TASK_ERR", message: "aborted" })
    store.dispatch({
      type: "APPLY_TASK_OK",
      data: baseData(),
      versions: sampleVersions,
    })
    store.dispatch({ type: "CLOSE_OVERLAY" })

    const finalState = store.getState()
    expect(finalState.overlay.kind).toBe("none")
    expect(finalState.ruleMutation.kind).toBe("idle")
    expect(finalState.applyTask.kind).toBe("idle")
    checkInvariants(store)
  })
})
