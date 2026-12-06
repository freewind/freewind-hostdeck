/**
 * AI 通话页纯函数状态机（SSOT）。
 *
 * 按 overlay.kind 分表管理互斥浮层与弹窗，同时保证：
 * 1. 无通话角色时点击「新通话」直接引导打开角色管理弹窗；
 * 2. 按住说话即刻解锁并打断正在朗读的 TTS；上滑 > 60px 松开或 < 0.5s 误触丢弃音频；
 * 3. thinking 增量绝不进入 liveText 或 TTS；
 * 4. 打断流（abort）不报故障错误，断连未见 done 帧才标结果未知；
 * 5. 无意义或非法条件下的事件原样返回上一状态引用。
 */

import { createStateTable, createStore } from "../../_shared/machine"
import { validatePersonaDraft } from "./protocol"
import type {
  AiCallEvent,
  AiCallOverlay,
  AiCallState,
  CallPersonaSummary,
} from "./types"

export const createInitialAiCallState = (
  patch?: Partial<AiCallState>
): AiCallState => ({
  sessionsStatus: "loading",
  sessions: [],
  personas: [],
  selectedSessionId: null,
  selectedPersonaId: null,
  creatingSession: false,
  messages: [],
  liveText: "",
  holding: false,
  cancelingGesture: false,
  recognizing: false,
  pendingClips: 0,
  pendingPartsCount: 0,
  busy: false,
  speaking: false,
  talkError: null,
  notice: null,
  callError: null,
  overlay: { kind: "none" },
  ...patch,
})

export const resolveActiveCallSessionId = (state: AiCallState): string | null =>
  state.selectedSessionId ?? state.sessions[0]?.id ?? null

export const resolveActivePersonaId = (state: AiCallState): string | null =>
  state.selectedPersonaId ?? state.personas[0]?.id ?? null

const isOverlaySubmitting = (overlay: AiCallOverlay): boolean =>
  (overlay.kind === "personaDialog" ||
    overlay.kind === "confirmDeletePersona") &&
  overlay.submitting

const upsertPersona = (
  personas: readonly CallPersonaSummary[],
  next: CallPersonaSummary
): readonly CallPersonaSummary[] => {
  const exists = personas.some((item) => item.id === next.id)
  if (!exists) return [...personas, next]
  return personas.map((item) => (item.id === next.id ? next : item))
}

