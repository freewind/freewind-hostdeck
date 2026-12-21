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
  FsIndexCancelResultSchema,
  FsIndexCleanResultSchema,
  FsIndexMountDecisionBodySchema,
  FsIndexMountDecisionResultSchema,
  FsIndexMountPreviewQuerySchema,
  FsIndexMountPreviewResponseSchema,
  FsIndexMountsResponseSchema,
  FsIndexPruneResultSchema,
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
    summary: "获取文件索引状态与统计",
    responses: {
      200: jsonContent(FsIndexStatusSchema, "文件索引状态与统计"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  browse: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.fsIndexBrowse),
    summary: "浏览文件索引",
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
    summary: "获取文件索引配置",
    responses: {
      200: jsonContent(FsIndexSettingsSchema, "获取 freewind-fs-index 配置"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  updateSettings: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.fsIndexSettings),
    summary: "更新文件索引配置",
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
    summary: "重建文件索引",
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
    summary: "清空索引文件",
    responses: {
      200: jsonContent(FsIndexCleanResultSchema, "清空索引文件"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  search: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.fsIndexSearch),
    summary: "结构化检索文件索引",
    request: {
      body: jsonBody(FsIndexSearchBodySchema),
    },
    responses: {
      200: jsonContent(FsIndexSearchResultSchema, "结构化索引检索结果"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  listMounts: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.fsIndexMounts),
    summary: "获取非根挂载点列表与决策状态",
    responses: {
      200: jsonContent(FsIndexMountsResponseSchema, "挂载点列表"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  setMountDecision: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.fsIndexMountDecision),
    summary: "设置挂载点三态决策（允许/禁止/待确认）",
    request: {
      body: jsonBody(FsIndexMountDecisionBodySchema),
    },
    responses: {
      200: jsonContent(FsIndexMountDecisionResultSchema, "决策更新结果"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  previewMount: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.fsIndexMountPreview),
    summary: "按需预览活跃挂载点下的直接子项",
    request: {
      query: FsIndexMountPreviewQuerySchema,
    },
    responses: {
      200: jsonContent(FsIndexMountPreviewResponseSchema, "挂载点预览目录"),
      ...conflictError,
      ...errorResponses(403),
      ...commonErrorResponses,
    },
  }),
  prune: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.fsIndexPrune),
    summary: "零扫盘按最新规则裁剪索引与跳过记录",
    responses: {
      200: jsonContent(FsIndexPruneResultSchema, "裁剪结果"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  cancel: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.fsIndexCancel),
    summary: "取消正在进行的索引扫描",
    responses: {
      200: jsonContent(FsIndexCancelResultSchema, "取消结果"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
} as const
