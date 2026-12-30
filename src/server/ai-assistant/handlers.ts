import {
  type AppHono,
  createDomainApp,
  respondPublicError,
} from "@server/common/hono"
import { logduck } from "@server/common/logduck/client"
import {
  PublicOperationError,
  publicSystemError,
} from "@server/common/public-error"
import {
  TASK_REQUEST_ID_HEADER,
  TaskRequestIdSchema,
} from "@shared/api-contract"
import { aiAssistantRoutes } from "@shared/api-contract/routes/ai-assistant"
import {
  AiAssistantHistoryMessageSchema,
  AiAssistantMessageRequestSchema,
} from "@shared/api-contract/schemas/ai-assistant"
import { ApiPath } from "@shared/api-path"
import type { Context } from "hono"
import { getAiAssistantSettings, saveAiAssistantSettings } from "./config"
import {
  type ExecutionSnapshot,
  findExecutionByRequestId,
  getExecution,
  stopExecution,
} from "./runner"
import { createSession, disposeSession, getSessionWithPersona } from "./session"
import { clearSession, listSessions, readSession } from "./store"
import { streamExecutionSseResponse, streamSessionSseResponse } from "./stream"

const historyMessages = (
  sessionId: string
): { role: "user" | "assistant"; text: string }[] => {
  let stored: unknown[]
  try {
    stored = readSession(sessionId).messages
  } catch (error) {
    if (error instanceof PublicOperationError && error.status === 404) {
      return []
    }
    const detail = error instanceof Error ? error.message : String(error)
    logduck.error(`读取 AI 助手会话历史失败（${sessionId}）：${detail}`, {
      tag: "ai-assistant",
    })
    throw error
  }
  const messages: { role: "user" | "assistant"; text: string }[] = []
  for (const message of stored) {
    const parsed = AiAssistantHistoryMessageSchema.safeParse(message)
    if (parsed.success) messages.push(parsed.data)
  }
  return messages
}

const executionResponse = (execution: ExecutionSnapshot) => ({
  execution,
  messages: historyMessages(execution.sessionId),
})

/**
 * 请求标识可选：带上它，同一标识重复提交会复用同一次执行，不产生第二次副作用。
 * 格式与其它写操作一致，非法值直接拒绝，不静默忽略。
 */
export const readRequestId = (c: Context): string | null => {
  const value = c.req.header(TASK_REQUEST_ID_HEADER)
  if (value === undefined || value === "") return null
  const parsed = TaskRequestIdSchema.safeParse(value)
  if (!parsed.success) {
    throw new PublicOperationError(400, "请求标识格式不合法")
  }
  return parsed.data
}

export const createAiAssistantApp = () =>
  createDomainApp()
    .openapi(aiAssistantRoutes.getAiAssistantSettings, (c) => {
      try {
        return c.json(getAiAssistantSettings(), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiAssistantRoutes.saveAiAssistantSettings, (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(saveAiAssistantSettings(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiAssistantRoutes.listAiAssistantSessions, (c) => {
      try {
        return c.json({ sessions: listSessions() }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiAssistantRoutes.clearAiAssistantSession, (c) => {
      const params = c.req.valid("param")
      try {
        clearSession(params.sessionId)
        disposeSession(params.sessionId)
        return c.body(null, 204)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiAssistantRoutes.getAiAssistantExecution, (c) => {
      const params = c.req.valid("param")
      try {
        return c.json(executionResponse(getExecution(params.executionId)), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiAssistantRoutes.stopAiAssistantExecution, (c) => {
      const params = c.req.valid("param")
      try {
        return c.json(executionResponse(stopExecution(params.executionId)), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })

export const registerAiAssistantStreamEndpoint = (app: AppHono): void => {
  app.post(ApiPath.aiAssistantMessage, async (c) => {
    const rawBody = await c.req.json().catch(() => null)
    const parsed = AiAssistantMessageRequestSchema.safeParse(rawBody)
    if (!parsed.success) {
      return c.json(
        { message: "请求参数无效：prompt 必填且不超过 10000 字符" },
        400
      )
    }
    try {
      const requestId = readRequestId(c)
      const existingId = parsed.data.sessionId
      const replay = requestId ? findExecutionByRequestId(requestId) : null
      const settings = getAiAssistantSettings()
      const created =
        existingId || replay
          ? null
          : await createSession(settings, {
              personaId: parsed.data.personaId,
            })
      const sessionId =
        replay?.sessionId ?? existingId ?? created?.sessionId ?? ""
      const session =
        created?.session ??
        (await getSessionWithPersona(
          sessionId,
          settings,
          parsed.data.personaId
        ))
      c.header("x-ai-assistant-session-id", sessionId)
      return streamSessionSseResponse(
        c,
        session,
        sessionId,
        parsed.data.prompt,
        { requestId }
      )
    } catch (error) {
      if (error instanceof PublicOperationError) {
        if (error.status === 409) {
          return c.json(
            { message: error.message, executionStatus: "not_started" as const },
            409
          )
        }
        return c.json({ message: error.message }, error.status)
      }
      const failure = publicSystemError(error)
      return c.json(failure.body, failure.status)
    }
  })

  app.get(ApiPath.aiAssistantExecutionEvents, (c) => {
    try {
      return streamExecutionSseResponse(c, String(c.req.param("executionId")))
    } catch (error) {
      const failure = publicSystemError(error)
      return c.json(failure.body, failure.status)
    }
  })
}
