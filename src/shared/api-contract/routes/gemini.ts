import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  createRoute,
  jsonBody,
  jsonContent,
  publicErrorResponses,
} from "../openapi"
import {
  GeminiFileContentResponseSchema,
  GeminiFileQuerySchema,
  GeminiOverviewResponseSchema,
  GeminiSaveFileBodySchema,
  GeminiSessionExportParamsSchema,
  GeminiSessionExportQuerySchema,
  GeminiSessionExportResponseSchema,
  GeminiSessionsQuerySchema,
  GeminiSessionsResponseSchema,
} from "../schemas/gemini"

export const geminiRoutes = {
  getGeminiOverview: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.geminiOverview),
    responses: {
      200: jsonContent(GeminiOverviewResponseSchema, "Gemini 配置与会话概览"),
      ...publicErrorResponses,
    },
  }),
  readGeminiFile: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.geminiFile),
    request: { query: GeminiFileQuerySchema },
    responses: {
      200: jsonContent(GeminiFileContentResponseSchema, "Gemini 配置文件内容"),
      ...publicErrorResponses,
    },
  }),
  saveGeminiFile: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.geminiFile),
    request: { body: jsonBody(GeminiSaveFileBodySchema) },
    responses: {
      200: jsonContent(GeminiFileContentResponseSchema, "已保存配置文件"),
      ...publicErrorResponses,
    },
  }),
  listGeminiSessions: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.geminiSessions),
    request: { query: GeminiSessionsQuerySchema },
    responses: {
      200: jsonContent(GeminiSessionsResponseSchema, "Gemini 会话列表"),
      ...publicErrorResponses,
    },
  }),
  exportGeminiSession: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.geminiSessionExport),
    request: {
      params: GeminiSessionExportParamsSchema,
      query: GeminiSessionExportQuerySchema,
    },
    responses: {
      200: jsonContent(GeminiSessionExportResponseSchema, "导出的会话文件"),
      ...publicErrorResponses,
    },
  }),
} as const
