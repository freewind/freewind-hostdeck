import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  createRoute,
  errorResponses,
  jsonBody,
  jsonContent,
  noContent,
} from "../openapi"
import {
  AiPersonaCreateSchema,
  AiPersonaListSchema,
  AiPersonaPathSchema,
  AiPersonaSchema,
  AiPersonaUpdateSchema,
} from "../schemas/ai-personas"

const personaErrors = errorResponses(400, 401, 403, 404, 409, 500)

export const aiPersonasRoutes = {
  listAiPersonas: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.aiPersonas),
    summary: "获取全部 AI 角色定义",
    responses: {
      200: jsonContent(AiPersonaListSchema, "AI 角色定义列表"),
      ...personaErrors,
    },
  }),
  getAiPersona: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.aiPersona),
    summary: "获取单个 AI 角色定义",
    request: { params: AiPersonaPathSchema },
    responses: {
      200: jsonContent(AiPersonaSchema, "AI 角色定义"),
      ...personaErrors,
    },
  }),
  createAiPersona: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.aiPersonas),
    summary: "新建 AI 角色定义",
    request: { body: jsonBody(AiPersonaCreateSchema) },
    responses: {
      201: jsonContent(AiPersonaSchema, "已创建 AI 角色定义"),
      ...personaErrors,
    },
  }),
  updateAiPersona: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.aiPersona),
    summary: "更新 AI 角色定义",
    request: {
      params: AiPersonaPathSchema,
      body: jsonBody(AiPersonaUpdateSchema),
    },
    responses: {
      200: jsonContent(AiPersonaSchema, "已更新 AI 角色定义"),
      ...personaErrors,
    },
  }),
  deleteAiPersona: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.aiPersona),
    summary: "删除 AI 角色定义",
    request: { params: AiPersonaPathSchema },
    responses: {
      204: noContent("已删除 AI 角色定义"),
      ...personaErrors,
    },
  }),
} as const
