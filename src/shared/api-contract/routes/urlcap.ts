import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { createRoute, errorResponses, jsonBody, jsonContent } from "../openapi"
import { ActionResponseSchema } from "../schemas/common"
import {
  UpdateUrlcapConfigBodySchema,
  UrlcapClearUrlsBodySchema,
  UrlcapClearUrlsResponseSchema,
  UrlcapConfigSchema,
  UrlcapDeleteDownloadQuerySchema,
  UrlcapDownloadsListResponseSchema,
  UrlcapDownloadUrlBodySchema,
  UrlcapDownloadUrlResponseSchema,
  UrlcapStatsQuerySchema,
  UrlcapStatsResponseSchema,
  UrlcapStatusSchema,
  UrlcapUpdateConfigResponseSchema,
  UrlcapUrlDetailSchema,
  UrlcapUrlIdParamsSchema,
  UrlcapUrlsQuerySchema,
  UrlcapUrlsResponseSchema,
} from "../schemas/urlcap"

const errors = errorResponses(400, 403, 404, 500)

export const urlcapRoutes = {
  getStatus: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.urlcapStatus),
    summary: "获取 URL 捕获服务、证书、nftables 与 HostDeck 可选主机状态",
    responses: {
      200: jsonContent(UrlcapStatusSchema, "URL 捕获状态"),
      ...errors,
    },
  }),
  getConfig: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.urlcapConfig),
    summary: "读取 URL 捕获配置",
    responses: {
      200: jsonContent(UrlcapConfigSchema, "URL 捕获配置"),
      ...errors,
    },
  }),
  updateConfig: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.urlcapConfig),
    summary: "保存 URL 捕获配置并原子应用 nftables 规则",
    request: { body: jsonBody(UpdateUrlcapConfigBodySchema) },
    responses: {
      200: jsonContent(UrlcapUpdateConfigResponseSchema, "已保存的配置"),
      ...errors,
    },
  }),
  getStats: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.urlcapStats),
    summary: "获取 URL 捕获统计概览",
    request: { query: UrlcapStatsQuerySchema },
    responses: {
      200: jsonContent(UrlcapStatsResponseSchema, "统计概览"),
      ...errors,
    },
  }),
  listUrls: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.urlcapUrls),
    summary: "分页查询捕获的 URL 记录",
    request: { query: UrlcapUrlsQuerySchema },
    responses: {
      200: jsonContent(UrlcapUrlsResponseSchema, "URL 列表"),
      ...errors,
    },
  }),
  getUrlDetail: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.urlcapUrlDetail),
    summary: "获取单条 URL 捕获记录的完整元数据与请求/响应头",
    request: { params: UrlcapUrlIdParamsSchema },
    responses: {
      200: jsonContent(UrlcapUrlDetailSchema, "URL 详情"),
      ...errors,
    },
  }),
  clearUrls: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.urlcapUrlsClear),
    summary: "清空或按天数清理 URL 记录",
    request: { body: jsonBody(UrlcapClearUrlsBodySchema) },
    responses: {
      200: jsonContent(UrlcapClearUrlsResponseSchema, "清理条数"),
      ...errors,
    },
  }),
  downloadUrl: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.urlcapUrlsDownload),
    summary: "通过本机 mihomo 代理下载指定 URL 到路由器磁盘",
    request: { body: jsonBody(UrlcapDownloadUrlBodySchema) },
    responses: {
      200: jsonContent(UrlcapDownloadUrlResponseSchema, "已保存文件信息"),
      ...errors,
    },
  }),
  listDownloads: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.urlcapDownloads),
    summary: "列出已下载的文件",
    responses: {
      200: jsonContent(UrlcapDownloadsListResponseSchema, "文件列表"),
      ...errors,
    },
  }),
  deleteDownload: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.urlcapDownloads),
    summary: "删除已下载文件",
    request: { query: UrlcapDeleteDownloadQuerySchema },
    responses: {
      200: jsonContent(ActionResponseSchema, "删除结果"),
      ...errors,
    },
  }),
} as const
