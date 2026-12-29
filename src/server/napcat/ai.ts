import { createAssistantModelRuntime } from "@server/ai-assistant/model-runtime"
import { buildPersonaSystemPrompt } from "@server/ai-personas/prompt"
import { getAiPersona } from "@server/ai-personas/store"
import { PublicOperationError } from "@server/common/public-error"
import type {
  AiPersona,
  NapcatAiReplyBody,
  NapcatAiReplyResponse,
  NapcatChatType,
  NapcatSettings,
} from "@shared/api-contract"
import { readNapcatMessages, sendNapcatChatMessage } from "./service"
import {
  getNapcatStore,
  type NapcatStore,
  normalizeNapcatInstance,
} from "./store"

const DEFAULT_SYSTEM_PROMPT =
  "你正在通过 QQ 机器人回复消息。请用自然、简洁、直接的中文回复，只输出要发送的消息正文，不要加引号、前缀或多余解释。"

const NAPCAT_PERSONA_SCENE_HEADER =
  "你正在通过 QQ 机器人回复消息。请只输出要发送的消息正文，不要加引号、前缀或多余解释。"

/** 纯函数：拼接 QQ 机器人 system prompt（关联角色人设 + 当前实例补充提示词）。 */
export const composeNapcatSystemPrompt = (
  persona: AiPersona | null,
  supplementPrompt: string
): string => {
  const trimmedSupplement = supplementPrompt.trim()
  if (persona) {
    return buildPersonaSystemPrompt(persona, {
      sceneHeader: NAPCAT_PERSONA_SCENE_HEADER,
      supplementPrompt: trimmedSupplement,
    })
  }
  return trimmedSupplement || DEFAULT_SYSTEM_PROMPT
}

/** 按实例配置解析最终 system prompt；若关联角色已被删除则明确报错。 */
export const resolveNapcatSystemPrompt = (
  settings: Pick<NapcatSettings, "aiPersonaId" | "aiSystemPrompt">,
  lookupPersona: (personaId: string) => AiPersona | null = getAiPersona
): string => {
  const personaId = settings.aiPersonaId.trim()
  if (!personaId) {
    return composeNapcatSystemPrompt(null, settings.aiSystemPrompt)
  }
  const persona = lookupPersona(personaId)
  if (!persona) {
    throw new PublicOperationError(
      404,
      `关联的 AI 角色不存在（${personaId}），请在连接设置中重新选择或清除`
    )
  }
  return composeNapcatSystemPrompt(persona, settings.aiSystemPrompt)
}

const AI_TIMEOUT_MS = 60_000
const HISTORY_MESSAGE_COUNT = 16
const CANDIDATE_COUNT = 3
const CANDIDATES_SYSTEM_SUFFIX =
  '当前任务：请结合聊天上下文和可选参考材料，一次给出 3 个不同表达角度、可直接发送的 QQ 候选回复。严格只输出 JSON 对象，格式为 {"candidates":["回复1","回复2","回复3"]}，不要输出 Markdown 代码块或任何多余解释。'

type NapcatAutoReplyInput = {
  type: NapcatChatType
  targetId: string
  instruction: string
  send: boolean
}

type NapcatAutoReplyResult = {
  text: string
  sent: boolean
  messageId: string | null
  providerId: string
  modelId: string
}

const extractStreamText = (event: unknown): string => {
  if (!event || typeof event !== "object") return ""
  const item = event as {
    type?: string
    delta?: string
  }
  return item.type === "text_delta" && typeof item.delta === "string"
    ? item.delta
    : ""
}

const extractFinalError = (event: unknown): string | null => {
  if (!event || typeof event !== "object") return null
  const item = event as {
    type?: string
    error?: { errorMessage?: string }
  }
  if (item.type === "error") {
    return item.error?.errorMessage || "模型调用失败"
  }
  return null
}

const readHistoryBlock = async (
  store: NapcatStore,
  instance: string,
  type: NapcatChatType,
  targetId: string
): Promise<string> => {
  try {
    const history = await readNapcatMessages(
      { instance, type, targetId, count: HISTORY_MESSAGE_COUNT },
      store,
      instance
    )
    if (history.messages.length === 0) return ""
    return history.messages
      .slice(-HISTORY_MESSAGE_COUNT)
      .map((msg) => `${msg.isSelf ? "我" : msg.senderName}: ${msg.text}`)
      .join("\n")
  } catch {
    // 历史消息拉取失败不阻断生成，仅基于用户提供的参考材料或指令回复。
    return ""
  }
}

