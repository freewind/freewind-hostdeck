import {
  type AppHono,
  createDomainApp,
  respondPublicError,
} from "@server/common/hono"
import {
  PublicOperationError,
  publicSystemError,
} from "@server/common/public-error"
import { aiTopicRoutes } from "@shared/api-contract/routes/ai-topic"
import { AiTopicMessageRequestSchema } from "@shared/api-contract/schemas/ai-topic"
import { ApiPath } from "@shared/api-path"
import { readRequestId } from "./handlers"
import {
  type ExecutionPersistence,
  runningExecutionId,
  stopExecution,
} from "./runner"
import {
  disposeIdleTopicSessions,
  getOrCreateTopicSession,
  serializeTopicSession,
  topicRunContext,
} from "./session"
import { streamSessionSseResponse } from "./stream"
import { getAiTopicSettings, saveAiTopicSettings } from "./topic-settings"
import {
  appendMessage,
  createThread,
  createTopic,
  deleteThread,
  deleteTopic,
  findTopicByRequestId,
  finishTopicRun,
  getThread,
  getTopic,
  listMessages,
  listThreads,
  listTopics,
  readTopicEntries,
  renameTopic,
  saveTopicEntries,
  startTopicRun,
  updateThread,
} from "./topic-store"

const topicPersistence: ExecutionPersistence = {
  hasRequest: (requestId) => findTopicByRequestId(requestId) !== null,
  startRun: (topicId, userMessage, requestId) => {
    const context = topicRunContext(topicId)
    if (!context.currentThreadId) {
      throw new PublicOperationError(
        409,
        "没有记录本次提问的线程，无法开始执行"
      )
    }
    appendMessage({
      topicId,
      threadId: context.currentThreadId,
      role: "user",
      body: context.userText ?? userMessage.text,
      requestId,
    })
    startTopicRun(topicId, "running", requestId)
  },
  saveAnswer: () => {},
  finishRun: (topicId, status, answer) => {
    const context = topicRunContext(topicId)
    if (!context.replied && answer && context.currentThreadId) {
      appendMessage({
        topicId,
        threadId: context.currentThreadId,
        role: "agent",
        body: answer,
      })
      context.replied = true
    }
    finishTopicRun(topicId, status)
  },
  saveContext: (topicId) => {
    const entries = serializeTopicSession(topicId)
    if (entries) saveTopicEntries(topicId, entries)
  },
}

export const createAiTopicApp = () =>
  createDomainApp()
    .openapi(aiTopicRoutes.getAiTopicSettings, (c) => {
      try {
        return c.json(getAiTopicSettings(), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiTopicRoutes.saveAiTopicSettings, (c) => {
      const body = c.req.valid("json")
      try {
        const saved = saveAiTopicSettings(body)
        disposeIdleTopicSessions()
        return c.json(saved, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiTopicRoutes.listAiTopics, (c) => {
      try {
        return c.json({ topics: listTopics() }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiTopicRoutes.createAiTopic, (c) => {
      const body = c.req.valid("json")
      try {
        const topic = createTopic(body.title)
        return c.json({ topic, threads: listThreads(topic.id) }, 201)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiTopicRoutes.getAiTopic, (c) => {
      const params = c.req.valid("param")
      try {
        return c.json(
          {
            topic: getTopic(params.topicId),
            threads: listThreads(params.topicId),
          },
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiTopicRoutes.updateAiTopic, (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        const topic = renameTopic(params.topicId, body.title)
        return c.json({ topic, threads: listThreads(topic.id) }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiTopicRoutes.deleteAiTopic, (c) => {
      const params = c.req.valid("param")
      try {
        deleteTopic(params.topicId)
        return c.body(null, 204)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiTopicRoutes.createAiTopicThread, (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(
          {
            thread: createThread(
              params.topicId,
              body.title,
              body.createdBy ?? "user"
            ),
          },
          201
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiTopicRoutes.updateAiTopicThread, (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(
          { thread: updateThread(params.topicId, params.threadId, body) },
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiTopicRoutes.deleteAiTopicThread, (c) => {
      const params = c.req.valid("param")
      try {
        deleteThread(params.topicId, params.threadId)
        return c.body(null, 204)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiTopicRoutes.listAiTopicThreadMessages, (c) => {
      const params = c.req.valid("param")
      const query = c.req.valid("query")
      try {
        return c.json(
          {
            thread: getThread(params.topicId, params.threadId),
            messages: listMessages(
              params.topicId,
              params.threadId,
              query.limit
            ),
          },
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiTopicRoutes.stopAiTopicExecution, (c) => {
      const params = c.req.valid("param")
      try {
        getTopic(params.topicId)
        const running = runningExecutionId(params.topicId)
        if (!running) {
          throw new PublicOperationError(409, "话题当前没有正在执行的任务")
        }
        return c.json({ execution: stopExecution(running) }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })

export const registerAiTopicStreamEndpoint = (app: AppHono): void => {
  app.post(ApiPath.aiTopicMessage, async (c) => {
    const topicId = String(c.req.param("topicId") ?? "")
    const rawBody = await c.req.json().catch(() => null)
    const parsed = AiTopicMessageRequestSchema.safeParse(rawBody)
    if (!parsed.success) {
      return c.json(
        { message: "请求参数无效：threadId 必填，prompt 不超过 10000 字符" },
        400
      )
    }
    try {
      const requestId = readRequestId(c)
      const topic = getTopic(topicId)
      const thread = getThread(topicId, parsed.data.threadId)
      if (thread.archivedAt !== null) {
        throw new PublicOperationError(409, "该线程已归档，请先恢复再提问")
      }
      if (topic.status === "running" && runningExecutionId(topicId)) {
        throw new PublicOperationError(
          409,
          "话题正在执行中，请等待结束或先停止"
        )
      }
      const context = topicRunContext(topicId)
      context.currentThreadId = thread.id
      context.userText = parsed.data.prompt
      context.replied = false
      const session = await getOrCreateTopicSession(
        topicId,
        readTopicEntries(topicId)
      )
      const prompt = `【线程 ${thread.title}｜${thread.id}】\n${parsed.data.prompt}`
      return streamSessionSseResponse(c, session, topicId, prompt, {
        requestId,
        persistence: topicPersistence,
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
