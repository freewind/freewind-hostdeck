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
    responses: {
      200: jsonContent(MediaLibraryResponseSchema, "媒体库内容"),
      ...publicErrorResponses,
    },
  }),
  getMediaTrash: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mediaTrash),
    responses: {
      200: jsonContent(MediaTrashResponseSchema, "媒体回收站内容"),
      ...publicErrorResponses,
    },
  }),
  getMediaCapabilities: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mediaCapabilities),
    responses: {
      200: jsonContent(MediaCapabilitiesResponseSchema, "媒体服务能力与状态"),
      ...publicErrorResponses,
    },
  }),
  getMediaSettings: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mediaSettings),
    responses: {
      200: jsonContent(
        MediaSettingsResponseSchema,
        "媒体库设置与缩略图缓存统计"
      ),
      ...publicErrorResponses,
    },
  }),
  updateMediaSettings: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.mediaSettings),
    request: {
      body: jsonBody(UpdateMediaSettingsBodySchema),
    },
    responses: {
      200: jsonContent(MediaSettingsResponseSchema, "已更新媒体库设置"),
      ...publicErrorResponses,
    },
  }),
  listMediaThumbs: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mediaThumbs),
    responses: {
      200: jsonContent(MediaThumbCacheListResponseSchema, "缩略图缓存文件列表"),
      ...publicErrorResponses,
    },
  }),
  clearMediaThumbs: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.mediaThumbs),
    responses: {
      200: jsonContent(ClearMediaThumbsResponseSchema, "已清理缩略图缓存"),
      ...publicErrorResponses,
    },
  }),
  deleteMediaThumbFile: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.mediaThumbFile),
    request: { params: MediaThumbFileNameParamsSchema },
    responses: {
      200: jsonContent(ClearMediaThumbsResponseSchema, "已删除单个缩略图缓存"),
      ...publicErrorResponses,
    },
  }),
  startMediaThumbsPrewarm: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaThumbsPrewarm),
    responses: {
      200: jsonContent(MediaThumbPrewarmStatusSchema, "已启动后台缩略图预热"),
      ...publicErrorResponses,
    },
  }),
  stopMediaThumbsPrewarm: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaThumbsPrewarmStop),
    responses: {
      200: jsonContent(MediaThumbPrewarmStatusSchema, "已停止后台缩略图预热"),
      ...publicErrorResponses,
    },
  }),
  listMediaFolders: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mediaFolders),
    responses: {
      200: jsonContent(MediaFoldersResponseSchema, "已授权媒体根目录列表"),
      ...publicErrorResponses,
    },
  }),
  addMediaFolder: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaFolders),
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
    request: { params: MediaFolderPathParamsSchema },
    responses: {
      200: jsonContent(ActionResponseSchema, "已移除媒体目录"),
      ...publicErrorResponses,
    },
  }),
  listMediaDirectories: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mediaDirectories),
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
    responses: {
      200: jsonContent(MediaScanResponseSchema, "媒体库扫描结果"),
      ...publicErrorResponses,
    },
  }),
  discoverMediaFolders: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mediaDiscover),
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
  generateMediaVideoSamples: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaVideoSamples),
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
    responses: {
      200: jsonContent(MediaSamplesListResponseSchema, "托管视频样图列表"),
      ...publicErrorResponses,
    },
  }),
  getMediaSamplesMap: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mediaSamplesMap),
    responses: {
      200: jsonContent(MediaSamplesMapResponseSchema, "视频路径与样图映射表"),
      ...publicErrorResponses,
    },
  }),
  relinkMediaSamples: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaSamplesRelink),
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
    responses: {
      200: jsonContent(MediaSamplesDeleteResponseSchema, "已清理孤儿视频样图"),
      ...publicErrorResponses,
    },
  }),
  clearMediaSamples: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.mediaSamples),
    responses: {
      200: jsonContent(MediaSamplesDeleteResponseSchema, "已清空全部视频样图"),
      ...publicErrorResponses,
    },
  }),
  deleteMediaSampleGroup: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.mediaSample),
    request: { params: MediaSampleFingerprintParamsSchema },
    responses: {
      200: jsonContent(
        MediaSamplesDeleteResponseSchema,
        "已删除单个视频的样图组"
      ),
      ...publicErrorResponses,
    },
  }),
} as const