const streamModelText = async ({
  providerId,
  modelId,
  rawThinking,
  systemPrompt,
  userPrompt,
  maxTokenLimit = 1024,
}: {
  providerId: string
  modelId: string
  rawThinking: string
  systemPrompt: string
  userPrompt: string
  maxTokenLimit?: number
}): Promise<string> => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS)
  let replyText = ""
  try {
    const runtime = await createAssistantModelRuntime(controller.signal)
    const model = runtime.getModel(providerId, modelId)
    if (!model) {
      throw new PublicOperationError(
        404,
        `Pi 模型配置中未找到 ${providerId} / ${modelId}`
      )
    }
    const selected =
      rawThinking === "off" ? { ...model, reasoning: false } : model
    const maxTokens = Math.min(maxTokenLimit, model.maxTokens || maxTokenLimit)
    const reasoningLevel =
      rawThinking &&
      rawThinking !== "off" &&
      rawThinking !== "__default__" &&
      ["minimal", "low", "medium", "high", "xhigh"].includes(rawThinking)
        ? (rawThinking as "minimal" | "low" | "medium" | "high" | "xhigh")
        : undefined
    const stream = runtime.streamSimple(
      selected,
      {
        systemPrompt,
        messages: [
          {
            role: "user",
            content: userPrompt,
            timestamp: Date.now(),
          },
        ],
      },
      {
        maxTokens,
        ...(reasoningLevel ? { reasoning: reasoningLevel } : {}),
        signal: controller.signal,
      }
    )
    for await (const event of stream) {
      const err = extractFinalError(event)
      if (err) {
        throw new PublicOperationError(500, `AI 生成失败：${err}`)
      }
      replyText += extractStreamText(event)
    }
  } catch (error) {
    if (error instanceof PublicOperationError) throw error
    const detail = error instanceof Error ? error.message : String(error)
    throw new PublicOperationError(500, `AI 生成失败：${detail}`)
  } finally {
    clearTimeout(timer)
  }
  return replyText.trim()
}

/** 构造 3 个候选回复的用户提示词。 */
export const buildCandidatesUserPrompt = ({
  historyBlock,
  referenceMaterial,
  excludeCandidates,
}: {
  historyBlock: string
  referenceMaterial: string
  excludeCandidates: string[]
}): string => {
  const parts: string[] = []
  if (historyBlock.trim()) {
    parts.push(`最近聊天记录：\n${historyBlock.trim()}`)
  }
  if (referenceMaterial.trim()) {
    parts.push(`参考材料：\n${referenceMaterial.trim()}`)
  }
  const normalizedExclude = excludeCandidates
    .map((item) => item.trim())
    .filter(Boolean)
  if (normalizedExclude.length > 0) {
    parts.push(
      `以下候选回复之前已经展示过，请避开这些表达和句式，生成 ${CANDIDATE_COUNT} 条全新的、角度不同的回复：\n${normalizedExclude
        .map((item) => `- ${item}`)
        .join("\n")}`
    )
  }
  parts.push(
    `请结合以上内容，决定我下一句说什么，生成 ${CANDIDATE_COUNT} 个可直接发送的候选回复。严格返回 JSON 对象 {"candidates":["回复1","回复2","回复3"]}。`
  )
  return parts.join("\n\n")
}

/** 解析模型返回的候选回复 JSON，去重并过滤已展示过的旧候选。 */
export const parseAiCandidates = (
  raw: string,
  excludeCandidates: string[] = []
): string[] => {
  const trimmed = raw.trim()
  if (!trimmed) return []

  const withoutFence = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim()

  const jsonCandidates: string[] = [withoutFence]
  const objStart = withoutFence.indexOf("{")
  const objEnd = withoutFence.lastIndexOf("}")
  if (objStart !== -1 && objEnd > objStart) {
    jsonCandidates.push(withoutFence.slice(objStart, objEnd + 1))
  }

  let parsedList: string[] | null = null
  for (const snippet of jsonCandidates) {
    try {
      const parsed = JSON.parse(snippet) as unknown
      if (
        parsed &&
        typeof parsed === "object" &&
        !Array.isArray(parsed) &&
        Array.isArray((parsed as { candidates?: unknown }).candidates)
      ) {
        parsedList = (parsed as { candidates: unknown[] }).candidates.filter(
          (item): item is string => typeof item === "string"
        )
        break
      }
    } catch {
      // 继续尝试提取对象片段。
    }
  }

  if (!parsedList) return []

  const excluded = new Set(
    excludeCandidates.map((item) => item.trim()).filter(Boolean)
  )
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of parsedList) {
    const clean = item.trim()
    if (!clean || excluded.has(clean) || seen.has(clean)) continue
    seen.add(clean)
    result.push(clean)
    if (result.length >= CANDIDATE_COUNT) break
  }
  return result
}

