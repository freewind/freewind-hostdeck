import { describe, expect, it } from "vitest"
import { createSeededRng } from "../../_shared/invariants"
import {
  createAiAssistantStore,
  createInitialAiAssistantState,
  isChatRunning,
  transitionAiAssistant,
} from "../src/aiAssistantMachine"
import type { AiAssistantEvent } from "../src/types"
import { deriveAiAssistantView } from "../src/view"

const checkInvariants = (store: ReturnType<typeof createAiAssistantStore>) => {
  const state = store.getState()
  const view = deriveAiAssistantView(state)

  // 1. 运行中严禁新建对话（按钮禁用），且允许停止
  if (isChatRunning(state)) {
    expect(view.NewConversationButton.disabled).toBe(true)
    expect(view.RunningHintText.visible).toBe(true)
    expect(view.AssistantAgentChat.canStop).toBe(true)
    expect(view.AssistantAgentChat.canSend).toBe(false)
  } else {
    expect(view.NewConversationButton.disabled).toBe(false)
    expect(view.RunningHintText.visible).toBe(false)
    expect(view.AssistantAgentChat.canStop).toBe(false)
  }

  // 2. 未配置模型或设置加载失败/加载中时，绝不展示对话区
  if (state.settingsStatus !== "ready" || !state.configured) {
    expect(view.AssistantAgentChat.visible).toBe(false)
    expect(view.AssistantAgentChat.canSend).toBe(false)
  }

  // 3. 浮层关闭时禁止发送对话，且待跳转标志与弹窗打开互斥
  if (!view.AiAssistantSheet.open) {
    expect(view.AssistantAgentChat.canSend).toBe(false)
  }
  if (view.AiAssistantSheet.pendingNavigation === "piModelSettings") {
    expect(view.AiAssistantSheet.open).toBe(false)
  }

  // 4. 设置卡片模型目录未就绪或提交中时，禁止提交
  if (!view.PiAssistantSettingsCard.directoryReady) {
    expect(view.PiAssistantSettingsCard.canSubmit).toBe(false)
  }
  if (view.PiAssistantSettingsCard.submitting) {
    expect(view.PiAssistantSettingsCard.canSubmit).toBe(false)
  }
}

describe("AI Assistant state machine invariants", () => {
  it("无意义事件原样返回上一状态引用", () => {
    const base = createInitialAiAssistantState({
      open: true,
      settingsStatus: "ready",
      configured: false,
    })
    expect(
      transitionAiAssistant(base, { type: "SEND_PROMPT", prompt: "hi" })
    ).toBe(base)
    expect(transitionAiAssistant(base, { type: "STOP_CHAT" })).toBe(base)
    expect(transitionAiAssistant(base, { type: "RESET_CONVERSATION" })).toBe(
      base
    )
    expect(
      transitionAiAssistant(base, { type: "CONSUME_INITIAL_CONTEXT" })
    ).toBe(base)
  })

  it("确定性伪随机事件流每步保持全部不变量且可收尾回空闲", () => {
    const store = createAiAssistantStore({
      open: true,
      settingsStatus: "ready",
      configured: true,
    })

    const pool: readonly AiAssistantEvent[] = [
      { type: "OPEN_DIALOG", context: "页面快照" },
      { type: "CLOSE_DIALOG" },
      { type: "CONSUME_INITIAL_CONTEXT" },
      { type: "OPEN_MODEL_SETTINGS" },
      { type: "ACK_NAVIGATION" },
      { type: "SYNC_SETTINGS", status: "ready", configured: true },
      { type: "SYNC_SETTINGS", status: "ready", configured: false },
      { type: "SEND_PROMPT", prompt: "查一下磁盘" },
      { type: "SET_SESSION_ID", sessionId: "s1" },
      { type: "SET_EXECUTION_ID", executionId: "e1" },
      { type: "STREAM_DELTA", kind: "thinking", delta: "思考" },
      { type: "STREAM_DELTA", kind: "text", delta: "完成" },
      {
        type: "STREAM_TOOL",
        toolCallId: "tc1",
        name: "call_computer_manager_api",
        status: "running",
        input: { method: "GET", path: "/api/health" },
      },
      {
        type: "STREAM_TOOL",
        toolCallId: "tc1",
        name: "call_computer_manager_api",
        status: "done",
        output: { status: 200 },
      },
      { type: "STREAM_DONE", status: "done", sessionId: "s1", message: null },
      { type: "STREAM_DISCONNECTED" },
      { type: "STOP_CHAT" },
      { type: "RESET_CONVERSATION" },
      {
        type: "SYNC_MODEL_DIRECTORY",
        status: "ready",
        providersCount: 1,
        providerKnown: true,
        modelKnown: true,
      },
      { type: "SUBMIT_SETTINGS_CARD" },
      { type: "SAVE_SETTINGS_OK", configured: true },
      { type: "SAVE_SETTINGS_ERR", status: 409, message: "conflict" },
      { type: "REREAD_SETTINGS_OK" },
    ]

    const nextInt = createSeededRng(99)
    for (let step = 0; step < 150; step += 1) {
      const event = pool[nextInt(pool.length)]
      if (event) store.dispatch(event)
      checkInvariants(store)
    }

    store.dispatch({ type: "STOP_CHAT" })
    store.dispatch({ type: "SAVE_SETTINGS_OK", configured: true })
    store.dispatch({ type: "RESET_CONVERSATION" })
    expect(store.getState().chatStatus).toBe("ready")
    checkInvariants(store)
  })
})
