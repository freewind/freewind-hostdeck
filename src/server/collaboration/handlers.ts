import { randomUUID } from "node:crypto"
import { createDomainApp, respondPublicError } from "@server/common/hono"
import { PublicOperationError } from "@server/common/public-error"
import { sanitizeInputText } from "@server/utils/sanitizeInputText"
import { TASK_REQUEST_ID_HEADER } from "@shared/api-contract"
import { collaborationRoutes } from "@shared/api-contract/routes/collaboration"
import { publishCollaborationEvent } from "./events"
import type { CollaborationStore } from "./store"

const requireTopic = (store: CollaborationStore, topicId: string) => {
  const topic = store.findTopic(topicId)
  if (!topic) throw new PublicOperationError(404, "Topic 不存在")
  return topic
}

const requireThread = (
  store: CollaborationStore,
  topicId: string,
  threadId: string
) => {
  const thread = store.findThread(threadId)
  if (!thread || thread.topicId !== topicId) {
    throw new PublicOperationError(404, "Thread 不存在或不属于该 Topic")
  }
  return thread
}

const requireComment = (
  store: CollaborationStore,
  threadId: string,
  commentId: string
) => {
  const comment = store.findComment(commentId)
  if (!comment || comment.threadId !== threadId) {
    throw new PublicOperationError(404, "Comment 不存在或不属于该 Thread")
  }
  return comment
}

const requireUserComment = (
  store: CollaborationStore,
  threadId: string,
  commentId: string
) => {
  const comment = requireComment(store, threadId, commentId)
  if (comment.role !== "user") {
    throw new PublicOperationError(403, "只能编辑或删除用户消息")
  }
  return comment
}

const commentTopicId = (
  store: CollaborationStore,
  threadId: string
): string => {
  const thread = store.findThread(threadId)
  if (!thread) throw new PublicOperationError(404, "Thread 不存在")
  return thread.topicId
}

const reloadTopic = (store: CollaborationStore, topicId: string) => {
  const topic = store.getTopic(topicId)
  if (!topic) throw new PublicOperationError(404, "Topic 不存在")
  return topic
}

const reloadThread = (
  store: CollaborationStore,
  topicId: string,
  threadId: string
) => {
  const thread = store.getThread(topicId, threadId)
  if (!thread) throw new PublicOperationError(404, "Thread 不存在")
  return thread
}

const nowIso = (): string => new Date().toISOString()

const topicDetail = (store: CollaborationStore, topicId: string) => ({
  topic: reloadTopic(store, topicId),
  threads: store.listThreads(topicId),
})

const threadDetail = (
  store: CollaborationStore,
  topicId: string,
  threadId: string
) => ({
  thread: reloadThread(store, topicId, threadId),
  comments: store.listComments(threadId),
})

const hasAnyField = (value: object): boolean => Object.keys(value).length > 0

const cleanCommentBody = (body: string): string => {
  const trimmed = sanitizeInputText(body).trim()
  if (!trimmed) throw new PublicOperationError(400, "消息不能为空")
  return trimmed
}

const sendCommentOnce = (
  store: CollaborationStore,
  topicId: string,
  threadId: string,
  requestId: string,
  input: {
    body: string
    role?: "user" | "agent"
    authorAgent?: string
    readByAgent?: boolean
  }
) => {
  const existing = store.findCommentByRequestId(requestId)
  if (existing) return { status: 200 as const, body: { comment: existing } }

  const body = cleanCommentBody(input.body)
  const role = input.role ?? "user"
  const comment = store.appendComment(
    {
      id: `comment-${randomUUID()}`,
      threadId,
      role,
      body,
      createdAt: nowIso(),
      authorAgent: input.authorAgent ?? null,
      readByAgent: role === "user" ? (input.readByAgent ?? false) : null,
    },
    requestId
  )
  publishCollaborationEvent({
    type: "comment_created",
    topicId,
    threadId,
    commentId: comment.id,
  })
  return { status: 201 as const, body: { comment } }
}

