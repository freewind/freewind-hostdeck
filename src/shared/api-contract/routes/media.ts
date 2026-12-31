import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  createRoute,
  jsonBody,
  jsonContent,
  publicErrorResponses,
} from "../openapi"
import {
  ActionResponseSchema,
  TaskAcceptedSchema,
  TaskRequestIdHeadersSchema,
} from "../schemas/common"
import {
  AddMediaFolderBodySchema,
  ClearMediaThumbsResponseSchema,
  DeleteMediaDirectoryBodySchema,
  DeleteMediaDirectoryResponseSchema,
  DeleteMediaItemsBodySchema,
  DeleteMediaItemsResponseSchema,
  MediaCapabilitiesResponseSchema,
  MediaDedupRootsResponseSchema,
  MediaDedupScanBodySchema,
  MediaDedupStatusResponseSchema,
  MediaDirectoriesQuerySchema,
  MediaDirectoriesResponseSchema,
  MediaDiscoverResponseSchema,
  MediaFolderPathParamsSchema,
  MediaFolderSchema,
  MediaFoldersResponseSchema,
  MediaItemDetailQuerySchema,
  MediaItemDetailResponseSchema,
  MediaItemPathParamsSchema,
  MediaItemsBasicBodySchema,
  MediaItemsBasicResponseSchema,
  MediaItemsBatchBodySchema,
  MediaItemsBatchResponseSchema,
  MediaLibraryResponseSchema,
  MediaSampleFingerprintParamsSchema,
  MediaSamplesDeleteResponseSchema,
  MediaSamplesListResponseSchema,
  MediaSamplesMapResponseSchema,
  MediaSamplesRelinkResponseSchema,
  MediaScanResponseSchema,
  MediaSettingsResponseSchema,
  MediaThumbCacheListResponseSchema,
  MediaThumbFileNameParamsSchema,
  MediaThumbPrewarmStatusSchema,
  MediaTrashResponseSchema,
  MediaVideoSamplesBodySchema,
  MediaVideoSamplesResultSchema,
  SetMediaFavoritesBodySchema,
  SetMediaFavoritesResponseSchema,
  SetMediaTrashedBodySchema,
  SetMediaTrashedResponseSchema,
  UpdateMediaSettingsBodySchema,
} from "../schemas/media"

