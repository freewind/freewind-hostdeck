import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  commonErrorResponses,
  createRoute,
  errorResponses,
  jsonBody,
  jsonContent,
  noContent,
} from "../openapi"
import {
  CaddyApplyInputSchema,
  CaddyApplyResultSchema,
  CaddyRuleIdPathParamsSchema,
  CaddyRuleImportResultSchema,
  CaddyRuleInputSchema,
  CaddyRuleSchema,
  CaddyRulesResponseSchema,
  CaddyStatusSchema,
  CaddyVersionIdPathParamsSchema,
  CaddyVersionListSchema,
} from "../schemas/caddy"
import {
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
      200: jsonContent(CaddyRulesResponseSchema, "Caddy 规则列表"),
      ...commonErrorResponses,
    },
  }),
  createCaddyRule: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.caddyRules),
    request: { body: jsonBody(CaddyRuleInputSchema) },
    responses: {
      201: jsonContent(CaddyRuleSchema, "已创建规则"),
      ...commonErrorResponses,
      ...conflictError,
    },
  }),
  updateCaddyRule: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.caddyRule),
    request: {
      params: CaddyRuleIdPathParamsSchema,
      body: jsonBody(CaddyRuleInputSchema),
    },
    responses: {
      200: jsonContent(CaddyRuleSchema, "已更新规则"),
      ...commonErrorResponses,
      ...conflictError,
    },
  }),
  deleteCaddyRule: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.caddyRule),
    request: { params: CaddyRuleIdPathParamsSchema },
    responses: {
      204: noContent("已删除规则"),
      ...commonErrorResponses,
    },
  }),
  importCaddyRules: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.caddyRulesImport),
    responses: {
      200: jsonContent(CaddyRuleImportResultSchema, "导入规则结果"),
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
