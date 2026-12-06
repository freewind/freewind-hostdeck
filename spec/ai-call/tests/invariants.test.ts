import { describe, expect, it } from "vitest"
import { createSeededRng } from "../../_shared/invariants"
import {
  createAiCallStore,
  createInitialAiCallState,
  transitionAiCall,
} from "../src/aiCallMachine"
import type { AiCallEvent } from "../src/types"
import { deriveAiCallView } from "../src/view"

const checkInvariants = (store: ReturnType<typeof createAiCallStore>) => {
  const state = store.getState()
  const view = deriveAiCallView(state)

  // 1. 互斥浮层不变量：同一时刻最多打开一个抽屉或弹窗
  const openOverlayCount = [
    view.HistorySheet.open,
    view.PersonaManagerDialog.open,
    view.DeletePersonaConfirmModal.open,
  ].filter(Boolean).length
  expect(openOverlayCount).toBeLessThanOrEqual(1)

  // 2. 空态与通话台互斥（且加载中两块都不展示）
  if (view.SessionsLoadingSkeleton.visible) {
    expect(view.EmptyCallState.visible).toBe(false)
    expect(view.CallStage.visible).toBe(false)
  } else {
    expect(view.EmptyCallState.visible).toBe(!view.CallStage.visible)
  }

  // 3. 只有按住时才能处于取消滑出态
  if (!state.holding) {
    expect(state.cancelingGesture).toBe(false)
  }

  // 4. 提交中的弹窗不可直接关闭
  if (view.PersonaManagerDialog.submitting) {
    expect(view.PersonaManagerDialog.canDismiss).toBe(false)
  }
  if (view.DeletePersonaConfirmModal.submitting) {
    expect(view.DeletePersonaConfirmModal.canDismiss).toBe(false)
  }

  // 5. 选中的会话若非空，必须存在于当前会话列表中
  if (view.CallStage.activeSessionId !== null) {
    expect(
      state.sessions.some((item) => item.id === view.CallStage.activeSessionId)
    ).toBe(true)
  }
}

describe("AI Call state machine invariants", () => {
  it("无意义事件原样返回上一状态引用", () => {
    const base = createInitialAiCallState({ sessionsStatus: "ready" })
    expect(transitionAiCall(base, { type: "PTT_PRESS_START" })).toBe(base)
    expect(transitionAiCall(base, { type: "ABORT_STREAM" })).toBe(base)
    expect(
      transitionAiCall(base, {
        type: "STREAM_THINKING_DELTA",
        delta: "内部思考",
      })
    ).toBe(base)
    expect(transitionAiCall(base, { type: "CLOSE_OVERLAY" })).toBe(base)
  })

  it("确定性伪随机事件流每步保持全部不变量且收尾可恢复干净态", () => {
    const store = createAiCallStore({
      sessionsStatus: "ready",
      personas: [
        {
          id: "p1",
          name: "顾问",
          systemPrompt: "",
          providerId: "openai",
          modelId: "gpt-5",
        },
      ],
      sessions: [
        {
          id: "c1",
          title: "通话一",
          status: "idle",
          messageCount: 0,
          personaId: "p1",
          finishedAt: null,
        },
      ],
    })

    const pool: readonly AiCallEvent[] = [
      { type: "SELECT_PERSONA", personaId: "p1" },
      { type: "SELECT_SESSION", sessionId: "c1" },
      { type: "OPEN_HISTORY" },
      { type: "OPEN_PERSONA_DIALOG" },
      { type: "START_CREATE_PERSONA" },
      {
        type: "UPDATE_PERSONA_DRAFT",
        name: "新角色",
        providerId: "openai",
        modelId: "gpt-5",
      },
      { type: "SUBMIT_PERSONA" },
      { type: "SAVE_PERSONA_ERR", message: "保存失败" },
      { type: "OPEN_DELETE_PERSONA", personaId: "p1" },
      { type: "CONFIRM_DELETE_PERSONA" },
      { type: "DELETE_PERSONA_ERR" },
      { type: "CLOSE_OVERLAY" },
      { type: "PTT_PRESS_START" },
      { type: "PTT_MOVE_CANCEL", canceling: true },
      { type: "PTT_MOVE_CANCEL", canceling: false },
      { type: "PTT_RELEASE", tooShort: false },
      { type: "PTT_RELEASE", tooShort: true },
      { type: "TRANSCRIBE_START" },
      { type: "TRANSCRIBE_OK", text: "你好" },
      { type: "TRANSCRIBE_EMPTY" },
      { type: "TRANSCRIBE_ERR", message: "识别超时" },
      { type: "FLUSH_SEND_PROMPT", text: "你好" },
      { type: "STREAM_TEXT_DELTA", delta: "在的。" },
      { type: "STREAM_THINKING_DELTA", delta: "思考中" },
      { type: "TTS_START" },
      { type: "TTS_SETTLED" },
      { type: "STREAM_DONE" },
      { type: "ABORT_STREAM" },
    ]

    const nextInt = createSeededRng(73)
    for (let step = 0; step < 150; step += 1) {
      const event = pool[nextInt(pool.length)]
      if (event) store.dispatch(event)
      checkInvariants(store)
    }

    store.dispatch({ type: "SAVE_PERSONA_ERR", message: "reset" })
    store.dispatch({ type: "DELETE_PERSONA_ERR" })
    store.dispatch({ type: "CLOSE_OVERLAY" })
    store.dispatch({ type: "CLOSE_OVERLAY" })
    store.dispatch({ type: "PTT_RELEASE", tooShort: true })
    store.dispatch({ type: "STREAM_DONE" })
    store.dispatch({ type: "TTS_SETTLED" })
    expect(store.getState().overlay.kind).toBe("none")
    checkInvariants(store)
  })
})
