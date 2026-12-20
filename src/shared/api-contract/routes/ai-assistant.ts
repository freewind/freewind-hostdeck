import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  createRoute,
  jsonBody,
  jsonContent,
  noContent,
  publicErrorResponses,
} from "../openapi"
import {
  AiAssistantExecutionPathSchema,
  AiAssistantExecutionResponseSchema,
  AiAssistantSessionListSchema,
  AiAssistantSessionPathSchema,
  AiAssistantSettingsMutationSchema,
  AiAssistantSettingsResponseSchema,
} from "../schemas/ai-assistant"

/**
 * SSE 端点有意不进 OpenAPI JSON 契约：
 * - `aiAssistantMessage`：提交一次执行并订阅（见 handlers 的独立挂载）；
 * - `aiAssistantExecutionEvents`：按执行标识重新订阅，不重发原指令。
 */
export const aiAssistantRoutes = {
  getAiAssistantSettings: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.aiAssistantSettings),
    summary: "获取 AI 助手设置",
    responses: {
      200: jsonContent(AiAssistantSettingsResponseSchema, "AI 助手设置"),
      ...publicErrorResponses,
    },
  }),
  saveAiAssistantSettings: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.aiAssistantSettings),
    summary: "保存 AI 助手设置",
    request: { body: jsonBody(AiAssistantSettingsMutationSchema) },
    responses: {
      200: jsonContent(AiAssistantSettingsResponseSchema, "已保存设置"),
      ...publicErrorResponses,
    },
  }),
  listAiAssistantSessions: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.aiAssistantSessions),
    summary: "获取会话列表",
    responses: {
      200: jsonContent(AiAssistantSessionListSchema, "会话列表"),
      ...publicErrorResponses,
    },
  }),
  clearAiAssistantSession: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.aiAssistantSession),
    summary: "清空会话",
    request: { params: AiAssistantSessionPathSchema },
    responses: {
      204: noContent("已清空会话"),
      ...publicErrorResponses,
    },
  }),
  getAiAssistantExecution: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.aiAssistantExecution),
    summary: "获取执行状态与历史",
    request: { params: AiAssistantExecutionPathSchema },
    responses: {
      200: jsonContent(AiAssistantExecutionResponseSchema, "执行状态与历史"),
      ...publicErrorResponses,
    },
  }),
  stopAiAssistantExecution: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.aiAssistantExecutionStop),
    summary: "停止执行",
    request: { params: AiAssistantExecutionPathSchema },
    responses: {
      200: jsonContent(AiAssistantExecutionResponseSchema, "已停止执行"),
      ...publicErrorResponses,
    },
  }),
} as const
