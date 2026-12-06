import { ApiPath, toContractPath } from "@shared/api-path"
import { ActionResponseSchema, ApiErrorSchema } from "../schemas/common"
import {
  CloseFlClashConnectionParamsSchema,
  FlClashConnectionsResponseSchema,
  FlClashGeoipSchema,
  FlClashGeositeSchema,
  FlClashMmdbSchema,
  FlClashProviderFileQuerySchema,
  FlClashProviderFileSchema,
  FlClashProvidersResponseSchema,
  FlClashProxiesResponseSchema,
  FlClashRoutingResponseSchema,
  FlClashRuleSetSchema,
  FlClashRuleSetSlugParamsSchema,
  FlClashRuleSetsResponseSchema,
  FlClashRuntimeConfigSchema,
  FlClashStatusSchema,
  ImportFlClashRuleSetBodySchema,
  ImportFlClashRuleSetResponseSchema,
  SelectFlClashProxyBodySchema,
  SetFlClashModeBodySchema,
  TestFlClashProxyDelayBodySchema,
  TestFlClashProxyDelayResponseSchema,
  UpsertFlClashRuleSetBodySchema,
} from "../schemas/flclash"

const readErrors = {
  500: ApiErrorSchema,
} as const

const mutationErrors = {
  400: ApiErrorSchema,
  401: ApiErrorSchema,
  403: ApiErrorSchema,
  404: ApiErrorSchema,
  409: ApiErrorSchema,
  429: ApiErrorSchema,
  500: ApiErrorSchema,
} as const

export const flclashRoutes = {
  getFlClashStatus: {
    method: "GET",
    path: toContractPath(ApiPath.flclashStatus),
    responses: { 200: FlClashStatusSchema, ...readErrors },
  },
  setFlClashMode: {
    method: "PATCH",
    path: toContractPath(ApiPath.flclashMode),
    body: SetFlClashModeBodySchema,
    responses: { 200: ActionResponseSchema, ...mutationErrors },
  },
  getFlClashProxies: {
    method: "GET",
    path: toContractPath(ApiPath.flclashProxies),
    responses: { 200: FlClashProxiesResponseSchema, ...readErrors },
  },
  selectFlClashProxy: {
    method: "PUT",
    path: toContractPath(ApiPath.flclashProxySelect),
    body: SelectFlClashProxyBodySchema,
    responses: { 200: ActionResponseSchema, ...mutationErrors },
  },
  testFlClashProxyDelay: {
    method: "POST",
    path: toContractPath(ApiPath.flclashProxyDelay),
    body: TestFlClashProxyDelayBodySchema,
    responses: { 200: TestFlClashProxyDelayResponseSchema, ...mutationErrors },
  },
  getFlClashConnections: {
    method: "GET",
    path: toContractPath(ApiPath.flclashConnections),
    responses: { 200: FlClashConnectionsResponseSchema, ...readErrors },
  },
  closeFlClashConnection: {
    method: "DELETE",
    path: toContractPath(ApiPath.flclashConnection),
    pathParams: CloseFlClashConnectionParamsSchema,
    body: null,
    responses: { 200: ActionResponseSchema, ...mutationErrors },
  },
  closeAllFlClashConnections: {
    method: "DELETE",
    path: toContractPath(ApiPath.flclashConnections),
    body: null,
    responses: { 200: ActionResponseSchema, ...mutationErrors },
  },
  getFlClashProviders: {
    method: "GET",
    path: toContractPath(ApiPath.flclashProviders),
    responses: {
      200: FlClashProvidersResponseSchema,
      404: ApiErrorSchema,
      ...readErrors,
    },
  },
  getFlClashProviderFile: {
    method: "GET",
    path: toContractPath(ApiPath.flclashProviderFile),
    query: FlClashProviderFileQuerySchema,
    responses: {
      200: FlClashProviderFileSchema,
      400: ApiErrorSchema,
      404: ApiErrorSchema,
      ...readErrors,
    },
  },
  getFlClashRouting: {
    method: "GET",
    path: toContractPath(ApiPath.flclashRouting),
    responses: {
      200: FlClashRoutingResponseSchema,
      404: ApiErrorSchema,
      ...readErrors,
    },
  },
  getFlClashRuntimeConfig: {
    method: "GET",
    path: toContractPath(ApiPath.flclashRuntimeConfig),
    responses: {
      200: FlClashRuntimeConfigSchema,
      404: ApiErrorSchema,
      ...readErrors,
    },
  },
  getFlClashRuleSets: {
    method: "GET",
    path: toContractPath(ApiPath.flclashRuleSets),
    responses: { 200: FlClashRuleSetsResponseSchema, ...readErrors },
  },
  upsertFlClashRuleSet: {
    method: "PUT",
    path: toContractPath(ApiPath.flclashRuleSet),
    pathParams: FlClashRuleSetSlugParamsSchema,
    body: UpsertFlClashRuleSetBodySchema,
    responses: { 200: FlClashRuleSetSchema, ...mutationErrors },
  },
  deleteFlClashRuleSet: {
    method: "DELETE",
    path: toContractPath(ApiPath.flclashRuleSet),
    pathParams: FlClashRuleSetSlugParamsSchema,
    body: null,
    responses: { 200: ActionResponseSchema, ...mutationErrors },
  },
  importFlClashRuleSet: {
    method: "POST",
    path: toContractPath(ApiPath.flclashRuleSetImport),
    body: ImportFlClashRuleSetBodySchema,
    responses: { 200: ImportFlClashRuleSetResponseSchema, ...mutationErrors },
  },
  getFlClashGeosite: {
    method: "GET",
    path: toContractPath(ApiPath.flclashGeosite),
    responses: {
      200: FlClashGeositeSchema,
      404: ApiErrorSchema,
      ...readErrors,
    },
  },
  getFlClashGeoip: {
    method: "GET",
    path: toContractPath(ApiPath.flclashGeoip),
    responses: {
      200: FlClashGeoipSchema,
      404: ApiErrorSchema,
      ...readErrors,
    },
  },
  getFlClashGeoipDb: {
    method: "GET",
    path: toContractPath(ApiPath.flclashGeoipDb),
    responses: {
      200: FlClashMmdbSchema,
      404: ApiErrorSchema,
      ...readErrors,
    },
  },
  getFlClashAsn: {
    method: "GET",
    path: toContractPath(ApiPath.flclashAsn),
    responses: {
      200: FlClashMmdbSchema,
      404: ApiErrorSchema,
      ...readErrors,
    },
  },
} as const
