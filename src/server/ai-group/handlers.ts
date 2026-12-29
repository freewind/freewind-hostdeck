import {
  type AppHono,
  createDomainApp,
  respondPublicError,
} from "@server/common/hono"
import { aiGroupRoutes } from "@shared/api-contract/routes/ai-group"
import { ApiPath } from "@shared/api-path"
import { readPersonaBrain, writePersonaBrain } from "./brain"
import {
  getEngineStatus,
  isHumanGroupActive,
  maybeAutoSummarizeConsensus,
  refreshPersonaBrainWithResearch,
  scheduleRepliesForUserMessage,
  summarizeConsensusFromHistory,
  syncAutoChatScheduler,
  triggerGroupRound,
} from "./engine"
import {
  analyzeMemeWithVision,
  listAvailableModels,
  resolveGroupEndpoint,
  resolveVisionEndpoint,
} from "./llm"
import {
  addConsensus,
  clearMessages,
  createMeme,
  deleteConsensus,
  deleteMeme,
  deleteMessage,
  getGroupSettings,
  getTodayAiCounts,
  insertMessage,
  listConsensus,
  listMemes,
  listMessages,
  listPersonaStates,
  readMemeFile,
  setMessageReaction,
  updateGroupSettings,
  updateMeme,
  updatePersonaState,
} from "./store"

export const createAiGroupApp = () => {
  syncAutoChatScheduler()
  return createDomainApp()
    .openapi(aiGroupRoutes.getAiGroupOverview, (c) => {
      try {
        const settings = getGroupSettings()
        const resolved = resolveGroupEndpoint(
          settings.providerId,
          settings.modelId
        )
        const engine = getEngineStatus()
        const hour = new Date().getHours()
        const messages = listMessages(200)
        const { total: todayAiCount } = getTodayAiCounts()
        return c.json(
          {
            settings,
            resolvedModel: resolved
              ? {
                  providerId: resolved.providerId,
                  modelId: resolved.modelId,
                  label: resolved.label,
                }
              : null,
            models: listAvailableModels(),
            personas: listPersonaStates(hour),
            messages,
            memes: listMemes(),
            consensus: listConsensus(),
            isGenerating: engine.isGenerating,
            lastError: engine.lastError,
            lastSkipNote: engine.lastSkipNote,
            statusNote: engine.statusNote,
            todayAiCount,
            humanActive: isHumanGroupActive(messages),
            serverHour: hour,
          },
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiGroupRoutes.sendAiGroupMessage, (c) => {
      const body = c.req.valid("json")
      try {
        const text = body.text.trim()
        const memeId = body.memeId ?? null
        const isCoachNote = Boolean(body.isCoachNote)
        if (!text && (isCoachNote || !memeId)) {
          return c.json(
            {
              message: isCoachNote
                ? "点评内容不能为空"
                : "消息和梗图不能同时为空",
            },
            400
          )
        }
        if (isCoachNote) {
          const message = insertMessage({
            senderType: "coach",
            senderId: "coach",
            senderName: "场外点评",
            text,
            replyToId: body.replyToId ?? null,
          })
          // 收到一条新点评时异步提炼一次群内隐性共识，让关键常识长期留存。
          maybeAutoSummarizeConsensus(true)
          return c.json({ message, triggered: false }, 201)
        }
        const message = insertMessage({
          senderType: "user",
          senderId: "me",
          senderName: "我",
          text,
          replyToId: body.replyToId ?? null,
          memeId,
        })
        const triggered = scheduleRepliesForUserMessage({
          text,
          mentionPersonaIds: body.mentionPersonaIds,
        })
        return c.json({ message, triggered }, 201)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiGroupRoutes.clearAiGroupMessages, (c) => {
      try {
        clearMessages()
        return c.json({ message: "群聊记录已清空" }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiGroupRoutes.deleteAiGroupMessage, (c) => {
      const params = c.req.valid("param")
      try {
        deleteMessage(params.messageId)
        return c.body(null, 204)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiGroupRoutes.setAiGroupMessageReaction, (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(setMessageReaction(params.messageId, body.reaction), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiGroupRoutes.triggerAiGroupRound, (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(
          triggerGroupRound({
            topic: body.topic,
            personaId: body.personaId,
          }),
          202
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiGroupRoutes.updateAiGroupSettings, (c) => {
      const body = c.req.valid("json")
      try {
        const settings = updateGroupSettings(body)
        syncAutoChatScheduler()
        return c.json(settings, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiGroupRoutes.updateAiGroupPersona, (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(updatePersonaState(params.personaId, body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiGroupRoutes.getAiGroupPersonaBrain, (c) => {
      const params = c.req.valid("param")
      try {
        return c.json(readPersonaBrain(params.personaId), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiGroupRoutes.updateAiGroupPersonaBrain, (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(writePersonaBrain(params.personaId, body.content), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiGroupRoutes.refreshAiGroupPersonaBrain, async (c) => {
      const params = c.req.valid("param")
      try {
        return c.json(
          await refreshPersonaBrainWithResearch(params.personaId),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiGroupRoutes.listAiGroupMemes, (c) => {
      try {
        return c.json({ memes: listMemes() }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiGroupRoutes.analyzeAiGroupMeme, async (c) => {
      const body = c.req.valid("json")
      try {
        const settings = getGroupSettings()
        const endpoint = resolveVisionEndpoint(
          settings.providerId,
          settings.modelId
        )
        if (!endpoint) {
          return c.json(
            { message: "未在 Pi models.json 中找到可用的识图模型" },
            400
          )
        }
        const trimmed = body.data.trim()
        const dataUrl = trimmed.startsWith("data:")
          ? trimmed
          : `data:${body.mime};base64,${trimmed}`
        const result = await analyzeMemeWithVision({ endpoint, dataUrl })
        return c.json({ ...result, modelLabel: endpoint.label }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiGroupRoutes.createAiGroupMeme, (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(createMeme(body), 201)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiGroupRoutes.updateAiGroupMeme, (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(updateMeme(params.memeId, body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiGroupRoutes.deleteAiGroupMeme, (c) => {
      const params = c.req.valid("param")
      try {
        deleteMeme(params.memeId)
        return c.body(null, 204)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiGroupRoutes.addAiGroupConsensus, (c) => {
      const body = c.req.valid("json")
      try {
        const saved = addConsensus(body.text)
        if (!saved) {
          return c.json({ message: "该共识已存在或内容过短" }, 400)
        }
        return c.json(saved, 201)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiGroupRoutes.deleteAiGroupConsensus, (c) => {
      const params = c.req.valid("param")
      try {
        deleteConsensus(params.consensusId)
        return c.body(null, 204)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiGroupRoutes.summarizeAiGroupConsensus, async (c) => {
      try {
        return c.json(await summarizeConsensusFromHistory(), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
}

/** 梗图二进制传输端点（独立于 JSON 契约，直接回图片流）。 */
export const registerAiGroupMemeFileEndpoint = (apiApp: AppHono): void => {
  apiApp.get(ApiPath.aiGroupMemeFile, (c) => {
    try {
      const memeId = c.req.param("memeId")
      const { buffer, mime } = readMemeFile(memeId)
      return new Response(new Uint8Array(buffer), {
        status: 200,
        headers: {
          "Content-Type": mime,
          "Cache-Control": "public, max-age=86400",
        },
      })
    } catch (error) {
      return respondPublicError(c, error)
    }
  })
}
