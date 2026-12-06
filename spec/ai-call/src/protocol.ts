/**
 * AI 通话模块前后端协议 DTO、SSE 事件与同构纯规则（SSOT）。
 *
 * 与 src/shared/api-contract/schemas/ai-call.ts、src/server/ai-call/*、
 * src/web/features/ai-call/* 保持字段与语义完全一致。
 */

import { AI_CALL_LIMITS, type UnixMillis } from "./storage"

export type AiCallStatus = "idle" | "running" | "done" | "unknown"

export type AiCallRole = "user" | "agent"

export type AiCallPhase = "listening" | "thinking" | "speaking"

export type AiCallMessage = {
  readonly id: string
  readonly role: AiCallRole
  readonly body: string
  readonly interrupted: boolean
  readonly createdAt: UnixMillis
}

export type AiCallSession = {
  readonly id: string
  readonly title: string
  readonly status: AiCallStatus
  readonly messageCount: number
  readonly createdAt: UnixMillis
  readonly updatedAt: UnixMillis
  readonly finishedAt: UnixMillis | null
  readonly interruptedAt: UnixMillis | null
  readonly personaId: string | null
}

export type AiCallSessionDetail = {
  readonly session: AiCallSession
  readonly messages: readonly AiCallMessage[]
}

export type AiCallPersona = {
  readonly id: string
  readonly name: string
  readonly systemPrompt: string
  readonly providerId: string | null
  readonly modelId: string | null
  readonly createdAt: UnixMillis
  readonly updatedAt: UnixMillis
}

export type AiCallPersonaInput = {
  readonly name: string
  readonly systemPrompt: string
  readonly providerId?: string
  readonly modelId?: string
}

export type AiCallExecutionSnapshot = {
  readonly id: string
  readonly sessionId: string
  readonly status: "running" | "done" | "unknown"
  readonly cancelled: boolean
  readonly prompt: string
  readonly answer: string | null
  readonly message: string | null
  readonly startedAt: UnixMillis
  readonly finishedAt: UnixMillis | null
  readonly eventCount: number
}

export type AiCallTranscribeRequest = {
  readonly audio: string
  readonly sampleRate: typeof AI_CALL_LIMITS.pcmSampleRate
}

export type AiCallTranscribeResponse = {
  readonly text: string
}

export type AiCallMessageRequest = {
  readonly prompt: string
}

export type AiCallStreamEvent =
  | {
      readonly type: "delta"
      readonly kind: "text" | "thinking"
      readonly delta: string
    }
  | {
      readonly type: "tool"
      readonly toolCallId: string
      readonly name: string
      readonly status: "running" | "done" | "error"
      readonly input: unknown
      readonly output: unknown
    }
  | { readonly type: "error"; readonly message: string }
  | {
      readonly type: "done"
      readonly status: "done" | "unknown"
      readonly sessionId: string | null
      readonly message: string | null
    }

export type AiCallErrorCode =
  | "INVALID_INPUT"
  | "NO_PERSONA"
  | "PERSONA_NOT_FOUND"
  | "SESSION_NOT_FOUND"
  | "SESSION_RUNNING"
  | "NO_RUNNING_EXECUTION"
  | "TRANSCRIBE_UNAVAILABLE"
  | "ENTRIES_TOO_LARGE"
  | "ENTRIES_CORRUPT"
  | "REQUEST_DUPLICATE"

/** 说话规则：无论角色如何自定义提示词，服务端建会话时始终强制追加。 */
export const AI_CALL_SPEAK_RULES = `说话规则（必须遵守）：
1. 用口语说话，像真人打电话那样。每次只说一两句，说完就停。
2. 不要用 markdown、列表、编号、代码块、括号注释、表情符号。
3. 不要复述用户的原话，不要开场白式的客气话。
4. 需要查东西时，先说一句很短的过渡话（比如「我看一下」），再去查，查完用一两句说结论。
5. 数字、路径、命令这类内容要说清楚，必要时重复一遍关键数字。
6. 你的回答会被朗读出来，所以别写没人念得出来的符号。`

export const AI_CALL_DEFAULT_SYSTEM_PROMPT = AI_CALL_SPEAK_RULES

/** 会话系统提示词拼接：角色提示词为空白时退化为说话规则，否则追加说话规则。 */
export const buildCallSystemPrompt = (custom: string): string => {
  const trimmed = custom.trim()
  if (!trimmed) return AI_CALL_SPEAK_RULES
  return `${trimmed}\n\n${AI_CALL_SPEAK_RULES}`
}

/** 默认通话标题格式（与 store.ts 一致）。 */
export const formatDefaultCallTitle = (now: UnixMillis): string => {
  const at = new Date(now)
  const pad = (value: number): string => String(value).padStart(2, "0")
  const month = at.getMonth() + 1
  return `通话 ${month}月${at.getDate()}日 ${pad(at.getHours())}:${pad(at.getMinutes())}`
}

