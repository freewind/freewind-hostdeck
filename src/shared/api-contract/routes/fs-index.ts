import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  commonErrorResponses,
  createRoute,
  errorResponses,
  jsonBody,
  jsonContent,
} from "../openapi"
import {
  TaskAcceptedSchema,
  TaskRequestIdHeadersSchema,
} from "../schemas/common"
import {
  FsIndexRebuildBodySchema,
  FsIndexRebuildResultSchema,
  FsIndexStatusSchema,
} from "../schemas/fs-index"

const conflictError = errorResponses(409)

export const fsIndexRoutes = {
  getStatus: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.fsIndexStatus),
    responses: {
      200: jsonContent(FsIndexStatusSchema, "统一文件系统索引状态"),
      ...commonErrorResponses,
    },
  }),
  rebuild: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.fsIndexRebuild),
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(FsIndexRebuildBodySchema),
    },
    responses: {
      200: jsonContent(FsIndexRebuildResultSchema, "索引重建完成"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台索引重建任务"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
} as const
