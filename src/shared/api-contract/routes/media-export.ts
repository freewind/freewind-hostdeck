import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { createRoute, errorResponses, jsonBody, jsonContent } from "../openapi"
import { ActionResponseSchema } from "../schemas/common"
import {
  MediaExportConnectBodySchema,
  MediaExportConnectResponseSchema,
  MediaExportCreateEgoProfileBodySchema,
  MediaExportCreateEgoProfileResponseSchema,
  MediaExportDeleteDouyinQuerySchema,
  MediaExportDeleteSodaPlaylistsBodySchema,
  MediaExportDeleteSodaPlaylistsResponseSchema,
  MediaExportDouyinAddLinksBodySchema,
  MediaExportDouyinAddLinksResponseSchema,
  MediaExportDouyinBrowserCheckResponseSchema,
  MediaExportDouyinBrowserOpenResponseSchema,
  MediaExportDouyinBrowserStatusSchema,
  MediaExportDouyinExportBodySchema,
  MediaExportDouyinItemParamsSchema,
  MediaExportDouyinItemsQuerySchema,
  MediaExportDouyinItemsResponseSchema,
  MediaExportDouyinScanBodySchema,
  MediaExportJobIdParamsSchema,
  MediaExportJobSchema,
  MediaExportJobsResponseSchema,
  MediaExportSettingsSchema,
  MediaExportSodaExportBodySchema,
  MediaExportSodaPlaylistsResponseSchema,
  MediaExportSodaScanBodySchema,
  MediaExportSodaTracksQuerySchema,
  MediaExportSodaTracksResponseSchema,
  MediaExportStatusSchema,
  MediaExportSyncLocalResponseSchema,
  UpdateMediaExportSettingsBodySchema,
} from "../schemas/media-export"

const errors = errorResponses(400, 403, 404, 409, 500)

