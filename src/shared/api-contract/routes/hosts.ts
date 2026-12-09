import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { createRoute, errorResponses, jsonBody, jsonContent } from "../openapi"
import { ActionResponseSchema } from "../schemas/common"
import {
  CreateHostBodySchema,
  HostBeaconResponseSchema,
  HostIdentityResponseSchema,
  HostIdPathParamsSchema,
  HostsDiscoverResponseSchema,
  HostsOverviewResponseSchema,
  HostTestResultSchema,
  LocalHostInfoSchema,
  RemoteHostSummarySchema,
  TestHostBodySchema,
  UpdateHostBodySchema,
  UpdateLocalHostBodySchema,
} from "../schemas/hosts"

const hostErrors = errorResponses(400, 404, 409, 500)
const internalError = errorResponses(500)

export const hostsRoutes = {
  listHosts: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.hosts),
    responses: {
      200: jsonContent(HostsOverviewResponseSchema, "主机概览"),
      ...internalError,
    },
  }),
  updateLocalHost: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.hostsLocal),
    request: { body: jsonBody(UpdateLocalHostBodySchema) },
    responses: {
      200: jsonContent(LocalHostInfoSchema, "本机信息"),
      ...hostErrors,
    },
  }),
  discoverHosts: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.hostsDiscover),
    responses: {
      200: jsonContent(HostsDiscoverResponseSchema, "局域网扫描结果"),
      ...internalError,
    },
  }),
  getHostBeacon: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.hostsBeacon),
    responses: {
      200: jsonContent(HostBeaconResponseSchema, "免鉴权信标"),
      ...internalError,
    },
  }),
  getHostSelf: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.hostsSelf),
    responses: {
      200: jsonContent(HostIdentityResponseSchema, "本机身份"),
      ...internalError,
    },
  }),
  createHost: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.hosts),
    request: { body: jsonBody(CreateHostBodySchema) },
    responses: {
      201: jsonContent(RemoteHostSummarySchema, "已创建远程主机"),
      ...hostErrors,
    },
  }),
  updateHost: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.host),
    request: {
      params: HostIdPathParamsSchema,
      body: jsonBody(UpdateHostBodySchema),
    },
    responses: {
      200: jsonContent(RemoteHostSummarySchema, "已更新远程主机"),
      ...hostErrors,
    },
  }),
  deleteHost: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.host),
    request: { params: HostIdPathParamsSchema },
    responses: {
      200: jsonContent(ActionResponseSchema, "已删除远程主机"),
      ...hostErrors,
    },
  }),
  testHostConnection: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.hostsTest),
    request: { body: jsonBody(TestHostBodySchema) },
    responses: {
      200: jsonContent(HostTestResultSchema, "连通性探测结果"),
      ...hostErrors,
    },
  }),
} as const
