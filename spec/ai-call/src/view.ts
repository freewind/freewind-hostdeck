/**
 * AI 通话页无副作用视图派生（SSOT）。
 *
 * 所有语义组件的显隐、禁用、通话阶段、状态文案、去重临时气泡、轮询与弹窗均由 state 派生。
 */

import {
  resolveActiveCallSessionId,
  resolveActivePersonaId,
} from "./aiCallMachine"
import {
  type AiCallPhase,
  deriveCallPhase,
  deriveCallStatusLabel,
  isLiveTextAlreadyStored,
  validatePersonaDraft,
} from "./protocol"
import type { AiCallState } from "./types"

export type AiCallView = {
  readonly NewCallButton: { readonly disabled: boolean }
  readonly PersonaSelectorRow: {
    readonly visible: boolean
    readonly activePersonaId: string | null
  }
  readonly SessionsLoadingSkeleton: { readonly visible: boolean }
  readonly EmptyCallState: {
    readonly visible: boolean
    readonly createDisabled: boolean
  }
  readonly CallStage: {
    readonly visible: boolean
    readonly activeSessionId: string | null
    readonly pollingActive: boolean
  }
  readonly CallStatusIndicator: {
    readonly visible: boolean
    readonly phase: AiCallPhase
    readonly label: string
    readonly spinning: boolean
  }
  readonly CallErrorBanner: {
    readonly visible: boolean
    readonly message: string | null
  }
  readonly TranscriptListRegion: {
    readonly visible: boolean
    readonly empty: boolean
    readonly showLiveBubble: boolean
  }
  readonly PushToTalkPad: {
    readonly visible: boolean
    readonly holding: boolean
    readonly canceling: boolean
    readonly label: string
  }
  readonly HistorySheet: {
    readonly open: boolean
    readonly count: number
  }
  readonly PersonaManagerDialog: {
    readonly open: boolean
    readonly formOpen: boolean
    readonly canSave: boolean
    readonly submitting: boolean
    readonly canDismiss: boolean
    readonly errorMessage: string | null
  }
  readonly DeletePersonaConfirmModal: {
    readonly open: boolean
    readonly personaId: string | null
    readonly personaName: string | null
    readonly submitting: boolean
    readonly canDismiss: boolean
  }
}

export const deriveAiCallView = (state: AiCallState): AiCallView => {
  const activeSessionId = resolveActiveCallSessionId(state)
  const activePersonaId = resolveActivePersonaId(state)
  const activeSession =
    activeSessionId !== null
      ? (state.sessions.find((item) => item.id === activeSessionId) ?? null)
      : null
  const isLoading = state.sessionsStatus === "loading"
  const stageVisible = !isLoading && activeSessionId !== null
  const emptyVisible = !isLoading && activeSessionId === null
  const phase = deriveCallPhase({ speaking: state.speaking, busy: state.busy })
  const statusLabel = deriveCallStatusLabel({
    recognizing: state.recognizing,
    phase,
  })
  const errorMessage = state.talkError ?? state.notice ?? state.callError
  const alreadyStored = isLiveTextAlreadyStored(state.messages, state.liveText)
  const showLiveBubble = Boolean(state.liveText) && !alreadyStored
  const overlay = state.overlay

  return {
    NewCallButton: { disabled: state.creatingSession },
    PersonaSelectorRow: {
      visible: state.personas.length > 0,
      activePersonaId,
    },
    SessionsLoadingSkeleton: { visible: isLoading },
    EmptyCallState: {
      visible: emptyVisible,
      createDisabled: state.creatingSession,
    },
    CallStage: {
      visible: stageVisible,
      activeSessionId,
      pollingActive:
        stageVisible && (state.busy || activeSession?.status === "running"),
    },
    CallStatusIndicator: {
      visible: stageVisible,
      phase,
      label: statusLabel,
      spinning: phase === "thinking" || state.recognizing,
    },
    CallErrorBanner: {
      visible: stageVisible && errorMessage !== null,
      message: errorMessage,
    },
    TranscriptListRegion: {
      visible: stageVisible,
      empty: state.messages.length === 0 && !state.liveText,
      showLiveBubble,
    },
    PushToTalkPad: {
      visible: stageVisible,
      holding: state.holding,
      canceling: state.cancelingGesture,
      label: state.cancelingGesture
        ? "松开取消"
        : state.holding
          ? "松手发送"
          : "按住说话",
    },
    HistorySheet: {
      open: overlay.kind === "historySheet",
      count: state.sessions.length,
    },
    PersonaManagerDialog: {
      open: overlay.kind === "personaDialog",
      formOpen: overlay.kind === "personaDialog" && overlay.draft !== null,
      canSave:
        overlay.kind === "personaDialog" &&
        overlay.draft !== null &&
        !overlay.submitting &&
        validatePersonaDraft(overlay.draft).ok,
      submitting: overlay.kind === "personaDialog" && overlay.submitting,
      canDismiss: overlay.kind === "personaDialog" && !overlay.submitting,
      errorMessage: overlay.kind === "personaDialog" ? overlay.error : null,
    },
    DeletePersonaConfirmModal: {
      open: overlay.kind === "confirmDeletePersona",
      personaId:
        overlay.kind === "confirmDeletePersona" ? overlay.personaId : null,
      personaName:
        overlay.kind === "confirmDeletePersona" ? overlay.personaName : null,
      submitting: overlay.kind === "confirmDeletePersona" && overlay.submitting,
      canDismiss:
        overlay.kind === "confirmDeletePersona" && !overlay.submitting,
    },
  }
}
