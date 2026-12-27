import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  commonErrorResponses,
  createRoute,
  jsonBody,
  jsonContent,
  publicErrorResponses,
} from "../openapi"
import { ActionResponseSchema } from "../schemas/common"
import {
  AddDownloadResourcesBodySchema,
  AddDownloadResourcesResponseSchema,
  ClearFinishedDownloadTasksResponseSchema,
  CreateDownloadGroupBodySchema,
  DeleteDownloadResourceQuerySchema,
  DeleteDownloadResourceResponseSchema,
  DownloadEngineListResponseSchema,
  DownloadGroupListResponseSchema,
  DownloadGroupSchema,
  DownloadIdParamsSchema,
  DownloadOverviewResponseSchema,
  DownloadResourceListQuerySchema,
  DownloadResourceListResponseSchema,
  DownloadResourceSchema,
  DownloadSettingsSchema,
  DownloadsSyncSnapshotSchema,
  DownloadTaskListQuerySchema,
  DownloadTaskListResponseSchema,
  DownloadTaskSchema,
  ImportDouyinManifestBodySchema,
  ImportDouyinManifestResponseSchema,
  PutDownloadsSyncBodySchema,
  PutDownloadsSyncResponseSchema,
  UpdateDownloadGroupBodySchema,
  UpdateDownloadResourceBodySchema,
  UpdateDownloadSettingsBodySchema,
} from "../schemas/downloads"

