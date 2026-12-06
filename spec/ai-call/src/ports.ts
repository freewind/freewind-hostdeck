/**
 * AI 通话模块外部能力抽象 Ports（SSOT）。
 *
 * 将 SQLite 存储、Pi 模型运行时、ASR 语音识别、SSE 流传输、
 * 浏览器 AudioWorklet 录音、SpeechSynthesis 朗读与遥测收口为纯类型契约。
 */

import type {
  AiCallExecutionSnapshot,
  AiCallMessage,
  AiCallPersona,
  AiCallPersonaInput,
  AiCallSession,
  AiCallSessionDetail,
  AiCallStreamEvent,
} from "./protocol"

export type AiCallStoragePort = {
  readonly listPersonas: () => readonly AiCallPersona[]
  readonly getPersona: (personaId: string) => AiCallPersona | null
  readonly createPersona: (input: AiCallPersonaInput) => AiCallPersona
  readonly updatePersona: (
    personaId: string,
    input: AiCallPersonaInput
  ) => AiCallPersona
  readonly deletePersona: (personaId: string) => void
  readonly listSessions: () => readonly AiCallSession[]
  readonly getSession: (sessionId: string) => AiCallSession
  readonly createSession: (
    title: string | undefined,
    personaId: string
  ) => AiCallSession
  readonly renameSession: (sessionId: string, title: string) => AiCallSession
  readonly finishSession: (sessionId: string) => AiCallSession
  readonly deleteSession: (sessionId: string) => void
  readonly listMessages: (
    sessionId: string,
    limit?: number
  ) => readonly AiCallMessage[]
  readonly appendMessage: (input: {
    readonly sessionId: string
    readonly role: "user" | "agent"
    readonly body: string
  }) => AiCallMessage
  readonly startRun: (sessionId: string, requestId: string | null) => void
  readonly saveAnswer: (sessionId: string, answer: string) => void
  readonly finishRun: (
    sessionId: string,
    status: "done" | "unknown",
    answer?: string | null
  ) => void
  readonly markInterrupted: (sessionId: string) => void
  readonly readEntries: (sessionId: string) => string
  readonly saveEntries: (sessionId: string, entries: string) => void
}

/**
 * 通话 Agent 会话运行时 Port：
 * - 一个会话绑定一位角色（提示词 + 模型），角色未指定模型时跟随 AI 助手设置；
 * - 若 entries 非空却无法解析，必须显式报错，严禁悄悄以空上下文继续通话；
 * - 角色更新后仅清理空闲会话，正在执行的会话不得中断。
 */
export type AiCallModelRuntimePort = {
  readonly getOrCreateCallSession: (sessionId: string) => Promise<void>
  readonly serializeCallSession: (sessionId: string) => string | null
  readonly disposeCallSession: (sessionId: string) => void
  readonly disposeIdleCallSessions: (
    isRunning: (sessionId: string) => boolean
  ) => void
}

/**
 * 服务端语音识别 Port：
 * - 接收 16kHz 单声道 16-bit 小端 PCM；
 * - 先落盘到 DATA_DIR/ai-call-audio/*.wav + *.json 再请求 Pi models.json 中的 ASR 接口；
 * - 空音频直接返回空串；超出 1,920,000 字节返回 400；未配置 ASR 模型抛 TranscribeUnavailableError。
 */
export type AiCallTranscribePort = {
  readonly transcribePcm: (pcm: Uint8Array) => Promise<string>
}

/**
 * 通话流式对话与打断控制 Port：
 * - POST `/api/ai-call/sessions/:sessionId/messages`（SSE，回传 `x-ai-assistant-execution-id`）；
 * - POST `/api/ai-call/sessions/:sessionId/execution/stop` 先 markCallInterrupted 再 stopExecution；
 * - GET `/api/ai-call/sessions/:sessionId/execution` 查询当前执行（无执行时返回 `{ execution: null }`）。
 */
export type AiCallStreamPort = {
  readonly streamMessage: (options: {
    readonly sessionId: string
    readonly prompt: string
    readonly onExecutionId?: (executionId: string) => void
    readonly onEvent: (event: AiCallStreamEvent) => void
  }) => Promise<void>
  readonly getExecution: (
    sessionId: string
  ) => Promise<AiCallExecutionSnapshot | null>
  readonly stopExecution: (
    sessionId: string
  ) => Promise<AiCallExecutionSnapshot | null>
  readonly getSessionDetail: (sessionId: string) => Promise<AiCallSessionDetail>
}

/**
 * 前端按住说话 AudioWorklet 采集 Port：
 * - 基于 AudioContext.currentTime 音频时钟切片，前后各补 0.5 秒；
 * - 链路常驻，松手后等待 500ms 尾音并返回重采样后的 16k Float32 样本。
 */
export type AiCallAudioCapturePort = {
  readonly press: () => Promise<void>
  readonly release: () => Promise<Float32Array | null>
}

/**
 * 前端浏览器 TTS 朗读 Port（SpeechSynthesis）：
 * - unlock 必须在用户手势中调用以解锁手机浏览器自动播放限制；
 * - cancel 需递增代次、调用 speechSynthesis.cancel() + resume() 以防止旧句回调抢驱动新队列。
 */
export type AiCallSpeechOutputPort = {
  readonly unlock: () => void
  readonly enqueue: (text: string) => void
  readonly flush: () => void
  readonly cancel: () => void
}

export type AiCallTelemetryEvent =
  | { readonly kind: "persona_created"; readonly personaId: string }
  | { readonly kind: "persona_updated"; readonly personaId: string }
  | { readonly kind: "persona_deleted"; readonly personaId: string }
  | {
      readonly kind: "call_session_created"
      readonly sessionId: string
      readonly personaId: string
    }
  | { readonly kind: "call_turn_started"; readonly sessionId: string }
  | {
      readonly kind: "call_turn_interrupted"
      readonly sessionId: string
    }
  | {
      readonly kind: "call_turn_finished"
      readonly sessionId: string
      readonly status: "done" | "unknown"
    }
  | {
      readonly kind: "call_transcribe_finished"
      readonly empty: boolean
      readonly ok: boolean
    }

export type AiCallTelemetryPort = {
  readonly emit: (event: AiCallTelemetryEvent) => void
}
