import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  createRoute,
  errorResponses,
  jsonBody,
  jsonContent,
  noContent,
} from "../openapi"
import {
  CollaborationCommentListSchema,
  CollaborationCommentPathSchema,
  CollaborationCommentResponseSchema,
  CollaborationCreateThreadSchema,
  CollaborationCreateTopicSchema,
  CollaborationEditCommentSchema,
  CollaborationReorderSchema,
  CollaborationSearchQuerySchema,
  CollaborationSearchResultSchema,
  CollaborationSendCommentSchema,
  CollaborationThreadDetailSchema,
  CollaborationThreadListSchema,
  CollaborationThreadPathSchema,
  CollaborationTopicDetailSchema,
  CollaborationTopicListSchema,
  CollaborationTopicPathSchema,
  CollaborationUpdateThreadSchema,
  CollaborationUpdateTopicSchema,
} from "../schemas/collaboration"
import { TaskRequestIdHeadersSchema } from "../schemas/common"

/** 错误状态显式声明：只允许 PublicErrorStatus 与鉴权失败，不允许 429。 */
const collaborationErrors = errorResponses(400, 401, 403, 404, 409, 500)

export const collaborationRoutes = {
  listCollaborationTopics: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.collaborationTopics),
    summary: "获取协作话题列表",
    responses: {
      200: jsonContent(CollaborationTopicListSchema, "协作话题列表"),
      ...collaborationErrors,
    },
  }),
  createCollaborationTopic: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.collaborationTopics),
    summary: "创建协作话题",
    request: { body: jsonBody(CollaborationCreateTopicSchema) },
    responses: {
      201: jsonContent(CollaborationTopicDetailSchema, "已创建话题"),
      ...collaborationErrors,
    },
  }),
  reorderCollaborationTopics: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.collaborationTopics),
    summary: "重排协作话题",
    request: { body: jsonBody(CollaborationReorderSchema) },
    responses: {
      200: jsonContent(CollaborationTopicListSchema, "已重排话题"),
      ...collaborationErrors,
    },
  }),
  getCollaborationTopic: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.collaborationTopic),
    summary: "获取协作话题详情",
    request: { params: CollaborationTopicPathSchema },
    responses: {
      200: jsonContent(CollaborationTopicDetailSchema, "话题详情"),
      ...collaborationErrors,
    },
  }),
  updateCollaborationTopic: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.collaborationTopic),
    summary: "更新协作话题",
    request: {
      params: CollaborationTopicPathSchema,
      body: jsonBody(CollaborationUpdateTopicSchema),
    },
    responses: {
      200: jsonContent(CollaborationTopicDetailSchema, "已更新话题"),
      ...collaborationErrors,
    },
  }),
  deleteCollaborationTopic: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.collaborationTopic),
    summary: "删除协作话题",
    request: { params: CollaborationTopicPathSchema },
    responses: {
      204: noContent("已删除话题"),
      ...collaborationErrors,
    },
  }),
  listCollaborationThreads: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.collaborationThreads),
    summary: "获取线程列表",
    request: { params: CollaborationTopicPathSchema },
    responses: {
      200: jsonContent(CollaborationThreadListSchema, "线程列表"),
      ...collaborationErrors,
    },
  }),
  createCollaborationThread: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.collaborationThreads),
    summary: "创建线程",
    request: {
      params: CollaborationTopicPathSchema,
      body: jsonBody(CollaborationCreateThreadSchema),
    },
    responses: {
      201: jsonContent(CollaborationThreadDetailSchema, "已创建线程"),
      ...collaborationErrors,
    },
  }),
  reorderCollaborationThreads: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.collaborationThreads),
    summary: "重排线程",
    request: {
      params: CollaborationTopicPathSchema,
      body: jsonBody(CollaborationReorderSchema),
    },
    responses: {
      200: jsonContent(CollaborationThreadListSchema, "已重排线程"),
      ...collaborationErrors,
    },
  }),
  getCollaborationThread: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.collaborationThread),
    summary: "获取线程详情",
    request: { params: CollaborationThreadPathSchema },
    responses: {
      200: jsonContent(CollaborationThreadDetailSchema, "线程详情"),
      ...collaborationErrors,
    },
  }),
  updateCollaborationThread: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.collaborationThread),
    summary: "更新线程",
    request: {
      params: CollaborationThreadPathSchema,
      body: jsonBody(CollaborationUpdateThreadSchema),
    },
    responses: {
      200: jsonContent(CollaborationThreadDetailSchema, "已更新线程"),
      ...collaborationErrors,
    },
  }),
  deleteCollaborationThread: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.collaborationThread),
    summary: "删除线程",
    request: { params: CollaborationThreadPathSchema },
    responses: {
      204: noContent("已删除线程"),
      ...collaborationErrors,
    },
  }),
  listCollaborationComments: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.collaborationComments),
    summary: "获取评论列表",
    request: { params: CollaborationThreadPathSchema },
    responses: {
      200: jsonContent(CollaborationCommentListSchema, "评论列表"),
      ...collaborationErrors,
    },
  }),
  sendCollaborationComment: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.collaborationComments),
    summary: "发送评论",
    request: {
      params: CollaborationThreadPathSchema,
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(CollaborationSendCommentSchema),
    },
    responses: {
      200: jsonContent(CollaborationCommentResponseSchema, "复用已发送消息"),
      201: jsonContent(CollaborationCommentResponseSchema, "已发送消息"),
      ...collaborationErrors,
    },
  }),
  updateCollaborationComment: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.collaborationComment),
    summary: "编辑评论",
    request: {
      params: CollaborationCommentPathSchema,
      body: jsonBody(CollaborationEditCommentSchema),
    },
    responses: {
      200: jsonContent(CollaborationCommentResponseSchema, "已编辑消息"),
      ...collaborationErrors,
    },
  }),
  deleteCollaborationComment: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.collaborationComment),
    summary: "删除评论",
    request: { params: CollaborationCommentPathSchema },
    responses: {
      204: noContent("已删除消息"),
      ...collaborationErrors,
    },
  }),
  searchCollaboration: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.collaborationSearch),
    summary: "搜索协作内容",
    request: { query: CollaborationSearchQuerySchema },
    responses: {
      200: jsonContent(CollaborationSearchResultSchema, "协作搜索结果"),
      ...collaborationErrors,
    },
  }),
} as const
