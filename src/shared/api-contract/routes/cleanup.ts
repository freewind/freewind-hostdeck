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
  CleanupScanQuerySchema,
  CleanupScanResponseSchema,
  CleanupSizesBodySchema,
  CleanupSizesResponseSchema,
} from "../schemas/cleanup"
import {
  TaskAcceptedSchema,
  TaskRequestIdHeadersSchema,
} from "../schemas/common"

export const cleanupRoutes = {
  scan: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.cleanupScan),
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
} as const