const commonHandlers = {
  SYNC_SESSIONS: (
    state: AiCallState,
    event: Extract<AiCallEvent, { readonly type: "SYNC_SESSIONS" }>
  ): AiCallState => {
    const nextSelected =
      state.selectedSessionId !== null &&
      event.sessions.some((item) => item.id === state.selectedSessionId)
        ? state.selectedSessionId
        : null
    return {
      ...state,
      sessionsStatus: event.status,
      sessions: event.sessions,
      selectedSessionId: nextSelected,
    }
  },
  SYNC_PERSONAS: (
    state: AiCallState,
    event: Extract<AiCallEvent, { readonly type: "SYNC_PERSONAS" }>
  ): AiCallState => {
    const nextSelectedPersona =
      state.selectedPersonaId !== null &&
      event.personas.some((item) => item.id === state.selectedPersonaId)
        ? state.selectedPersonaId
        : null
    return {
      ...state,
      personas: event.personas,
      selectedPersonaId: nextSelectedPersona,
    }
  },
  SYNC_DETAIL: (
    state: AiCallState,
    event: Extract<AiCallEvent, { readonly type: "SYNC_DETAIL" }>
  ): AiCallState => {
    if (resolveActiveCallSessionId(state) !== event.sessionId) return state
    return {
      ...state,
      messages: event.messages,
      sessions: state.sessions.map((item) =>
        item.id === event.sessionId
          ? {
              ...item,
              status: event.status,
              messageCount: event.messages.length,
            }
          : item
      ),
    }
  },
  SELECT_PERSONA: (
    state: AiCallState,
    event: Extract<AiCallEvent, { readonly type: "SELECT_PERSONA" }>
  ): AiCallState => {
    if (!state.personas.some((item) => item.id === event.personaId)) {
      return state
    }
    if (state.selectedPersonaId === event.personaId) return state
    return { ...state, selectedPersonaId: event.personaId }
  },
  START_NEW_CALL: (state: AiCallState): AiCallState => {
    if (state.creatingSession) return state
    const personaId = resolveActivePersonaId(state)
    if (personaId === null) {
      if (state.overlay.kind === "personaDialog") return state
      return {
        ...state,
        overlay: {
          kind: "personaDialog",
          draft: null,
          submitting: false,
          error: null,
        },
      }
    }
    return { ...state, creatingSession: true }
  },
  CREATE_CALL_OK: (
    state: AiCallState,
    event: Extract<AiCallEvent, { readonly type: "CREATE_CALL_OK" }>
  ): AiCallState => ({
    ...state,
    sessionsStatus: "ready",
    sessions: [
      event.session,
      ...state.sessions.filter((item) => item.id !== event.session.id),
    ],
    selectedSessionId: event.session.id,
    creatingSession: false,
    messages: [],
    liveText: "",
    busy: false,
    speaking: false,
    callError: null,
    notice: null,
    overlay:
      state.overlay.kind === "historySheet" ? { kind: "none" } : state.overlay,
  }),
  CREATE_CALL_ERR: (
    state: AiCallState,
    event: Extract<AiCallEvent, { readonly type: "CREATE_CALL_ERR" }>
  ): AiCallState => {
    if (!state.creatingSession) return state
    return {
      ...state,
      creatingSession: false,
      callError: event.message,
    }
  },
  TRANSCRIBE_START: (state: AiCallState): AiCallState => {
    if (state.recognizing || state.pendingClips <= 0) return state
    return {
      ...state,
      recognizing: true,
      pendingClips: state.pendingClips - 1,
    }
  },
  TRANSCRIBE_OK: (
    state: AiCallState,
    event: Extract<AiCallEvent, { readonly type: "TRANSCRIBE_OK" }>
  ): AiCallState => {
    if (!state.recognizing) return state
    const trimmed = event.text.trim()
    if (!trimmed) {
      return {
        ...state,
        recognizing: false,
        notice: "没听清，再说一次",
      }
    }
    return {
      ...state,
      recognizing: false,
      pendingPartsCount: state.pendingPartsCount + 1,
      notice: null,
    }
  },
  TRANSCRIBE_EMPTY: (state: AiCallState): AiCallState => {
    if (!state.recognizing) return state
    return {
      ...state,
      recognizing: false,
      notice: "没听清，再说一次",
    }
  },
  TRANSCRIBE_ERR: (
    state: AiCallState,
    event: Extract<AiCallEvent, { readonly type: "TRANSCRIBE_ERR" }>
  ): AiCallState => {
    if (!state.recognizing) return state
    return {
      ...state,
      recognizing: false,
      notice: event.message || "识别失败，请再说一次",
    }
  },
  FLUSH_SEND_PROMPT: (
    state: AiCallState,
    event: Extract<AiCallEvent, { readonly type: "FLUSH_SEND_PROMPT" }>
  ): AiCallState => {
    const prompt = event.text.trim()
    if (!prompt || resolveActiveCallSessionId(state) === null) {
      return state.pendingPartsCount > 0
        ? { ...state, pendingPartsCount: 0 }
        : state
    }
    return {
      ...state,
      pendingPartsCount: 0,
      liveText: "",
      callError: null,
      busy: true,
    }
  },
  ABORT_STREAM: (state: AiCallState): AiCallState => {
    if (!state.busy) return state
    return { ...state, busy: false }
  },
  STREAM_TEXT_DELTA: (
    state: AiCallState,
    event: Extract<AiCallEvent, { readonly type: "STREAM_TEXT_DELTA" }>
  ): AiCallState => {
    if (!state.busy || !event.delta) return state
    return { ...state, liveText: state.liveText + event.delta }
  },
  STREAM_THINKING_DELTA: (state: AiCallState): AiCallState => state,
  STREAM_ERROR: (
    state: AiCallState,
    event: Extract<AiCallEvent, { readonly type: "STREAM_ERROR" }>
  ): AiCallState => {
    if (!state.busy) return state
    return { ...state, callError: event.message }
  },
  STREAM_DONE: (state: AiCallState): AiCallState => {
    if (!state.busy) return state
    return { ...state, busy: false }
  },
  STREAM_DISCONNECTED: (state: AiCallState): AiCallState => {
    if (!state.busy) return state
    return {
      ...state,
      busy: false,
      callError: "连接中断，结果未知，请重新点开这次通话核实",
    }
  },
  STREAM_FAILED: (
    state: AiCallState,
    event: Extract<AiCallEvent, { readonly type: "STREAM_FAILED" }>
  ): AiCallState => {
    if (!state.busy) return state
    return {
      ...state,
      busy: false,
      callError: event.aborted
        ? state.callError
        : event.message || "请求失败，请重试",
    }
  },
  TTS_START: (state: AiCallState): AiCallState =>
    state.speaking ? state : { ...state, speaking: true },
  TTS_SETTLED: (state: AiCallState): AiCallState =>
    state.speaking ? { ...state, speaking: false } : state,
  TTS_CANCEL: (state: AiCallState): AiCallState =>
    state.speaking ? { ...state, speaking: false } : state,
}

