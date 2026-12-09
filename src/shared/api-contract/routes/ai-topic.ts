import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  createRoute,
  errorResponses,
  jsonBody,
  jsonContent,
  noContent,
} from "../openapi"
import {
  AiTopicCreateSchema,
  AiTopicDetailSchema,
  AiTopicExecutionSchema,
  AiTopicListSchema,
  AiTopicPathSchema,
  AiTopicSettingsMutationSchema,
  AiTopicSettingsResponseSchema,
  AiTopicThreadCreateSchema,
  AiTopicThreadMessagesQuerySchema,
  AiTopicThreadMessagesSchema,
  AiTopicThreadPathSchema,
  AiTopicThreadResponseSchema,
  AiTopicThreadUpdateSchema,
  AiTopicUpdateSchema,
} from "../schemas/ai-topic"

const topicErrors = errorResponses(400, 401, 403, 404, 409, 500)

export const aiTopicRoutes = {
  getAiTopicSettings: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.aiTopicSettings),
    responses: {
      200: jsonContent(AiTopicSettingsResponseSchema, "话题设置"),
      ...topicErrors,
    },
  }),
  saveAiTopicSettings: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.aiTopicSettings),
    request: { body: jsonBody(AiTopicSettingsMutationSchema) },
    responses: {
      200: jsonContent(AiTopicSettingsResponseSchema, "已保存话题设置"),
      ...topicErrors,
    },
  }),
  listAiTopics: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.aiTopics),
    responses: {
      200: jsonContent(AiTopicListSchema, "话题列表"),
      ...topicErrors,
    },
  }),
  createAiTopic: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.aiTopics),
    request: { body: jsonBody(AiTopicCreateSchema) },
    responses: {
      201: jsonContent(AiTopicDetailSchema, "已创建话题"),
      ...topicErrors,
    },
  }),
  getAiTopic: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.aiTopic),
    request: { params: AiTopicPathSchema },
    responses: {
      200: jsonContent(AiTopicDetailSchema, "话题详情"),
      ...topicErrors,
    },
  }),
  updateAiTopic: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.aiTopic),
    request: {
      params: AiTopicPathSchema,
      body: jsonBody(AiTopicUpdateSchema),
    },
    responses: {
      200: jsonContent(AiTopicDetailSchema, "已更新话题"),
      ...topicErrors,
    },
  }),
  deleteAiTopic: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.aiTopic),
    request: { params: AiTopicPathSchema },
    responses: {
      204: noContent("已删除话题"),
      ...topicErrors,
    },
  }),
  createAiTopicThread: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.aiTopicThreads),
    request: {
      params: AiTopicPathSchema,
      body: jsonBody(AiTopicThreadCreateSchema),
    },
    responses: {
      201: jsonContent(AiTopicThreadResponseSchema, "已创建线程"),
      ...topicErrors,
    },
  }),
  updateAiTopicThread: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.aiTopicThread),
    request: {
      params: AiTopicThreadPathSchema,
      body: jsonBody(AiTopicThreadUpdateSchema),
    },
    responses: {
      200: jsonContent(AiTopicThreadResponseSchema, "已更新线程"),
      ...topicErrors,
    },
  }),
  deleteAiTopicThread: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.aiTopicThread),
    request: { params: AiTopicThreadPathSchema },
    responses: {
      204: noContent("已删除线程"),
      ...topicErrors,
    },
  }),
  listAiTopicThreadMessages: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.aiTopicThreadMessages),
    request: {
      params: AiTopicThreadPathSchema,
      query: AiTopicThreadMessagesQuerySchema,
    },
    responses: {
      200: jsonContent(AiTopicThreadMessagesSchema, "线程消息列表"),
      ...topicErrors,
    },
  }),
  stopAiTopicExecution: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.aiTopicExecutionStop),
    request: { params: AiTopicPathSchema },
    responses: {
      200: jsonContent(AiTopicExecutionSchema, "已停止执行"),
      ...topicErrors,
    },
  }),
} as const
