import { readRequestId } from "@server/ai-assistant/handlers"
import {
  getExecution,
  runningExecutionId,
  stopExecution,
} from "@server/ai-assistant/runner"
import { streamSessionSseResponse } from "@server/ai-assistant/stream"
import {
  type AppHono,
  createDomainApp,
  respondPublicError,
} from "@server/common/hono"
import {
  PublicOperationError,
  publicSystemError,
} from "@server/common/public-error"
import { aiCallRoutes } from "@shared/api-contract/routes/ai-call"
import { AiCallMessageRequestSchema } from "@shared/api-contract/schemas/ai-call"
import { ApiPath } from "@shared/api-path"
import { callPersistence } from "./persistence"
import {
  createCallPersona,
  deleteCallPersona,
  listCallPersonas,
  requireCallPersona,
  updateCallPersona,
} from "./persona-store"
import { disposeIdleCallSessions, getOrCreateCallSession } from "./session"
import {
  createCallSession,
  deleteCallSession,
  finishCallSession,
  getCallSession,
  listCallMessages,
  listCallSessions,
  markCallInterrupted,
  renameCallSession,
} from "./store"
import { TranscribeUnavailableError, transcribePcm } from "./transcribe"

const detail = (sessionId: string) => ({
  session: getCallSession(sessionId),
  messages: listCallMessages(sessionId),
})

export const createAiCallApp = () =>
  createDomainApp()
    .openapi(aiCallRoutes.transcribeAiCallAudio, async (c) => {
      const body = c.req.valid("json")
      try {
        const pcm = Buffer.from(body.audio, "base64")
        return c.json({ text: await transcribePcm(pcm) }, 200)
      } catch (error) {
        if (error instanceof TranscribeUnavailableError) {
          return c.json({ message: error.message }, 500)
        }
        return respondPublicError(c, error)
      }
    })
    .openapi(aiCallRoutes.listAiCallPersonas, (c) => {
      try {
        return c.json({ personas: listCallPersonas() }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiCallRoutes.createAiCallPersona, (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(createCallPersona(body), 201)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiCallRoutes.updateAiCallPersona, (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        const persona = updateCallPersona(params.personaId, body)
        disposeIdleCallSessions(
          (sessionId) => runningExecutionId(sessionId) !== null
        )
        return c.json(persona, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiCallRoutes.deleteAiCallPersona, (c) => {
      const params = c.req.valid("param")
      try {
        deleteCallPersona(params.personaId)
        return c.body(null, 204)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiCallRoutes.listAiCallSessions, (c) => {
      try {
        return c.json({ sessions: listCallSessions() }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiCallRoutes.createAiCallSession, (c) => {
      const body = c.req.valid("json")
      try {
        const personaId = body.personaId ?? listCallPersonas()[0]?.id
        if (!personaId) {
          throw new PublicOperationError(400, "请先在设置里创建一个通话角色")
        }
        requireCallPersona(personaId)
        const session = createCallSession(body.title, personaId)
        return c.json(detail(session.id), 201)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiCallRoutes.getAiCallSession, (c) => {
      const params = c.req.valid("param")
      try {
        return c.json(detail(params.sessionId), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiCallRoutes.updateAiCallSession, (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        renameCallSession(params.sessionId, body.title)
        return c.json(detail(params.sessionId), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiCallRoutes.deleteAiCallSession, (c) => {
      const params = c.req.valid("param")
      try {
        deleteCallSession(params.sessionId)
        return c.body(null, 204)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiCallRoutes.finishAiCallSession, (c) => {
      const params = c.req.valid("param")
      try {
        finishCallSession(params.sessionId)
        return c.json(detail(params.sessionId), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiCallRoutes.getAiCallExecution, (c) => {
      const params = c.req.valid("param")
      try {
        getCallSession(params.sessionId)
        const running = runningExecutionId(params.sessionId)
        return c.json(
          { execution: running ? getExecution(running) : null },
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiCallRoutes.stopAiCallExecution, (c) => {
      const params = c.req.valid("param")
      try {
        getCallSession(params.sessionId)
        const running = runningExecutionId(params.sessionId)
        if (!running) {
          throw new PublicOperationError(409, "当前没有正在进行的回答")
        }
        markCallInterrupted(params.sessionId)
        return c.json({ execution: stopExecution(running) }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })

export const registerAiCallStreamEndpoint = (app: AppHono): void => {
  app.post(ApiPath.aiCallMessage, async (c) => {
    const sessionId = String(c.req.param("sessionId") ?? "")
    const rawBody = await c.req.json().catch(() => null)
    const parsed = AiCallMessageRequestSchema.safeParse(rawBody)
    if (!parsed.success) {
      return c.json(
        { message: "请求参数无效：prompt 必填，且不超过 10000 字符" },
        400
      )
    }
    try {
      const requestId = readRequestId(c)
      const session = getCallSession(sessionId)
      if (session.status === "running" && runningExecutionId(sessionId)) {
        throw new PublicOperationError(409, "正在回答中，请等待结束或先打断")
      }
      const agent = await getOrCreateCallSession(sessionId)
      return streamSessionSseResponse(c, agent, sessionId, parsed.data.prompt, {
        requestId,
        persistence: callPersistence,
      })
    } catch (error) {
      if (error instanceof PublicOperationError && error.status === 409) {
        return c.json(
          { message: error.message, executionStatus: "not_started" as const },
          409
        )
      }
      const failure = publicSystemError(error)
      return c.json(failure.body, failure.status)
    }
  })
}