const selectSessionHandler = (
  state: AiCallState,
  event: Extract<AiCallEvent, { readonly type: "SELECT_SESSION" }>
): AiCallState => {
  if (!state.sessions.some((item) => item.id === event.sessionId)) return state
  const closingHistory = state.overlay.kind === "historySheet"
  if (resolveActiveCallSessionId(state) === event.sessionId) {
    return closingHistory ? { ...state, overlay: { kind: "none" } } : state
  }
  return {
    ...state,
    selectedSessionId: event.sessionId,
    messages: [],
    liveText: "",
    speaking: false,
    callError: null,
    overlay: closingHistory ? { kind: "none" } : state.overlay,
  }
}

export const transitionAiCall = createStateTable<
  AiCallState,
  AiCallEvent,
  AiCallOverlay["kind"]
>({
  getMode: (state) => state.overlay.kind,
  onAny: commonHandlers,
  states: {
    none: {
      SELECT_SESSION: selectSessionHandler,
      OPEN_HISTORY: (state) => {
        if (resolveActiveCallSessionId(state) === null) return state
        return { ...state, overlay: { kind: "historySheet" } }
      },
      OPEN_PERSONA_DIALOG: (state) => ({
        ...state,
        overlay: {
          kind: "personaDialog",
          draft: null,
          submitting: false,
          error: null,
        },
      }),
      PTT_PRESS_START: (state) => {
        if (resolveActiveCallSessionId(state) === null || state.holding) {
          return state
        }
        return {
          ...state,
          holding: true,
          cancelingGesture: false,
          speaking: false,
          notice: null,
          talkError: null,
        }
      },
      PTT_PRESS_ERR: (state, event) => ({
        ...state,
        holding: false,
        cancelingGesture: false,
        talkError: event.message,
      }),
      PTT_MOVE_CANCEL: (state, event) => {
        if (!state.holding || state.cancelingGesture === event.canceling) {
          return state
        }
        return { ...state, cancelingGesture: event.canceling }
      },
      PTT_RELEASE: (state, event) => {
        if (!state.holding) return state
        const dropped = state.cancelingGesture || event.tooShort
        return {
          ...state,
          holding: false,
          cancelingGesture: false,
          pendingClips: dropped ? state.pendingClips : state.pendingClips + 1,
        }
      },
    },
    historySheet: {
      SELECT_SESSION: selectSessionHandler,
      CLOSE_OVERLAY: (state) => ({ ...state, overlay: { kind: "none" } }),
    },
    personaDialog: {
      START_CREATE_PERSONA: (state) => {
        if (
          state.overlay.kind !== "personaDialog" ||
          state.overlay.submitting
        ) {
          return state
        }
        return {
          ...state,
          overlay: {
            ...state.overlay,
            draft: {
              id: null,
              name: "",
              systemPrompt: "",
              providerId: "",
              modelId: "",
            },
            error: null,
          },
        }
      },
      START_EDIT_PERSONA: (state, event) => {
        if (
          state.overlay.kind !== "personaDialog" ||
          state.overlay.submitting
        ) {
          return state
        }
        const target = state.personas.find(
          (item) => item.id === event.personaId
        )
        if (!target) return state
        return {
          ...state,
          overlay: {
            ...state.overlay,
            draft: {
              id: target.id,
              name: target.name,
              systemPrompt: target.systemPrompt,
              providerId: target.providerId ?? "",
              modelId: target.modelId ?? "",
            },
            error: null,
          },
        }
      },
      UPDATE_PERSONA_DRAFT: (state, event) => {
        if (
          state.overlay.kind !== "personaDialog" ||
          state.overlay.draft === null ||
          state.overlay.submitting
        ) {
          return state
        }
        return {
          ...state,
          overlay: {
            ...state.overlay,
            draft: {
              ...state.overlay.draft,
              name: event.name ?? state.overlay.draft.name,
              systemPrompt:
                event.systemPrompt ?? state.overlay.draft.systemPrompt,
              providerId: event.providerId ?? state.overlay.draft.providerId,
              modelId: event.modelId ?? state.overlay.draft.modelId,
            },
            error: null,
          },
        }
      },
      CANCEL_PERSONA_DRAFT: (state) => {
        if (
          state.overlay.kind !== "personaDialog" ||
          state.overlay.draft === null ||
          state.overlay.submitting
        ) {
          return state
        }
        return {
          ...state,
          overlay: { ...state.overlay, draft: null, error: null },
        }
      },
      SUBMIT_PERSONA: (state) => {
        if (
          state.overlay.kind !== "personaDialog" ||
          state.overlay.draft === null ||
          state.overlay.submitting
        ) {
          return state
        }
        if (!validatePersonaDraft(state.overlay.draft).ok) return state
        return {
          ...state,
          overlay: { ...state.overlay, submitting: true, error: null },
        }
      },
      SAVE_PERSONA_OK: (state, event) => {
        if (state.overlay.kind !== "personaDialog") return state
        return {
          ...state,
          personas: upsertPersona(state.personas, event.persona),
          overlay: {
            kind: "personaDialog",
            draft: null,
            submitting: false,
            error: null,
          },
        }
      },
      SAVE_PERSONA_ERR: (state, event) => {
        if (state.overlay.kind !== "personaDialog") return state
        return {
          ...state,
          overlay: {
            ...state.overlay,
            submitting: false,
            error: event.message,
          },
        }
      },
      OPEN_DELETE_PERSONA: (state, event) => {
        if (
          state.overlay.kind !== "personaDialog" ||
          state.overlay.submitting
        ) {
          return state
        }
        const target = state.personas.find(
          (item) => item.id === event.personaId
        )
        if (!target) return state
        return {
          ...state,
          overlay: {
            kind: "confirmDeletePersona",
            personaId: target.id,
            personaName: target.name,
            submitting: false,
          },
        }
      },
      CLOSE_OVERLAY: (state) =>
        isOverlaySubmitting(state.overlay)
          ? state
          : { ...state, overlay: { kind: "none" } },
    },
    confirmDeletePersona: {
      CONFIRM_DELETE_PERSONA: (state) => {
        if (
          state.overlay.kind !== "confirmDeletePersona" ||
          state.overlay.submitting
        ) {
          return state
        }
        return {
          ...state,
          overlay: { ...state.overlay, submitting: true },
        }
      },
      DELETE_PERSONA_OK: (state, event) => {
        const nextPersonas = state.personas.filter(
          (item) => item.id !== event.personaId
        )
        return {
          ...state,
          personas: nextPersonas,
          selectedPersonaId:
            state.selectedPersonaId === event.personaId
              ? null
              : state.selectedPersonaId,
          overlay: {
            kind: "personaDialog",
            draft: null,
            submitting: false,
            error: null,
          },
        }
      },
      DELETE_PERSONA_ERR: (state) =>
        state.overlay.kind === "confirmDeletePersona"
          ? {
              ...state,
              overlay: {
                kind: "personaDialog",
                draft: null,
                submitting: false,
                error: null,
              },
            }
          : state,
      CLOSE_OVERLAY: (state) =>
        isOverlaySubmitting(state.overlay)
          ? state
          : {
              ...state,
              overlay: {
                kind: "personaDialog",
                draft: null,
                submitting: false,
                error: null,
              },
            },
    },
  },
})

export const createAiCallStore = (patch?: Partial<AiCallState>) =>
  createStore(createInitialAiCallState(patch), transitionAiCall)
