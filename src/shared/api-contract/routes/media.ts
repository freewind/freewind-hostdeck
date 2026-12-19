import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  createRoute,
  jsonBody,
  jsonContent,
  publicErrorResponses,
} from "../openapi"
import { ActionResponseSchema } from "../schemas/common"
import {
  AddMediaFolderBodySchema,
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
  MediaScanResponseSchema,
  MediaTrashResponseSchema,
  SetMediaFavoritesBodySchema,
  SetMediaFavoritesResponseSchema,
  SetMediaTrashedBodySchema,
  SetMediaTrashedResponseSchema,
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
} as const