/** 供网页端 Popover 调用：结合聊天上下文与可选参考材料，生成 3 个候选回复。 */
export const generateNapcatAiCandidates = async (
  body: NapcatAiReplyBody,
  store: NapcatStore = getNapcatStore(),
  rawInstance?: string | null
): Promise<NapcatAiReplyResponse> => {
  const instance = normalizeNapcatInstance(rawInstance)
  const container = await store.resolveContainer(instance)
  const settings = store.getSettings(instance, container)
  const providerId = body.providerId?.trim() || settings.aiProviderId
  const modelId = body.modelId?.trim() || settings.aiModelId
  const rawThinking = (
    body.thinkingLevel?.trim() || settings.aiThinkingLevel
  ).trim()

  if (!providerId || !modelId) {
    throw new PublicOperationError(
      409,
      "尚未绑定 Pi 模型，请先在「连接设置」中选择一个模型"
    )
  }

  const historyBlock = await readHistoryBlock(
    store,
    instance,
    body.type,
    body.targetId
  )
  const referenceMaterial = body.referenceMaterial.trim()
  if (!historyBlock && !referenceMaterial) {
    throw new PublicOperationError(
      409,
      "当前没有可用聊天记录，请先在输入框中填写参考材料"
    )
  }

  const systemPrompt = `${resolveNapcatSystemPrompt(settings)}\n\n${CANDIDATES_SYSTEM_SUFFIX}`
  const userPrompt = buildCandidatesUserPrompt({
    historyBlock,
    referenceMaterial,
    excludeCandidates: body.excludeCandidates,
  })
  const rawText = await streamModelText({
    providerId,
    modelId,
    rawThinking,
    systemPrompt,
    userPrompt,
    maxTokenLimit: 1536,
  })
  const candidates = parseAiCandidates(rawText, body.excludeCandidates)
  if (candidates.length === 0) {
    throw new PublicOperationError(
      500,
      body.excludeCandidates.length > 0
        ? "AI 未返回与上一批不同的有效候选，请重试"
        : "AI 未返回有效的候选回复"
    )
  }

  return {
    candidates,
    providerId,
    modelId,
  }
}

/** 供 WebSocket 自动回复监听器调用：生成并可选发送单条回复。 */
export const runNapcatAiReply = async (
  body: NapcatAutoReplyInput,
  store: NapcatStore = getNapcatStore(),
  rawInstance?: string | null
): Promise<NapcatAutoReplyResult> => {
  const instance = normalizeNapcatInstance(rawInstance)
  const container = await store.resolveContainer(instance)
  const settings = store.getSettings(instance, container)
  const providerId = settings.aiProviderId
  const modelId = settings.aiModelId
  const rawThinking = settings.aiThinkingLevel.trim()

  if (!providerId || !modelId) {
    throw new PublicOperationError(
      409,
      "尚未绑定 Pi 模型，请先在「连接设置」中选择一个模型"
    )
  }

  const historyBlock = await readHistoryBlock(
    store,
    instance,
    body.type,
    body.targetId
  )
  const promptParts: string[] = []
  if (historyBlock) {
    promptParts.push(`最近聊天记录：\n${historyBlock}`)
  }
  if (body.instruction) {
    promptParts.push(`补充指令：\n${body.instruction}`)
  } else if (historyBlock) {
    promptParts.push("请根据上面的聊天记录生成一条合适的回复。")
  } else {
    throw new PublicOperationError(
      409,
      "当前没有可用聊天记录，请在输入框中填写想让 AI 说的内容或指令"
    )
  }

  const text = await streamModelText({
    providerId,
    modelId,
    rawThinking,
    systemPrompt: resolveNapcatSystemPrompt(settings),
    userPrompt: promptParts.join("\n\n"),
    maxTokenLimit: 1024,
  })
  if (!text) {
    throw new PublicOperationError(500, "AI 未返回有效文本内容")
  }

  if (!body.send) {
    return {
      text,
      sent: false,
      messageId: null,
      providerId,
      modelId,
    }
  }

  const sent = await sendNapcatChatMessage(
    {
      type: body.type,
      targetId: body.targetId,
      message: text,
    },
    store,
    instance
  )
  return {
    text,
    sent: true,
    messageId: sent.messageId,
    providerId,
    modelId,
  }
}
