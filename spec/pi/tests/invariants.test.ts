import { describe, expect, it } from "vitest"
import { createSeededRng } from "../../_shared/invariants"
import { createPiStore } from "../src/piMachine"
import type { PiProviderEntry } from "../src/protocol"
import type { PiEvent } from "../src/types"
import { derivePiView } from "../src/view"

const sampleProviders: readonly PiProviderEntry[] = [
  {
    id: "openai",
    name: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    api: "openai-completions",
    hasApiKey: true,
    apiKeyPreview: "••••cdef",
    models: [{ id: "gpt-4o", name: "GPT-4o", maxTokens: 4096 }],
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    api: "openai-completions",
    hasApiKey: true,
    apiKeyPreview: "••••1234",
    models: [
      {
        id: "deepseek-r1",
        maxTokens: 8192,
        thinkingLevelMap: { off: null, low: "low", high: "high" },
      },
      { id: "deepseek-chat", maxTokens: 4096 },
    ],
  },
]

const checkInvariants = (store: ReturnType<typeof createPiStore>) => {
  const state = store.getState()
  const view = derivePiView(state)

  // 1. 互斥浮层不变量：同一时刻最多打开 1 个弹窗/抽屉/确认框
  const openOverlayCount = [
    view.ProviderDraftDialog.open,
    view.ModelDraftDialog.open,
    view.DeleteProviderConfirmDialog.open,
    view.DeleteModelConfirmDialog.open,
    view.PlaygroundDrawerSheet.open,
    view.BenchmarkAllButton.confirmOpen,
  ].filter(Boolean).length
  expect(openOverlayCount).toBeLessThanOrEqual(1)

  // 2. 全部测速目标数始终等于全量模型数，不受搜索关键词缩减
  const totalModels = state.providers.reduce(
    (sum, p) => sum + p.models.length,
    0
  )
  expect(view.allBenchmarkTargets.length).toBe(totalModels)
  expect(view.BenchmarkAllButton.targetCount).toBe(totalModels)

  // 3. 只要存在未过期的在途测速或目标数为 0，「全部测速」按钮必须禁用
  if (totalModels === 0 || view.busyBenchmarkKeys.length > 0) {
    expect(view.BenchmarkAllButton.disabled).toBe(true)
  }

  // 4. Lab 运行期间禁止再次提交与清空会话，允许中止
  if (view.labBusy) {
    expect(view.LabSubmitButton.disabled).toBe(true)
    expect(view.LabClearSessionButton.disabled).toBe(true)
  }

  // 5. AI 助手选择失效时，保存按钮必须禁用且不允许进入 saving 态
  if (!view.assistantSelectionValid) {
    expect(view.SaveAiAssistantSettingsButton.disabled).toBe(true)
    expect(state.assistantSaving).toBe(false)
  }

  // 6. 提交中弹窗不可直接关闭
  if (
    view.ProviderDraftDialog.submitting ||
    view.ModelDraftDialog.submitting ||
    view.DeleteProviderConfirmDialog.deleting ||
    view.DeleteModelConfirmDialog.deleting
  ) {
    expect(
      view.ProviderDraftDialog.canDismiss &&
        view.ModelDraftDialog.canDismiss &&
        view.DeleteProviderConfirmDialog.canDismiss &&
        view.DeleteModelConfirmDialog.canDismiss
    ).toBe(false)
  }
}