export const createCollaborationApp = (store: CollaborationStore) =>
  createDomainApp()
    .openapi(collaborationRoutes.listCollaborationTopics, (c) => {
      try {
        return c.json({ topics: store.listTopics() }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(collaborationRoutes.createCollaborationTopic, (c) => {
      const body = c.req.valid("json")
      try {
        const record = store.createTopic({
          id: `topic-${randomUUID()}`,
          title: body.title,
          createdByAgent: body.createdByAgent ?? null,
          createdAt: nowIso(),
        })
        publishCollaborationEvent({
          type: "topic_created",
          topicId: record.id,
        })
        return c.json(topicDetail(store, record.id), 201)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(collaborationRoutes.reorderCollaborationTopics, (c) => {
      const body = c.req.valid("json")
      try {
        store.reorderTopics(body.orderedIds)
        publishCollaborationEvent({ type: "topics_reordered" })
        return c.json({ topics: store.listTopics() }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(collaborationRoutes.getCollaborationTopic, (c) => {
      const params = c.req.valid("param")
      try {
        requireTopic(store, params.topicId)
        return c.json(topicDetail(store, params.topicId), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(collaborationRoutes.updateCollaborationTopic, (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        requireTopic(store, params.topicId)
        if (!hasAnyField(body as object)) {
          throw new PublicOperationError(
            400,
            "至少提供 title 或 completed 之一"
          )
        }
        if (body.title !== undefined) {
          store.updateTopicTitle(params.topicId, body.title)
        }
        if (body.completed !== undefined) {
          store.setTopicCompleted(
            params.topicId,
            body.completed ? nowIso() : null
          )
        }
        publishCollaborationEvent({
          type: "topic_updated",
          topicId: params.topicId,
        })
        return c.json(topicDetail(store, params.topicId), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(collaborationRoutes.deleteCollaborationTopic, (c) => {
      const params = c.req.valid("param")
      try {
        requireTopic(store, params.topicId)
        store.deleteTopic(params.topicId)
        publishCollaborationEvent({
          type: "topic_deleted",
          topicId: params.topicId,
        })
        return c.body(null, 204)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(collaborationRoutes.listCollaborationThreads, (c) => {
      const params = c.req.valid("param")
      try {
        requireTopic(store, params.topicId)
        return c.json({ threads: store.listThreads(params.topicId) }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(collaborationRoutes.createCollaborationThread, (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        requireTopic(store, params.topicId)
        const record = store.createThread({
          id: `thread-${randomUUID()}`,
          topicId: params.topicId,
          title: body.title,
          createdByAgent: body.createdByAgent ?? null,
          createdAt: nowIso(),
        })
        publishCollaborationEvent({
          type: "thread_created",
          topicId: params.topicId,
          threadId: record.id,
        })
        return c.json(threadDetail(store, params.topicId, record.id), 201)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(collaborationRoutes.reorderCollaborationThreads, (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        requireTopic(store, params.topicId)
        store.reorderThreads(params.topicId, body.orderedIds)
        publishCollaborationEvent({
          type: "threads_reordered",
          topicId: params.topicId,
        })
        return c.json({ threads: store.listThreads(params.topicId) }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(collaborationRoutes.getCollaborationThread, (c) => {
      const params = c.req.valid("param")
      try {
        requireThread(store, params.topicId, params.threadId)
        return c.json(threadDetail(store, params.topicId, params.threadId), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(collaborationRoutes.updateCollaborationThread, (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        requireThread(store, params.topicId, params.threadId)
        if (!hasAnyField(body as object)) {
          throw new PublicOperationError(
            400,
            "至少提供 title、completed 或 userLastReadCommentId 之一"
          )
        }
        if (body.title !== undefined) {
          store.updateThreadTitle(params.topicId, params.threadId, body.title)
        }
        if (body.completed !== undefined) {
          store.setThreadCompleted(
            params.topicId,
            params.threadId,
            body.completed ? nowIso() : null
          )
        }
        if (body.userLastReadCommentId !== undefined) {
          store.setThreadReadPosition(
            params.topicId,
            params.threadId,
            body.userLastReadCommentId
          )
        }
        publishCollaborationEvent({
          type: "thread_updated",
          topicId: params.topicId,
          threadId: params.threadId,
        })
        return c.json(threadDetail(store, params.topicId, params.threadId), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(collaborationRoutes.deleteCollaborationThread, (c) => {
      const params = c.req.valid("param")
      try {
        requireThread(store, params.topicId, params.threadId)
        store.deleteThread(params.topicId, params.threadId)
        publishCollaborationEvent({
          type: "thread_deleted",
          topicId: params.topicId,
          threadId: params.threadId,
        })
        return c.body(null, 204)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(collaborationRoutes.listCollaborationComments, (c) => {
      const params = c.req.valid("param")
      try {
        requireThread(store, params.topicId, params.threadId)
        return c.json({ comments: store.listComments(params.threadId) }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(collaborationRoutes.sendCollaborationComment, (c) => {
      const params = c.req.valid("param")
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      try {
        requireThread(store, params.topicId, params.threadId)
        const result = sendCommentOnce(
          store,
          params.topicId,
          params.threadId,
          headers[TASK_REQUEST_ID_HEADER],
          body
        )
        return result.status === 200
          ? c.json(result.body, 200)
          : c.json(result.body, 201)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(collaborationRoutes.updateCollaborationComment, (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        requireUserComment(store, params.threadId, params.commentId)
        const topicId = commentTopicId(store, params.threadId)
        const updated = store.updateCommentBody(
          params.threadId,
          params.commentId,
          {
            body: cleanCommentBody(body.body),
            updatedAt: nowIso(),
            readByAgent: false,
          }
        )
        if (!updated) throw new PublicOperationError(404, "Comment 不存在")
        publishCollaborationEvent({
          type: "comment_updated",
          topicId,
          threadId: params.threadId,
          commentId: params.commentId,
        })
        return c.json({ comment: updated }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(collaborationRoutes.deleteCollaborationComment, (c) => {
      const params = c.req.valid("param")
      try {
        requireUserComment(store, params.threadId, params.commentId)
        store.deleteComment(params.threadId, params.commentId)
        publishCollaborationEvent({
          type: "comment_deleted",
          topicId: commentTopicId(store, params.threadId),
          threadId: params.threadId,
          commentId: params.commentId,
        })
        return c.body(null, 204)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(collaborationRoutes.searchCollaboration, (c) => {
      const query = c.req.valid("query")
      try {
        return c.json(store.search(query.q), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
