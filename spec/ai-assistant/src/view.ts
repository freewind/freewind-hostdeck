/**
 * AI 助手无副作用视图派生（SSOT）。
 *
 * 所有语义组件的显隐、禁用、未配置模型引导、404 过期提示与 Pi 设置卡片校验状态均由 state 派生。
 */

import { isChatRunning } from "./aiAssistantMachine"
import type { AiAssistantState, ChatStatus, PendingNavigation } from "./types"

export type AiAssistantView = {
  readonly AiAssistantSheet: {
    readonly open: boolean
    readonly sessionId: string | null
    readonly hasInitialContext: boolean
    readonly pendingNavigation: PendingNavigation
  }
  readonly NewConversationButton: {
    readonly disabled: boolean
  }
  readonly RunningHintText: {
    readonly visible: boolean
  }
  readonly SettingsErrorAlert: {
    readonly visible: boolean
  }
  readonly SettingsLoadingSkeleton: {
    readonly visible: boolean
  }
  readonly ModelUnconfiguredAlert: {
    readonly visible: boolean
  }
  readonly SessionExpiredAlert: {
    readonly visible: boolean
  }
  readonly AssistantAgentChat: {
    readonly visible: boolean
    readonly status: ChatStatus
    readonly canSend: boolean
    readonly canStop: boolean
    readonly messageCount: number
    readonly errorMessage: string | null
  }
  readonly PiAssistantSettingsCard: {
    readonly ready: boolean
    readonly directoryReady: boolean
    readonly selectionValid: boolean
    readonly selectionInvalid: boolean
    readonly canSubmit: boolean
    readonly submitting: boolean
    readonly saveError: string | null
    readonly conflict: boolean
  }
}

export const deriveAiAssistantView = (
  state: AiAssistantState
): AiAssistantView => {
  const running = isChatRunning(state)
  const readyAndConfigured =
    state.settingsStatus === "ready" && state.configured
  const card = state.settingsCard
  const directoryReady = card.directoryStatus === "ready"
  const selectionValid = directoryReady && card.providerKnown && card.modelKnown
  const selectionInvalid =
    directoryReady && card.providersCount > 0 && !selectionValid

  return {
    AiAssistantSheet: {
      open: state.open,
      sessionId: state.sessionId,
      hasInitialContext: state.initialContext !== null,
      pendingNavigation: state.pendingNavigation,
    },
    NewConversationButton: {
      disabled: running,
    },
    RunningHintText: {
      visible: running,
    },
    SettingsErrorAlert: {
      visible: state.settingsStatus === "error",
    },
    SettingsLoadingSkeleton: {
      visible: state.settingsStatus === "loading",
    },
    ModelUnconfiguredAlert: {
      visible: state.settingsStatus === "ready" && !state.configured,
    },
    SessionExpiredAlert: {
      visible: readyAndConfigured && state.errorStatus === 404,
    },
    AssistantAgentChat: {
      visible: readyAndConfigured,
      status: state.chatStatus,
      canSend: state.open && readyAndConfigured && !running,
      canStop: running,
      messageCount: state.messages.length,
      errorMessage: state.chatError,
    },
    PiAssistantSettingsCard: {
      ready: state.settingsStatus === "ready",
      directoryReady,
      selectionValid,
      selectionInvalid,
      canSubmit:
        state.settingsStatus === "ready" && selectionValid && !card.submitting,
      submitting: card.submitting,
      saveError: card.saveError,
      conflict: card.conflict,
    },
  }
}
