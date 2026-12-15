import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  createRoute,
  errorResponses,
  fullErrorResponses,
  jsonBody,
  jsonContent,
} from "../openapi"
import { ActionResponseSchema } from "../schemas/common"
import {
  CloseFlClashConnectionParamsSchema,
  FlClashBuilderImportResponseSchema,
  FlClashBuilderOverviewSchema,
  FlClashConnectionsResponseSchema,
  FlClashGeoipSchema,
  FlClashGeositeSchema,
  FlClashLanSubscriptionSchema,
  FlClashMmdbSchema,
  FlClashProfileApplyResponseSchema,
  FlClashProfileIdParamsSchema,
  FlClashProfilePreviewSchema,
  FlClashProfileSchema,
  FlClashProviderFileQuerySchema,
  FlClashProviderFileSchema,
  FlClashProvidersResponseSchema,
  FlClashProxiesResponseSchema,
  FlClashProxyGroupNameQuerySchema,
  FlClashProxyGroupSchema,
  FlClashRoutingResponseSchema,
  FlClashRuleSetSchema,
  FlClashRuleSetSlugParamsSchema,
  FlClashRuleSetsResponseSchema,
  FlClashRuntimeConfigSchema,
  FlClashStatusSchema,
  FlClashSubscriptionIdQuerySchema,
  FlClashSubscriptionSchema,
  ImportFlClashRuleSetBodySchema,
  ImportFlClashRuleSetResponseSchema,
  SelectFlClashProxyBodySchema,
  SetFlClashModeBodySchema,
  TestFlClashProxyDelayBodySchema,
  TestFlClashProxyDelayResponseSchema,
  UnpinFlClashProxyBodySchema,
  UpdateFlClashLanSubscriptionBodySchema,
  UpdateFlClashProvidersBodySchema,
  UpdateFlClashProvidersResponseSchema,
  UpsertFlClashProfileBodySchema,
  UpsertFlClashProxyGroupBodySchema,
  UpsertFlClashRuleSetBodySchema,
  UpsertFlClashSubscriptionBodySchema,
} from "../schemas/flclash"

const readErrors = errorResponses(500)
const notFoundAndInternal = errorResponses(404, 500)