describe("Pi state machine invariants", () => {
  it("无意义事件原样返回状态引用且不触发订阅", () => {
    const store = createPiStore()
    let notified = 0
    store.subscribe(() => {
      notified += 1
    })

    const before = store.getState()
    expect(store.dispatch({ type: "CLOSE_OVERLAY" })).toBe(before)
    expect(store.dispatch({ type: "SELECT_TAB", tab: "models" })).toBe(before)
    expect(store.dispatch({ type: "LAB_CANCEL_START" })).toBe(before)
    expect(notified).toBe(0)
  })

  it("Lab 提交返回结果未知时保留 activeRunId 以核实，不清空运行标识", () => {
    const store = createPiStore({
      activeTab: "probe",
      labProviderId: "openai",
      labModelId: "gpt-4o",
    })
    store.dispatch({ type: "LAB_SUBMIT_START", requestId: "req_unknown_0001" })
    store.dispatch({ type: "LAB_SUBMIT_UNKNOWN" })
    expect(store.getState().labActiveRunId).toBe("req_unknown_0001")
    expect(store.getState().labSubmitting).toBe(false)
    expect(derivePiView(store.getState()).labBusy).toBe(true)
  })

  it("确定性伪随机事件流每步保持不变量", () => {
    const store = createPiStore({
      modelsStatus: "ready",
      providers: sampleProviders,
      modelsSignature:
        "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      piSettingsStatus: "ready",
      piSettingsSignature:
        "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      piSettings: { defaultProvider: "openai", defaultModel: "gpt-4o" },
      assistantStatus: "ready",
      assistantSignature:
        "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      assistantSettings: { providerId: "openai", modelId: "gpt-4o" },
    })

    const pool: readonly PiEvent[] = [
      { type: "TICK_CLOCK", nowMs: 1_700_000_000_000 },
      { type: "TICK_CLOCK", nowMs: 1_700_000_080_000 },
      { type: "SELECT_TAB", tab: "models" },
      { type: "SELECT_TAB", tab: "history" },
      { type: "SELECT_TAB", tab: "settings" },
      { type: "SELECT_TAB", tab: "probe" },
      { type: "SELECT_TAB", tab: "chat" },
      { type: "SELECT_TAB", tab: "assistant" },
      { type: "SET_PROVIDER_KEYWORD", keyword: "deepseek" },
      { type: "SET_PROVIDER_KEYWORD", keyword: "" },
      { type: "TOGGLE_PROVIDER_VIEW" },
      { type: "OPEN_CREATE_PROVIDER" },
      { type: "OPEN_EDIT_PROVIDER", providerId: "openai" },
      { type: "OPEN_CREATE_MODEL", providerId: "openai" },
      { type: "OPEN_DELETE_PROVIDER", providerId: "openai" },
      { type: "CONFIRM_DELETE_PROVIDER" },
      {
        type: "OPEN_DELETE_MODEL",
        providerId: "deepseek",
        modelId: "deepseek-chat",
      },
      { type: "OPEN_BENCHMARK_ALL_CONFIRM" },
      { type: "CONFIRM_BENCHMARK_ALL" },
      {
        type: "START_BENCHMARK_TARGETS",
        targets: [{ providerId: "openai", modelId: "gpt-4o" }],
      },
      {
        type: "BENCHMARK_SUBMIT_ERR",
        providerId: "openai",
        modelId: "gpt-4o",
      },
      {
        type: "SELECT_LAB_PROVIDER",
        providerId: "deepseek",
        nextSessionId: "00000000-0000-4000-8000-000000000010",
      },
      {
        type: "SELECT_LAB_MODEL",
        modelId: "deepseek-r1",
        nextSessionId: "00000000-0000-4000-8000-000000000011",
      },
      { type: "LAB_SUBMIT_START", requestId: "req_inv_lab_00000001" },
      { type: "LAB_CANCEL_START" },
      { type: "LAB_CANCEL_OK" },
      {
        type: "LAB_CLEAR_SESSION_START",
      },
      {
        type: "LAB_CLEAR_SESSION_OK",
        nextSessionId: "00000000-0000-4000-8000-000000000012",
      },
      {
        type: "UPDATE_ASSISTANT_DRAFT",
        patch: { providerId: "missing", modelId: "missing" },
      },
      { type: "SAVE_ASSISTANT_START" },
      {
        type: "UPDATE_ASSISTANT_DRAFT",
        patch: { providerId: "openai", modelId: "gpt-4o" },
      },
      { type: "CLOSE_OVERLAY" },
    ]

    const nextInt = createSeededRng(202612)
    for (let step = 0; step < 200; step += 1) {
      const event = pool[nextInt(pool.length)]
      if (event) store.dispatch(event)
      checkInvariants(store)
    }
  })
})
