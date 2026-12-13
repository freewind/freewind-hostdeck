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
  FsIndexAttrSetBodySchema,
  FsIndexAttrSetResultSchema,
  FsIndexBrowseQuerySchema,
  FsIndexBrowseResponseSchema,
  FsIndexCleanResultSchema,
  FsIndexRebuildBodySchema,
  FsIndexRebuildResultSchema,
  FsIndexSearchBodySchema,
  FsIndexSearchResultSchema,
  FsIndexSettingsSchema,
  FsIndexStatusSchema,
} from "../schemas/fs-index"

const conflictError = errorResponses(409)

export const fsIndexRoutes = {
  getStatus: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.fsIndexStatus),
    responses: {
      200: jsonContent(FsIndexStatusSchema, "文件索引状态与统计"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  browse: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.fsIndexBrowse),
    request: {
      query: FsIndexBrowseQuerySchema,
    },
    responses: {
      200: jsonContent(
        FsIndexBrowseResponseSchema,
        "浏览或检索已索引的文件与目录"
      ),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  getSettings: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.fsIndexSettings),
    responses: {
      200: jsonContent(FsIndexSettingsSchema, "获取 freewind-fs-index 配置"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  updateSettings: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.fsIndexSettings),
    request: {
      body: jsonBody(FsIndexSettingsSchema),
    },
    responses: {
      200: jsonContent(FsIndexSettingsSchema, "更新 freewind-fs-index 配置"),
      ...conflictError,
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
      201: jsonContent(FsIndexRebuildResultSchema, "索引更新完成"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台更新任务"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  clean: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.fsIndexClean),
    responses: {
      200: jsonContent(FsIndexCleanResultSchema, "清空索引文件"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  search: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.fsIndexSearch),
    request: {
      body: jsonBody(FsIndexSearchBodySchema),
    },
    responses: {
      200: jsonContent(FsIndexSearchResultSchema, "结构化索引检索结果"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  setAttrs: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.fsIndexAttrsSet),
    request: {
      body: jsonBody(FsIndexAttrSetBodySchema),
    },
    responses: {
      200: jsonContent(
        FsIndexAttrSetResultSchema,
        "批量写入或合并文件自定义属性"
      ),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
} as const
