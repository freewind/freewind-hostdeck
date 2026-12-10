import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  commonErrorResponses,
  createRoute,
  errorResponses,
  jsonBody,
  jsonContent,
} from "../openapi"
import {
  CaddyApplyInputSchema,
  CaddyApplyResultSchema,
  CaddyRulesResponseSchema,
  CaddyServiceActionSchema,
  CaddyStatusSchema,
  CaddyValidateInputSchema,
  CaddyValidateResultSchema,
  CaddyVersionIdPathParamsSchema,
  CaddyVersionListSchema,
} from "../schemas/caddy"
import {
  ActionResponseSchema,
  TaskAcceptedSchema,
  TaskRequestIdHeadersSchema,
} from "../schemas/common"

const conflictError = errorResponses(409)

export const caddyRoutes = {
  getCaddyStatus: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.caddyStatus),
    responses: {
      200: jsonContent(CaddyStatusSchema, "Caddy 状态"),
      ...commonErrorResponses,
    },
  }),
  getCaddyRules: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.caddyRules),
    responses: {
      200: jsonContent(CaddyRulesResponseSchema, "Caddy 配置与证书信息"),
      ...commonErrorResponses,
    },
  }),
  validateCaddyConfig: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.caddyValidate),
    request: { body: jsonBody(CaddyValidateInputSchema) },
    responses: {
      200: jsonContent(CaddyValidateResultSchema, "Caddy 预检结果"),
      ...commonErrorResponses,
      ...conflictError,
    },
  }),
  applyCaddyConfig: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.caddyApply),
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(CaddyApplyInputSchema),
    },
    responses: {
      200: jsonContent(CaddyApplyResultSchema, "已应用配置"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台任务"),
      ...commonErrorResponses,
      ...conflictError,
    },
  }),
  controlCaddyService: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.caddyService),
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(CaddyServiceActionSchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "Caddy 服务操作完成"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台任务"),
      ...commonErrorResponses,
      ...conflictError,
    },
  }),
  listCaddyVersions: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.caddyVersions),
    responses: {
      200: jsonContent(CaddyVersionListSchema, "历史版本列表"),
      ...commonErrorResponses,
    },
  }),
  restoreCaddyVersion: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.caddyVersionRestore),
    request: {
      params: CaddyVersionIdPathParamsSchema,
      headers: TaskRequestIdHeadersSchema,
    },
    responses: {
      200: jsonContent(CaddyApplyResultSchema, "已恢复版本"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台任务"),
      ...commonErrorResponses,
      ...conflictError,
    },
  }),
} as const