export const mediaExportRoutes = {
  getStatus: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mediaExportStatus),
    summary: "获取汽水抖音导出设备状态、设置、汇总与活动任务",
    responses: {
      200: jsonContent(MediaExportStatusSchema, "导出状态"),
      ...errors,
    },
  }),
  connectDevice: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaExportConnect),
    summary: "连接或重连指定无线 ADB 设备",
    request: { body: jsonBody(MediaExportConnectBodySchema) },
    responses: {
      200: jsonContent(MediaExportConnectResponseSchema, "连接结果"),
      ...errors,
    },
  }),
  updateSettings: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.mediaExportSettings),
    summary: "保存默认设备、输出目录、音质与静音设置",
    request: { body: jsonBody(UpdateMediaExportSettingsBodySchema) },
    responses: {
      200: jsonContent(MediaExportSettingsSchema, "已保存设置"),
      ...errors,
    },
  }),
  syncLocal: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaExportSyncLocal),
    summary: "扫描本地导出目录并同步已有文件状态",
    responses: {
      200: jsonContent(MediaExportSyncLocalResponseSchema, "同步统计"),
      ...errors,
    },
  }),
  listSodaPlaylists: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mediaExportSodaPlaylists),
    summary: "列出已扫描的汽水音乐歌单",
    responses: {
      200: jsonContent(MediaExportSodaPlaylistsResponseSchema, "歌单列表"),
      ...errors,
    },
  }),
  deleteSodaPlaylists: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaExportSodaPlaylistsDelete),
    summary: "删除指定的汽水音乐歌单记录（可选同时删除本地导出目录）",
    request: { body: jsonBody(MediaExportDeleteSodaPlaylistsBodySchema) },
    responses: {
      200: jsonContent(
        MediaExportDeleteSodaPlaylistsResponseSchema,
        "删除结果"
      ),
      ...errors,
    },
  }),
  listSodaTracks: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mediaExportSodaTracks),
    summary: "列出汽水音乐已采集曲目",
    request: { query: MediaExportSodaTracksQuerySchema },
    responses: {
      200: jsonContent(MediaExportSodaTracksResponseSchema, "曲目列表"),
      ...errors,
    },
  }),
  scanSoda: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaExportSodaScan),
    summary: "启动后台任务扫描手机汽水音乐歌单",
    request: { body: jsonBody(MediaExportSodaScanBodySchema) },
    responses: {
      202: jsonContent(MediaExportJobSchema, "已受理的扫描任务"),
      ...errors,
    },
  }),
  exportSoda: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaExportSodaExport),
    summary: "启动后台任务采集并导出勾选的汽水歌单或曲目",
    request: { body: jsonBody(MediaExportSodaExportBodySchema) },
    responses: {
      202: jsonContent(MediaExportJobSchema, "已受理的导出任务"),
      ...errors,
    },
  }),
  listDouyinItems: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mediaExportDouyinItems),
    summary: "列出已扫描的抖音收藏视频",
    request: { query: MediaExportDouyinItemsQuerySchema },
    responses: {
      200: jsonContent(MediaExportDouyinItemsResponseSchema, "视频列表"),
      ...errors,
    },
  }),
  getDouyinBrowserStatus: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mediaExportDouyinBrowser),
    summary: "获取 Ego Lite 浏览器状态、可用 Profile 与抖音任务空间信息",
    responses: {
      200: jsonContent(
        MediaExportDouyinBrowserStatusSchema,
        "Ego Lite 浏览器状态"
      ),
      ...errors,
    },
  }),
  createDouyinProfile: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaExportDouyinBrowserProfiles),
    summary: "在 Ego Lite 中增量新建一个隔离的专属 Profile 并自动绑定给抖音",
    request: { body: jsonBody(MediaExportCreateEgoProfileBodySchema) },
    responses: {
      201: jsonContent(
        MediaExportCreateEgoProfileResponseSchema,
        "已新建并绑定的 Profile"
      ),
      ...errors,
    },
  }),
  openDouyinBrowser: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaExportDouyinBrowserOpen),
    summary: "使用绑定的 Ego Lite Profile 打开抖音浏览器窗口（供登录或查看）",
    responses: {
      200: jsonContent(MediaExportDouyinBrowserOpenResponseSchema, "打开结果"),
      ...errors,
    },
  }),
  checkDouyinBrowser: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaExportDouyinBrowserCheck),
    summary: "检测绑定 Ego Lite Profile 的抖音登录态",
    responses: {
      200: jsonContent(
        MediaExportDouyinBrowserCheckResponseSchema,
        "登录态检测结果"
      ),
      ...errors,
    },
  }),
  scanDouyin: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaExportDouyinScan),
    summary: "启动后台任务通过 Ego Lite 浏览器扫描抖音收藏视频并入库",
    request: { body: jsonBody(MediaExportDouyinScanBodySchema) },
    responses: {
      202: jsonContent(MediaExportJobSchema, "已受理的扫描任务"),
      ...errors,
    },
  }),
  addDouyinLinks: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaExportDouyinAddLinks),
    summary: "粘贴分享链接直接解析并加入抖音导出清单",
    request: { body: jsonBody(MediaExportDouyinAddLinksBodySchema) },
    responses: {
      200: jsonContent(MediaExportDouyinAddLinksResponseSchema, "解析结果"),
      ...errors,
    },
  }),
  exportDouyin: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaExportDouyinExport),
    summary: "启动后台任务通过 Ego Lite 浏览器批量下载勾选的抖音视频",
    request: { body: jsonBody(MediaExportDouyinExportBodySchema) },
    responses: {
      202: jsonContent(MediaExportJobSchema, "已受理的导出任务"),
      ...errors,
    },
  }),
  deleteDouyinItem: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.mediaExportDouyinItem),
    summary: "删除抖音导出清单中的记录（可选同时删除本地文件）",
    request: {
      params: MediaExportDouyinItemParamsSchema,
      query: MediaExportDeleteDouyinQuerySchema,
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "删除结果"),
      ...errors,
    },
  }),
  listJobs: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mediaExportJobs),
    summary: "查询媒体导出任务列表与实时日志",
    responses: {
      200: jsonContent(MediaExportJobsResponseSchema, "任务列表"),
      ...errors,
    },
  }),
  cancelJob: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mediaExportJobCancel),
    summary: "取消正在执行的导出/扫描任务",
    request: { params: MediaExportJobIdParamsSchema },
    responses: {
      200: jsonContent(ActionResponseSchema, "取消指令已发送"),
      ...errors,
    },
  }),
} as const