export const mediaRoutes = {
  getMediaLibrary: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mediaLibrary),
    summary: "获取媒体库内容",
    responses: {
      200: jsonContent(MediaLibraryResponseSchema, "媒体库内容"),
      ...publicErrorResponses,
    },
  }),
  getMediaTrash: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mediaTrash),
    summary: "获取媒体回收站内容",
    responses: {
      200: jsonContent(MediaTrashResponseSchema, "媒体回收站内容"),
      ...publicErrorResponses,
    },
  }),
  getMediaCapabilities: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mediaCapabilities),
    summary: "获取媒体服务能力与状态",
    responses: {
      200: jsonContent(MediaCapabilitiesResponseSchema, "媒体服务能力与状态"),
      ...publicErrorResponses,
    },
  }),
  listMediaFolders: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mediaFolders),
    summary: "获取已授权媒体根目录",
    responses: {
      200: jsonContent(MediaFoldersResponseSchema, "已授权媒体根目录列表"),
      ...publicErrorResponses,
    },
  }),
  addMediaFolder: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaFolders),
    summary: "添加媒体目录",
    request: {
      body: jsonBody(AddMediaFolderBodySchema),
    },
    responses: {
      201: jsonContent(MediaFolderSchema, "已添加媒体目录"),
      ...publicErrorResponses,
    },
  }),
  deleteMediaFolder: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.mediaFolder),
    summary: "移除媒体目录",
    request: { params: MediaFolderPathParamsSchema },
    responses: {
      200: jsonContent(ActionResponseSchema, "已移除媒体目录"),
      ...publicErrorResponses,
    },
  }),
  listMediaDirectories: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mediaDirectories),
    summary: "获取媒体目录列表",
    request: { query: MediaDirectoriesQuerySchema },
    responses: {
      200: jsonContent(
        MediaDirectoriesResponseSchema,
        "已授权媒体目录下的子目录列表"
      ),
      ...publicErrorResponses,
    },
  }),
  queryMediaItemsBasic: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaItemsBasic),
    summary: "查询轻量媒体条目",
    request: {
      body: jsonBody(MediaItemsBasicBodySchema),
    },
    responses: {
      200: jsonContent(MediaItemsBasicResponseSchema, "轻量媒体条目列表"),
      ...publicErrorResponses,
    },
  }),
  queryMediaItemsBatch: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaItemsBatch),
    summary: "批量查询媒体条目详情",
    request: {
      body: jsonBody(MediaItemsBatchBodySchema),
    },
    responses: {
      200: jsonContent(MediaItemsBatchResponseSchema, "批量媒体条目详情"),
      ...publicErrorResponses,
    },
  }),
  getMediaItem: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mediaItem),
    summary: "获取单条媒体详情",
    request: {
      params: MediaItemPathParamsSchema,
      query: MediaItemDetailQuerySchema,
    },
    responses: {
      200: jsonContent(MediaItemDetailResponseSchema, "单条媒体详情与元信息"),
      ...publicErrorResponses,
    },
  }),
  scanMediaLibrary: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaScan),
    summary: "扫描媒体库",
    responses: {
      200: jsonContent(MediaScanResponseSchema, "媒体库扫描结果"),
      ...publicErrorResponses,
    },
  }),
  discoverMediaFolders: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mediaDiscover),
    summary: "发现媒体目录",
    responses: {
      200: jsonContent(
        MediaDiscoverResponseSchema,
        "从全盘文件索引发现的媒体目录树"
      ),
      ...publicErrorResponses,
    },
  }),
  setMediaFavorites: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaFavoriteItems),
    summary: "设置媒体收藏状态",
    request: {
      body: jsonBody(SetMediaFavoritesBodySchema),
    },
    responses: {
      200: jsonContent(
        SetMediaFavoritesResponseSchema,
        "媒体条目收藏状态更新结果"
      ),
      ...publicErrorResponses,
    },
  }),
  setMediaTrashed: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaTrashItems),
    summary: "移入或移出媒体回收站",
    request: {
      body: jsonBody(SetMediaTrashedBodySchema),
    },
    responses: {
      200: jsonContent(
        SetMediaTrashedResponseSchema,
        "媒体条目回收标记更新结果"
      ),
      ...publicErrorResponses,
    },
  }),
  deleteMediaItems: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaDeleteItems),
    summary: "删除媒体条目",
    request: {
      body: jsonBody(DeleteMediaItemsBodySchema),
    },
    responses: {
      200: jsonContent(DeleteMediaItemsResponseSchema, "媒体条目删除结果"),
      ...publicErrorResponses,
    },
  }),
  deleteMediaDirectory: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaDeleteDirectory),
    summary: "删除媒体目录",
    request: {
      body: jsonBody(DeleteMediaDirectoryBodySchema),
    },
    responses: {
      200: jsonContent(
        DeleteMediaDirectoryResponseSchema,
        "媒体子目录删除结果"
      ),
      ...publicErrorResponses,
    },
  }),
  getMediaSettings: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mediaSettings),
    summary: "获取媒体库设置",
    responses: {
      200: jsonContent(MediaSettingsResponseSchema, "媒体库缩略图与样图设置"),
      ...publicErrorResponses,
    },
  }),
  updateMediaSettings: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.mediaSettings),
    summary: "更新媒体库设置",
    request: { body: jsonBody(UpdateMediaSettingsBodySchema) },
    responses: {
      200: jsonContent(MediaSettingsResponseSchema, "媒体库设置已更新"),
      ...publicErrorResponses,
    },
  }),
  listMediaThumbs: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mediaThumbs),
    summary: "获取缩略图缓存列表",
    responses: {
      200: jsonContent(MediaThumbCacheListResponseSchema, "缩略图缓存文件列表"),
      ...publicErrorResponses,
    },
  }),
  clearMediaThumbs: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.mediaThumbs),
    summary: "清空全部缩略图缓存",
    responses: {
      200: jsonContent(ClearMediaThumbsResponseSchema, "已清空全部缩略图缓存"),
      ...publicErrorResponses,
    },
  }),
  deleteMediaThumbFile: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.mediaThumbFile),
    summary: "删除单个缩略图缓存",
    request: { params: MediaThumbFileNameParamsSchema },
    responses: {
      200: jsonContent(ClearMediaThumbsResponseSchema, "已删除单个缩略图缓存"),
      ...publicErrorResponses,
    },
  }),
  startMediaThumbsPrewarm: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaThumbsPrewarm),
    summary: "启动缩略图预热",
    responses: {
      200: jsonContent(MediaThumbPrewarmStatusSchema, "已启动后台缩略图预热"),
      ...publicErrorResponses,
    },
  }),
  stopMediaThumbsPrewarm: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaThumbsPrewarmStop),
    summary: "停止缩略图预热",
    responses: {
      200: jsonContent(MediaThumbPrewarmStatusSchema, "已停止后台缩略图预热"),
      ...publicErrorResponses,
    },
  }),
  generateMediaVideoSamples: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaVideoSamples),
    summary: "生成视频样图",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(MediaVideoSamplesBodySchema),
    },
    responses: {
      200: jsonContent(MediaVideoSamplesResultSchema, "视频样图生成完成"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台视频样图生成任务"),
      ...publicErrorResponses,
    },
  }),
  listMediaSamples: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mediaSamples),
    summary: "获取视频样图列表",
    responses: {
      200: jsonContent(MediaSamplesListResponseSchema, "托管视频样图列表"),
      ...publicErrorResponses,
    },
  }),
  getMediaSamplesMap: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mediaSamplesMap),
    summary: "获取视频样图映射表",
    responses: {
      200: jsonContent(MediaSamplesMapResponseSchema, "视频路径与样图映射表"),
      ...publicErrorResponses,
    },
  }),
  relinkMediaSamples: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaSamplesRelink),
    summary: "重新关联视频样图",
    responses: {
      200: jsonContent(
        MediaSamplesRelinkResponseSchema,
        "重新关联移动或重命名后的视频样图"
      ),
      ...publicErrorResponses,
    },
  }),
  cleanupOrphanMediaSamples: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaSamplesCleanupOrphans),
    summary: "清理孤儿视频样图",
    responses: {
      200: jsonContent(MediaSamplesDeleteResponseSchema, "已清理孤儿视频样图"),
      ...publicErrorResponses,
    },
  }),
  clearMediaSamples: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.mediaSamples),
    summary: "清空全部视频样图",
    responses: {
      200: jsonContent(MediaSamplesDeleteResponseSchema, "已清空全部视频样图"),
      ...publicErrorResponses,
    },
  }),
  deleteMediaSampleGroup: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.mediaSample),
    summary: "删除视频样图分组",
    request: { params: MediaSampleFingerprintParamsSchema },
    responses: {
      200: jsonContent(
        MediaSamplesDeleteResponseSchema,
        "已删除单个视频的样图组"
      ),
      ...publicErrorResponses,
    },
  }),
  listMediaDedupRoots: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mediaDedupRoots),
    summary: "获取可查重的媒体与重要资料目录列表",
    responses: {
      200: jsonContent(MediaDedupRootsResponseSchema, "可查重目录列表"),
      ...publicErrorResponses,
    },
  }),
  getMediaDedupStatus: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mediaDedupStatus),
    summary: "获取媒体查重任务状态与结果",
    responses: {
      200: jsonContent(MediaDedupStatusResponseSchema, "媒体查重状态与结果"),
      ...publicErrorResponses,
    },
  }),
  startMediaDedupScan: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaDedupScan),
    summary: "启动后台媒体查重任务",
    request: { body: jsonBody(MediaDedupScanBodySchema) },
    responses: {
      202: jsonContent(MediaDedupStatusResponseSchema, "已启动后台媒体查重"),
      ...publicErrorResponses,
    },
  }),
  stopMediaDedupScan: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaDedupStop),
    summary: "停止后台媒体查重任务",
    responses: {
      200: jsonContent(MediaDedupStatusResponseSchema, "已请求停止查重"),
      ...publicErrorResponses,
    },
  }),
} as const
