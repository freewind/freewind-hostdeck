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
  FsIndexBrowseQuerySchema,
  FsIndexBrowseResponseSchema,
  FsIndexDeleteBodySchema,
  FsIndexDeleteResultSchema,
  FsIndexDetailsSchema,
  FsIndexIncrementalCheckResponseSchema,
  FsIndexMergeResultSchema,
  FsIndexRebuildBodySchema,
  FsIndexRebuildResultSchema,
  FsIndexRefreshBodySchema,
  FsIndexRefreshResultSchema,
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
      200: jsonContent(FsIndexStatusSchema, "统一文件系统索引状态"),
      ...commonErrorResponses,
    },
  }),
  getDetails: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.fsIndexDetails),
    responses: {
      200: jsonContent(FsIndexDetailsSchema, "统一文件系统索引文件与增量明细"),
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
      200: jsonContent(FsIndexSettingsSchema, "文件索引服务设置"),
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
      200: jsonContent(FsIndexSettingsSchema, "已保存文件索引服务设置"),
      ...commonErrorResponses,
    },
  }),
  incrementalCheck: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.fsIndexIncrementalCheck),
    tags: ["文件索引"],
    summary: "检查是否可执行基于 FSEvents 的全盘增量扫描",
    responses: {
      200: {
        description: "检查结果",
        content: {
          "application/json": { schema: FsIndexIncrementalCheckResponseSchema },
        },
      },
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
  refresh: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.fsIndexRefresh),
    request: {
      body: jsonBody(FsIndexRefreshBodySchema),
    },
    responses: {
      200: jsonContent(FsIndexRefreshResultSchema, "增量刷新完成"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  delete: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.fsIndexDelete),
    request: {
      body: jsonBody(FsIndexDeleteBodySchema),
    },
    responses: {
      200: jsonContent(FsIndexDeleteResultSchema, "索引删除完成"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  search: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.fsIndexSearch),
    tags: ["文件索引"],
    summary:
      "按多根目录、glob、gitignore 排除、叶子 fuzzy 匹配与先排序后 limit 搜索索引",
    request: { body: jsonBody(FsIndexSearchBodySchema) },
    responses: {
      200: jsonContent(FsIndexSearchResultSchema, "搜索结果"),
      400: { description: "索引未就绪或请求参数无效" },
    },
  }),
  merge: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.fsIndexMerge),
    responses: {
      200: jsonContent(FsIndexMergeResultSchema, "索引合并完成"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
} as const
