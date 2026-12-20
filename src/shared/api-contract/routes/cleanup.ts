import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  commonErrorResponses,
  createRoute,
  errorResponses,
  jsonBody,
  jsonContent,
} from "../openapi"
import {
  CleanupExecuteBodySchema,
  CleanupExecuteResultSchema,
  CleanupRevealBodySchema,
  CleanupScanQuerySchema,
  CleanupScanResponseSchema,
  CleanupSizesBodySchema,
  CleanupSizesResponseSchema,
} from "../schemas/cleanup"
import {
  ActionResponseSchema,
  TaskAcceptedSchema,
  TaskRequestIdHeadersSchema,
} from "../schemas/common"

export const cleanupRoutes = {
  scan: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.cleanupScan),
    summary: "扫描可清理项目",
    request: { query: CleanupScanQuerySchema },
    responses: {
      200: jsonContent(
        CleanupScanResponseSchema,
        "通过 fs-index 与（可选）已知缓存目录生成的空间清理清单"
      ),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
  sizes: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.cleanupSizes),
    summary: "批量测定目录或文件占用",
    request: { body: jsonBody(CleanupSizesBodySchema) },
    responses: {
      200: jsonContent(CleanupSizesResponseSchema, "批量测定的目录或文件占用"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
  execute: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.cleanupExecute),
    summary: "执行清理任务",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(CleanupExecuteBodySchema),
    },
    responses: {
      200: jsonContent(CleanupExecuteResultSchema, "清理任务已完成"),
      202: jsonContent(TaskAcceptedSchema, "清理任务已在后台启动"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
  reveal: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.cleanupReveal),
    summary: "在访达中定位目标",
    request: { body: jsonBody(CleanupRevealBodySchema) },
    responses: {
      200: jsonContent(ActionResponseSchema, "已在访达中定位目标"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
} as const
