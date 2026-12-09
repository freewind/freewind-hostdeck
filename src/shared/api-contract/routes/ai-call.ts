import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  createRoute,
  errorResponses,
  jsonBody,
  jsonContent,
  noContent,
} from "../openapi"
import {
  AiCallExecutionSchema,
  AiCallPersonaCreateSchema,
  AiCallPersonaListSchema,
  AiCallPersonaPathSchema,
  AiCallPersonaSchema,
  AiCallPersonaUpdateSchema,
  AiCallSessionCreateSchema,
  AiCallSessionDetailSchema,
  AiCallSessionListSchema,
  AiCallSessionPathSchema,
  AiCallSessionUpdateSchema,
  AiCallTranscribeRequestSchema,
  AiCallTranscribeResponseSchema,
} from "../schemas/ai-call"

const callErrors = errorResponses(400, 401, 403, 404, 409, 500)

export const aiCallRoutes = {
  transcribeAiCallAudio: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.aiCallTranscribe),
    request: { body: jsonBody(AiCallTranscribeRequestSchema) },
    responses: {
      200: jsonContent(AiCallTranscribeResponseSchema, "语音识别文本"),
      ...callErrors,
    },
  }),
  listAiCallPersonas: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.aiCallPersonas),
    responses: {
      200: jsonContent(AiCallPersonaListSchema, "通话角色列表"),
      ...callErrors,
    },
  }),
  createAiCallPersona: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.aiCallPersonas),
    request: { body: jsonBody(AiCallPersonaCreateSchema) },
    responses: {
      201: jsonContent(AiCallPersonaSchema, "已创建通话角色"),
      ...callErrors,
    },
  }),
  updateAiCallPersona: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.aiCallPersona),
    request: {
      params: AiCallPersonaPathSchema,
      body: jsonBody(AiCallPersonaUpdateSchema),
    },
    responses: {
      200: jsonContent(AiCallPersonaSchema, "已更新通话角色"),
      ...callErrors,
    },
  }),
  deleteAiCallPersona: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.aiCallPersona),
    request: { params: AiCallPersonaPathSchema },
    responses: {
      204: noContent("已删除通话角色"),
      ...callErrors,
    },
  }),
  listAiCallSessions: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.aiCallSessions),
    responses: {
      200: jsonContent(AiCallSessionListSchema, "通话会话列表"),
      ...callErrors,
    },
  }),
  createAiCallSession: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.aiCallSessions),
    request: { body: jsonBody(AiCallSessionCreateSchema) },
    responses: {
      201: jsonContent(AiCallSessionDetailSchema, "已创建通话会话"),
      ...callErrors,
    },
  }),
  getAiCallSession: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.aiCallSession),
    request: { params: AiCallSessionPathSchema },
    responses: {
      200: jsonContent(AiCallSessionDetailSchema, "通话会话详情"),
      ...callErrors,
    },
  }),
  updateAiCallSession: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.aiCallSession),
    request: {
      params: AiCallSessionPathSchema,
      body: jsonBody(AiCallSessionUpdateSchema),
    },
    responses: {
      200: jsonContent(AiCallSessionDetailSchema, "已更新通话会话"),
      ...callErrors,
    },
  }),
  deleteAiCallSession: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.aiCallSession),
    request: { params: AiCallSessionPathSchema },
    responses: {
      204: noContent("已删除通话会话"),
      ...callErrors,
    },
  }),
  getAiCallExecution: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.aiCallExecution),
    request: { params: AiCallSessionPathSchema },
    responses: {
      200: jsonContent(AiCallExecutionSchema, "通话执行状态"),
      ...callErrors,
    },
  }),
  finishAiCallSession: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.aiCallFinish),
    request: { params: AiCallSessionPathSchema },
    responses: {
      200: jsonContent(AiCallSessionDetailSchema, "已挂断通话"),
      ...callErrors,
    },
  }),
  stopAiCallExecution: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.aiCallExecutionStop),
    request: { params: AiCallSessionPathSchema },
    responses: {
      200: jsonContent(AiCallExecutionSchema, "已停止执行"),
      ...callErrors,
    },
  }),
} as const
