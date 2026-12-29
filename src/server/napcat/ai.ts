import { createAssistantModelRuntime } from "@server/ai-assistant/model-runtime"
import { PublicOperationError } from "@server/common/public-error"
import type {
  NapcatAiReplyBody,
  NapcatAiReplyResponse,
} from "@shared/api-contract"
import { readNapcatMessages, sendNapcatChatMessage } from "./service"
import {
  getNapcatStore,
  type NapcatStore,
  normalizeNapcatInstance,
} from "./store"

const DEFAULT_SYSTEM_PROMPT =
  "你正在通过 QQ 机器人回复消息。请用自然、简洁、直接的中文回复，只输出要发送的消息正文，不要加引号、前缀或多余解释。"

const AI_TIMEOUT_MS = 60_000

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

export const runNapcatAiReply = async (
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

  let historyBlock = ""
  try {
    const history = await readNapcatMessages(
      { instance, type: body.type, targetId: body.targetId, count: 12 },
      store,
      instance
    )
    if (history.messages.length > 0) {
      historyBlock = history.messages
        .slice(-12)
        .map((msg) => `${msg.isSelf ? "我" : msg.senderName}: ${msg.text}`)
        .join("\n")
    }
  } catch {
    // 历史消息拉取失败不阻断生成，仅基于用户指令回复。
  }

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
    const systemPrompt = settings.aiSystemPrompt || DEFAULT_SYSTEM_PROMPT
    const maxTokens = Math.min(1024, model.maxTokens || 1024)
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
            content: promptParts.join("\n\n"),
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

  const text = replyText.trim()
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
