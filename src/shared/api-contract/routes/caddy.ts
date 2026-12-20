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
    summary: "获取 Caddy 状态",
    responses: {
      200: jsonContent(CaddyStatusSchema, "Caddy 状态"),
      ...commonErrorResponses,
    },
  }),
  getCaddyRules: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.caddyRules),
    summary: "获取 Caddy 配置与证书信息",
    responses: {
      200: jsonContent(CaddyRulesResponseSchema, "Caddy 配置与证书信息"),
      ...commonErrorResponses,
    },
  }),
  validateCaddyConfig: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.caddyValidate),
    summary: "预检 Caddy 配置",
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
    summary: "应用 Caddy 配置",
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
    summary: "控制 Caddy 服务",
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
} as const