export const downloadsRoutes = {
  getDownloadsOverview: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.downloadsOverview),
    summary: "获取资源下载域概览与引擎状态",
    responses: {
      200: jsonContent(DownloadOverviewResponseSchema, "概览统计与引擎状态"),
      ...commonErrorResponses,
    },
  }),
  listDownloadEngines: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.downloadsEngines),
    summary: "探测本机可用下载与采集引擎",
    responses: {
      200: jsonContent(DownloadEngineListResponseSchema, "引擎状态列表"),
      ...commonErrorResponses,
    },
  }),
  getDownloadSettings: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.downloadsSettings),
    summary: "获取资源下载设置",
    responses: {
      200: jsonContent(DownloadSettingsSchema, "当前设置"),
      ...commonErrorResponses,
    },
  }),
  updateDownloadSettings: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.downloadsSettings),
    summary: "更新资源下载设置",
    request: { body: jsonBody(UpdateDownloadSettingsBodySchema) },
    responses: {
      200: jsonContent(DownloadSettingsSchema, "更新后的设置"),
      ...publicErrorResponses,
    },
  }),
  listDownloadGroups: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.downloadsGroups),
    summary: "列出所有来源分组",
    responses: {
      200: jsonContent(DownloadGroupListResponseSchema, "来源分组列表"),
      ...commonErrorResponses,
    },
  }),
  createDownloadGroup: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.downloadsGroups),
    summary: "创建来源分组",
    request: { body: jsonBody(CreateDownloadGroupBodySchema) },
    responses: {
      201: jsonContent(DownloadGroupSchema, "已创建的分组"),
      ...publicErrorResponses,
    },
  }),
  updateDownloadGroup: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.downloadsGroup),
    summary: "更新来源分组",
    request: {
      params: DownloadIdParamsSchema,
      body: jsonBody(UpdateDownloadGroupBodySchema),
    },
    responses: {
      200: jsonContent(DownloadGroupSchema, "更新后的分组"),
      ...publicErrorResponses,
    },
  }),
  deleteDownloadGroup: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.downloadsGroup),
    summary: "删除来源分组（保留组内资源）",
    request: { params: DownloadIdParamsSchema },
    responses: {
      200: jsonContent(ActionResponseSchema, "删除结果"),
      ...publicErrorResponses,
    },
  }),
  syncDownloadGroup: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.downloadsGroupSync),
    summary: "同步分组索引（yt-dlp 或 douyin-downloader）",
    request: { params: DownloadIdParamsSchema },
    responses: {
      202: jsonContent(DownloadTaskSchema, "已启动的同步任务"),
      ...publicErrorResponses,
    },
  }),
  listDownloadResources: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.downloadsResources),
    summary: "全文检索与筛选资源索引库",
    request: { query: DownloadResourceListQuerySchema },
    responses: {
      200: jsonContent(DownloadResourceListResponseSchema, "资源列表"),
      ...commonErrorResponses,
    },
  }),
  addDownloadResources: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.downloadsResources),
    summary: "批量添加链接或磁力 URI 到索引库",
    request: { body: jsonBody(AddDownloadResourcesBodySchema) },
    responses: {
      201: jsonContent(AddDownloadResourcesResponseSchema, "入库结果"),
      ...publicErrorResponses,
    },
  }),
  getDownloadResource: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.downloadsResource),
    summary: "获取单个资源索引详情",
    request: { params: DownloadIdParamsSchema },
    responses: {
      200: jsonContent(DownloadResourceSchema, "资源详情"),
      ...commonErrorResponses,
    },
  }),
  updateDownloadResource: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.downloadsResource),
    summary: "更新资源元数据、分组、标签与备注",
    request: {
      params: DownloadIdParamsSchema,
      body: jsonBody(UpdateDownloadResourceBodySchema),
    },
    responses: {
      200: jsonContent(DownloadResourceSchema, "更新后的资源"),
      ...publicErrorResponses,
    },
  }),
  deleteDownloadResource: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.downloadsResource),
    summary: "删除资源索引（可选同时删除本地文件）",
    request: {
      params: DownloadIdParamsSchema,
      query: DeleteDownloadResourceQuerySchema,
    },
    responses: {
      200: jsonContent(DeleteDownloadResourceResponseSchema, "删除结果"),
      ...publicErrorResponses,
    },
  }),
  startDownloadResource: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.downloadsResourceDownload),
    summary: "按需触发单条资源下载",
    request: { params: DownloadIdParamsSchema },
    responses: {
      202: jsonContent(DownloadTaskSchema, "已启动的下载任务"),
      ...publicErrorResponses,
    },
  }),
  importDouyinManifest: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.downloadsDouyinImportManifest),
    summary: "扫描导入 douyin-downloader 清单 JSONL",
    request: { body: jsonBody(ImportDouyinManifestBodySchema) },
    responses: {
      200: jsonContent(ImportDouyinManifestResponseSchema, "导入结果"),
      ...publicErrorResponses,
    },
  }),
  listDownloadTasks: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.downloadsTasks),
    summary: "查询下载与索引任务列表",
    request: { query: DownloadTaskListQuerySchema },
    responses: {
      200: jsonContent(DownloadTaskListResponseSchema, "任务列表"),
      ...commonErrorResponses,
    },
  }),
  cancelDownloadTask: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.downloadsTaskCancel),
    summary: "取消正在排队或执行的任务",
    request: { params: DownloadIdParamsSchema },
    responses: {
      200: jsonContent(DownloadTaskSchema, "已取消的任务"),
      ...publicErrorResponses,
    },
  }),
  clearFinishedDownloadTasks: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.downloadsTasksFinished),
    summary: "清理已完成、失败、已取消的历史任务记录",
    responses: {
      200: jsonContent(ClearFinishedDownloadTasksResponseSchema, "清理结果"),
      ...commonErrorResponses,
    },
  }),
  getDownloadsSync: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.downloadsSync),
    summary: "读取本机资源索引同步快照（不含已下载本地文件）",
    responses: {
      200: jsonContent(DownloadsSyncSnapshotSchema, "同步快照"),
      ...commonErrorResponses,
    },
  }),
  putDownloadsSync: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.downloadsSync),
    summary: "写入来自其他主机的资源索引同步快照（需校验摘要基线）",
    request: { body: jsonBody(PutDownloadsSyncBodySchema) },
    responses: {
      200: jsonContent(PutDownloadsSyncResponseSchema, "写入结果"),
      ...publicErrorResponses,
    },
  }),
} as const
