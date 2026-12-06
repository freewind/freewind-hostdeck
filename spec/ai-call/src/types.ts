/**
 * AI 通话页状态机类型定义（SSOT）。
 *
 * 严格使用纯 `type`，禁止 `interface` 与运行时框架依赖。
 */

import type { AiCallRole, AiCallStatus } from "./protocol"

export type AsyncLoadStatus = "loading" | "ready" | "error"

export type CallSessionSummary = {
  readonly id: string
  readonly title: string
  readonly status: AiCallStatus
  readonly messageCount: number
  readonly personaId: string | null
  readonly finishedAt: number | null
}

export type CallPersonaSummary = {
  readonly id: string
  readonly name: string
  readonly systemPrompt: string
  readonly providerId: string | null
  readonly modelId: string | null
}

export type CallMessageSummary = {
  readonly id: string
  readonly role: AiCallRole
  readonly body: string
  readonly interrupted: boolean
}

export type PersonaDraft = {
  readonly id: string | null
  readonly name: string
  readonly systemPrompt: string
  readonly providerId: string
  readonly modelId: string
}

export type AiCallOverlay =
  | { readonly kind: "none" }
  | { readonly kind: "historySheet" }
  | {
      readonly kind: "personaDialog"
      readonly draft: PersonaDraft | null
      readonly submitting: boolean
      readonly error: string | null
    }
  | {
      readonly kind: "confirmDeletePersona"
      readonly personaId: string
      readonly personaName: string
      readonly submitting: boolean
    }

export type AiCallState = {
  readonly sessionsStatus: AsyncLoadStatus
  readonly sessions: readonly CallSessionSummary[]
  readonly personas: readonly CallPersonaSummary[]
  /** 显式选中的会话；为 null 时回落到 sessions[0]。 */
  readonly selectedSessionId: string | null
  /** 显式选中的角色；为 null 时回落到 personas[0]。 */
  readonly selectedPersonaId: string | null
  readonly creatingSession: boolean
  readonly messages: readonly CallMessageSummary[]
  /** 正在流式生成、尚未确认落盘的回答正文（不含 thinking）。 */
  readonly liveText: string
  /** 是否正在按住底部说话区域。 */
  readonly holding: boolean
  /** 按住期间手指是否已向上滑出取消阈值（> 60px）。 */
  readonly cancelingGesture: boolean
  /** 是否有 ASR 识别请求正在执行。 */
  readonly recognizing: boolean
  /** 待串行送入 ASR 的录音片段数。 */
  readonly pendingClips: number
  /** 已识别完成、等待 800ms 合并窗口后发送的片段数。 */
  readonly pendingPartsCount: number
  /** 是否有通话 SSE 请求正在进行。 */
  readonly busy: boolean
  /** TTS 是否正在朗读回答。 */
  readonly speaking: boolean
  readonly talkError: string | null
  readonly notice: string | null
  readonly callError: string | null
  readonly overlay: AiCallOverlay
}

export type AiCallEvent =
  | {
      readonly type: "SYNC_SESSIONS"
      readonly status: AsyncLoadStatus
      readonly sessions: readonly CallSessionSummary[]
    }
  | {
      readonly type: "SYNC_PERSONAS"
      readonly personas: readonly CallPersonaSummary[]
    }
  | {
      readonly type: "SYNC_DETAIL"
      readonly sessionId: string
      readonly status: AiCallStatus
      readonly messages: readonly CallMessageSummary[]
    }
  | { readonly type: "SELECT_PERSONA"; readonly personaId: string }
  | { readonly type: "SELECT_SESSION"; readonly sessionId: string }
  | { readonly type: "START_NEW_CALL" }
  | {
      readonly type: "CREATE_CALL_OK"
      readonly session: CallSessionSummary
    }
  | { readonly type: "CREATE_CALL_ERR"; readonly message: string }
  | { readonly type: "OPEN_HISTORY" }
  | { readonly type: "OPEN_PERSONA_DIALOG" }
  | { readonly type: "START_CREATE_PERSONA" }
  | { readonly type: "START_EDIT_PERSONA"; readonly personaId: string }
  | {
      readonly type: "UPDATE_PERSONA_DRAFT"
      readonly name?: string
      readonly systemPrompt?: string
      readonly providerId?: string
      readonly modelId?: string
    }
  | { readonly type: "CANCEL_PERSONA_DRAFT" }
  | { readonly type: "SUBMIT_PERSONA" }
  | {
      readonly type: "SAVE_PERSONA_OK"
      readonly persona: CallPersonaSummary
    }
  | { readonly type: "SAVE_PERSONA_ERR"; readonly message: string }
  | { readonly type: "OPEN_DELETE_PERSONA"; readonly personaId: string }
  | { readonly type: "CONFIRM_DELETE_PERSONA" }
  | { readonly type: "DELETE_PERSONA_OK"; readonly personaId: string }
  | { readonly type: "DELETE_PERSONA_ERR" }
  | { readonly type: "CLOSE_OVERLAY" }
  | { readonly type: "PTT_PRESS_START" }
  | { readonly type: "PTT_PRESS_ERR"; readonly message: string }
  | { readonly type: "PTT_MOVE_CANCEL"; readonly canceling: boolean }
  | { readonly type: "PTT_RELEASE"; readonly tooShort: boolean }
  | { readonly type: "TRANSCRIBE_START" }
  | { readonly type: "TRANSCRIBE_OK"; readonly text: string }
  | { readonly type: "TRANSCRIBE_EMPTY" }
  | { readonly type: "TRANSCRIBE_ERR"; readonly message: string }
  | { readonly type: "FLUSH_SEND_PROMPT"; readonly text: string }
  | { readonly type: "ABORT_STREAM" }
  | { readonly type: "STREAM_TEXT_DELTA"; readonly delta: string }
  | { readonly type: "STREAM_THINKING_DELTA"; readonly delta: string }
  | { readonly type: "STREAM_ERROR"; readonly message: string }
  | { readonly type: "STREAM_DONE" }
  | { readonly type: "STREAM_DISCONNECTED" }
  | {
      readonly type: "STREAM_FAILED"
      readonly aborted: boolean
      readonly message: string
    }
  | { readonly type: "TTS_START" }
  | { readonly type: "TTS_SETTLED" }
  | { readonly type: "TTS_CANCEL" }