export const flclashRoutes = {
  getFlClashStatus: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.flclashStatus),
    responses: {
      200: jsonContent(FlClashStatusSchema, "FlClash 状态"),
      ...readErrors,
    },
  }),
  setFlClashMode: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.flclashMode),
    request: { body: jsonBody(SetFlClashModeBodySchema) },
    responses: {
      200: jsonContent(ActionResponseSchema, "已切换模式"),
      ...fullErrorResponses,
    },
  }),
  getFlClashProxies: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.flclashProxies),
    responses: {
      200: jsonContent(FlClashProxiesResponseSchema, "代理组与节点"),
      ...readErrors,
    },
  }),
  selectFlClashProxy: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.flclashProxySelect),
    request: { body: jsonBody(SelectFlClashProxyBodySchema) },
    responses: {
      200: jsonContent(ActionResponseSchema, "已切换或固定节点"),
      ...fullErrorResponses,
    },
  }),
  unpinFlClashProxy: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.flclashProxyUnpin),
    request: { body: jsonBody(UnpinFlClashProxyBodySchema) },
    responses: {
      200: jsonContent(ActionResponseSchema, "已取消固定节点"),
      ...fullErrorResponses,
    },
  }),
  testFlClashProxyDelay: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.flclashProxyDelay),
    request: { body: jsonBody(TestFlClashProxyDelayBodySchema) },
    responses: {
      200: jsonContent(TestFlClashProxyDelayResponseSchema, "延迟测试结果"),
      ...fullErrorResponses,
    },
  }),
  getFlClashConnections: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.flclashConnections),
    responses: {
      200: jsonContent(FlClashConnectionsResponseSchema, "活动连接"),
      ...readErrors,
    },
  }),
  closeFlClashConnection: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.flclashConnection),
    request: { params: CloseFlClashConnectionParamsSchema },
    responses: {
      200: jsonContent(ActionResponseSchema, "已关闭连接"),
      ...fullErrorResponses,
    },
  }),
  closeAllFlClashConnections: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.flclashConnections),
    responses: {
      200: jsonContent(ActionResponseSchema, "已关闭全部连接"),
      ...fullErrorResponses,
    },
  }),
  getFlClashProviders: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.flclashProviders),
    responses: {
      200: jsonContent(FlClashProvidersResponseSchema, "订阅源列表"),
      ...notFoundAndInternal,
    },
  }),
  updateFlClashProviders: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.flclashProvidersUpdate),
    request: { body: jsonBody(UpdateFlClashProvidersBodySchema) },
    responses: {
      200: jsonContent(UpdateFlClashProvidersResponseSchema, "订阅源更新结果"),
      ...fullErrorResponses,
    },
  }),
  getFlClashProviderFile: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.flclashProviderFile),
    request: { query: FlClashProviderFileQuerySchema },
    responses: {
      200: jsonContent(FlClashProviderFileSchema, "订阅源配置原文"),
      ...errorResponses(400, 404, 500),
    },
  }),
  getFlClashRouting: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.flclashRouting),
    responses: {
      200: jsonContent(FlClashRoutingResponseSchema, "运行时分流规则"),
      ...notFoundAndInternal,
    },
  }),
  getFlClashRuntimeConfig: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.flclashRuntimeConfig),
    responses: {
      200: jsonContent(FlClashRuntimeConfigSchema, "脱敏运行时配置"),
      ...notFoundAndInternal,
    },
  }),
  getFlClashRuleSets: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.flclashRuleSets),
    responses: {
      200: jsonContent(FlClashRuleSetsResponseSchema, "可复用规则集"),
      ...readErrors,
    },
  }),
  upsertFlClashRuleSet: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.flclashRuleSet),
    request: {
      params: FlClashRuleSetSlugParamsSchema,
      body: jsonBody(UpsertFlClashRuleSetBodySchema),
    },
    responses: {
      200: jsonContent(FlClashRuleSetSchema, "已保存规则集"),
      ...fullErrorResponses,
    },
  }),
  deleteFlClashRuleSet: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.flclashRuleSet),
    request: { params: FlClashRuleSetSlugParamsSchema },
    responses: {
      200: jsonContent(ActionResponseSchema, "已删除规则集"),
      ...fullErrorResponses,
    },
  }),
  importFlClashRuleSet: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.flclashRuleSetImport),
    request: { body: jsonBody(ImportFlClashRuleSetBodySchema) },
    responses: {
      200: jsonContent(ImportFlClashRuleSetResponseSchema, "导入规则集结果"),
      ...fullErrorResponses,
    },
  }),
  getFlClashGeosite: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.flclashGeosite),
    responses: {
      200: jsonContent(FlClashGeositeSchema, "GeoSite 分类"),
      ...notFoundAndInternal,
    },
  }),
  getFlClashGeoip: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.flclashGeoip),
    responses: {
      200: jsonContent(FlClashGeoipSchema, "GeoIP 网段"),
      ...notFoundAndInternal,
    },
  }),
  getFlClashGeoipDb: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.flclashGeoipDb),
    responses: {
      200: jsonContent(FlClashMmdbSchema, "GeoIP MMDB 统计"),
      ...notFoundAndInternal,
    },
  }),
  getFlClashAsn: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.flclashAsn),
    responses: {
      200: jsonContent(FlClashMmdbSchema, "ASN MMDB 统计"),
      ...notFoundAndInternal,
    },
  }),
  getFlClashLanSubscription: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.flclashLanSubscription),
    responses: {
      200: jsonContent(
        FlClashLanSubscriptionSchema,
        "局域网统一出口订阅链接状态"
      ),
      ...readErrors,
    },
  }),
  updateFlClashLanSubscription: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.flclashLanSubscription),
    request: { body: jsonBody(UpdateFlClashLanSubscriptionBodySchema) },
    responses: {
      200: jsonContent(
        FlClashLanSubscriptionSchema,
        "已更新局域网统一出口订阅状态"
      ),
      ...fullErrorResponses,
    },
  }),
  getFlClashBuilder: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.flclashBuilder),
    responses: {
      200: jsonContent(FlClashBuilderOverviewSchema, "配置组装积木与方案总览"),
      ...readErrors,
    },
  }),
  importFlClashBuilderRuntime: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.flclashBuilderImportRuntime),
    responses: {
      200: jsonContent(
        FlClashBuilderImportResponseSchema,
        "从运行配置导入积木与默认方案"
      ),
      ...fullErrorResponses,
    },
  }),
  upsertFlClashSubscription: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.flclashSubscriptions),
    request: { body: jsonBody(UpsertFlClashSubscriptionBodySchema) },
    responses: {
      200: jsonContent(FlClashSubscriptionSchema, "已保存托管订阅源"),
      ...fullErrorResponses,
    },
  }),
  deleteFlClashSubscription: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.flclashSubscriptions),
    request: { query: FlClashSubscriptionIdQuerySchema },
    responses: {
      200: jsonContent(ActionResponseSchema, "已删除托管订阅源"),
      ...fullErrorResponses,
    },
  }),
  upsertFlClashProxyGroup: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.flclashProxyGroups),
    request: { body: jsonBody(UpsertFlClashProxyGroupBodySchema) },
    responses: {
      200: jsonContent(FlClashProxyGroupSchema, "已保存自定义代理组"),
      ...fullErrorResponses,
    },
  }),
  deleteFlClashProxyGroup: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.flclashProxyGroups),
    request: { query: FlClashProxyGroupNameQuerySchema },
    responses: {
      200: jsonContent(ActionResponseSchema, "已删除自定义代理组"),
      ...fullErrorResponses,
    },
  }),
  upsertFlClashProfile: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.flclashProfile),
    request: {
      params: FlClashProfileIdParamsSchema,
      body: jsonBody(UpsertFlClashProfileBodySchema),
    },
    responses: {
      200: jsonContent(FlClashProfileSchema, "已保存组装方案"),
      ...fullErrorResponses,
    },
  }),
  deleteFlClashProfile: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.flclashProfile),
    request: { params: FlClashProfileIdParamsSchema },
    responses: {
      200: jsonContent(ActionResponseSchema, "已删除组装方案"),
      ...fullErrorResponses,
    },
  }),
  previewFlClashProfile: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.flclashProfilePreview),
    request: { params: FlClashProfileIdParamsSchema },
    responses: {
      200: jsonContent(FlClashProfilePreviewSchema, "组装方案配置预览"),
      ...fullErrorResponses,
    },
  }),
  applyFlClashProfile: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.flclashProfileApply),
    request: { params: FlClashProfileIdParamsSchema },
    responses: {
      200: jsonContent(FlClashProfileApplyResponseSchema, "方案应用结果"),
      ...fullErrorResponses,
    },
  }),
} as const