/** 校验通话标题（去空白后 1..200 字符）。 */
export const validateCallTitle = (
  raw: string
):
  | { readonly ok: true; readonly title: string }
  | { readonly ok: false; readonly reason: string } => {
  const trimmed = raw.trim()
  if (!trimmed) return { ok: false, reason: "通话标题不能为空" }
  if (trimmed.length > AI_CALL_LIMITS.titleMax) {
    return { ok: false, reason: "通话标题过长" }
  }
  return { ok: true, title: trimmed }
}

/** 校验界面保存通话角色草稿（名称非空且 <= 60，且必须已选 providerId 与 modelId）。 */
export const validatePersonaDraft = (draft: {
  readonly name: string
  readonly systemPrompt: string
  readonly providerId: string
  readonly modelId: string
}): { readonly ok: true } | { readonly ok: false; readonly reason: string } => {
  const name = draft.name.trim()
  if (!name) return { ok: false, reason: "角色名称不能为空" }
  if (name.length > AI_CALL_LIMITS.personaNameMax) {
    return {
      ok: false,
      reason: `角色名称不能超过 ${AI_CALL_LIMITS.personaNameMax} 字符`,
    }
  }
  if (draft.systemPrompt.length > AI_CALL_LIMITS.systemPromptMax) {
    return {
      ok: false,
      reason: `提示词不能超过 ${AI_CALL_LIMITS.systemPromptMax} 字符`,
    }
  }
  if (!draft.providerId || !draft.modelId) {
    return { ok: false, reason: "请选择模型" }
  }
  return { ok: true }
}

/** 校验是否允许删除通话会话：running 中必须先停止（409）。 */
export const canDeleteCallSession = (session: {
  readonly status: AiCallStatus
}): { readonly ok: true } | { readonly ok: false; readonly reason: string } =>
  session.status === "running"
    ? { ok: false, reason: "通话正在进行，请先停止再删除" }
    : { ok: true }

/** 从 TTS 与在途请求状态派生通话阶段（use-call.ts）。 */
export const deriveCallPhase = (input: {
  readonly speaking: boolean
  readonly busy: boolean
}): AiCallPhase =>
  input.speaking ? "speaking" : input.busy ? "thinking" : "listening"

export const CALL_PHASE_LABELS: Readonly<Record<AiCallPhase, string>> = {
  listening: "按住说话",
  thinking: "正在想",
  speaking: "正在说",
}

/** 状态条显示文案：正在识别优先于通话阶段（CallStage.tsx）。 */
export const deriveCallStatusLabel = (input: {
  readonly recognizing: boolean
  readonly phase: AiCallPhase
}): string => (input.recognizing ? "正在识别" : CALL_PHASE_LABELS[input.phase])

/**
 * 判断正在流式输出的 liveText 是否已经落盘到最后一条 agent 消息里，
 * 避免 TranscriptList 同时渲染真实气泡和临时气泡（TranscriptList.tsx）。
 */
export const isLiveTextAlreadyStored = (
  messages: readonly { readonly role: AiCallRole; readonly body: string }[],
  liveText: string
): boolean => {
  const liveTrimmed = liveText.trim()
  if (!liveTrimmed) return false
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const msg = messages[index]
    if (msg && msg.role === "agent") {
      return msg.body.trim().endsWith(liveTrimmed)
    }
  }
  return false
}

const HARD_BREAKS = "。！？!?；;\n"
const SOFT_BREAKS = "，,、"

/** 清洗将要朗读的文本，去掉偶尔漏出的 markdown 符号（use-speech-output.ts）。 */
export const speakableText = (text: string): string =>
  text
    .replace(/[*_`#>~-]{1,}/g, " ")
    .replace(/\[(.*?)\]\(.*?\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim()

/** 从增量缓冲里切出完整句子与剩余未成句文本（use-speech-output.ts）。 */
export const takeSpeakableSentences = (
  buffer: string
): readonly [readonly string[], string] => {
  const sentences: string[] = []
  let rest = buffer
  for (;;) {
    let cut = -1
    for (let index = 0; index < rest.length; index += 1) {
      const ch = rest[index]
      if (ch !== undefined && HARD_BREAKS.includes(ch)) {
        cut = index + 1
        break
      }
    }
    if (cut < 0 && rest.length >= AI_CALL_LIMITS.softBreakMinChars) {
      for (let index = rest.length - 1; index >= 0; index -= 1) {
        const ch = rest[index]
        if (ch !== undefined && SOFT_BREAKS.includes(ch)) {
          cut = index + 1
          break
        }
      }
    }
    if (cut < 0) break
    const sentence = rest.slice(0, cut)
    rest = rest.slice(cut)
    if (sentence.trim()) sentences.push(sentence)
  }
  return [sentences, rest]
}
