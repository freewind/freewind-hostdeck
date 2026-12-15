import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  commonErrorResponses,
  createRoute,
  errorResponses,
  jsonBody,
  jsonContent,
} from "../openapi"
import {
  MihomoTrafficFiltersQuerySchema,
  MihomoTrafficFiltersResponseSchema,
  MihomoTrafficHealthSchema,
  MihomoTrafficOverviewSchema,
  MihomoTrafficQuerySchema,
  MihomoTrafficRecordsResponseSchema,
  MihomoTrafficSettingsSchema,
  MihomoTrafficStatusSchema,
  MihomoTrafficTargetDetailQuerySchema,
  MihomoTrafficTargetDetailResponseSchema,
  MihomoTrafficTargetsResponseSchema,
  PurgeMihomoTrafficBodySchema,
  PurgeMihomoTrafficResponseSchema,
  UpdateMihomoTrafficServiceUrlBodySchema,
  UpdateMihomoTrafficSettingsBodySchema,
} from "../schemas/mihomo-traffic"

const readErrors = errorResponses(400, 500)

export const mihomoTrafficRoutes = {
  getMihomoTrafficStatus: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mihomoTrafficStatus),
    responses: {
      200: jsonContent(MihomoTrafficStatusSchema, "Mihomo 流量分析服务状态"),
      ...errorResponses(500),
    },
  }),
  updateMihomoTrafficServiceUrl: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.mihomoTrafficServiceUrl),
    request: { body: jsonBody(UpdateMihomoTrafficServiceUrlBodySchema) },
    responses: {
      200: jsonContent(MihomoTrafficStatusSchema, "已更新服务地址"),
      ...commonErrorResponses,
    },
  }),
  getMihomoTrafficOverview: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mihomoTrafficOverview),
    request: { query: MihomoTrafficQuerySchema },
    responses: {
      200: jsonContent(MihomoTrafficOverviewSchema, "流量总览与趋势"),
      ...readErrors,
    },
  }),
  getMihomoTrafficTargets: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mihomoTrafficTargets),
    request: { query: MihomoTrafficQuerySchema },
    responses: {
      200: jsonContent(MihomoTrafficTargetsResponseSchema, "按目标地址汇总"),
      ...readErrors,
    },
  }),
  getMihomoTrafficTargetDetail: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mihomoTrafficTargetDetail),
    request: { query: MihomoTrafficTargetDetailQuerySchema },
    responses: {
      200: jsonContent(MihomoTrafficTargetDetailResponseSchema, "目标地址明细"),
      ...readErrors,
    },
  }),
  getMihomoTrafficRecords: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mihomoTrafficRecords),
    request: { query: MihomoTrafficQuerySchema },
    responses: {
      200: jsonContent(MihomoTrafficRecordsResponseSchema, "小时级流量流水"),
      ...readErrors,
    },
  }),
  getMihomoTrafficFilters: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mihomoTrafficFilters),
    request: { query: MihomoTrafficFiltersQuerySchema },
    responses: {
      200: jsonContent(MihomoTrafficFiltersResponseSchema, "可用筛选选项"),
      ...readErrors,
    },
  }),
  updateMihomoTrafficSettings: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.mihomoTrafficSettings),
    request: { body: jsonBody(UpdateMihomoTrafficSettingsBodySchema) },
    responses: {
      200: jsonContent(MihomoTrafficSettingsSchema, "已更新采集配置"),
      ...commonErrorResponses,
    },
  }),
  flushMihomoTraffic: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mihomoTrafficFlush),
    responses: {
      200: jsonContent(MihomoTrafficHealthSchema, "已将内存增量刷盘"),
      ...commonErrorResponses,
    },
  }),
  purgeMihomoTraffic: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mihomoTrafficPurge),
    request: { body: jsonBody(PurgeMihomoTrafficBodySchema) },
    responses: {
      200: jsonContent(PurgeMihomoTrafficResponseSchema, "已清理历史流量数据"),
      ...commonErrorResponses,
    },
  }),
} as const
