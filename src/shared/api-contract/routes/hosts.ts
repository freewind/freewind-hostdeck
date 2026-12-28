import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { createRoute, errorResponses, jsonBody, jsonContent } from "../openapi"
import { ActionResponseSchema } from "../schemas/common"
import {
  CreateHostBodySchema,
  HostBeaconResponseSchema,
  HostIdentityResponseSchema,
  HostIdPathParamsSchema,
  HostSyncSnapshotSchema,
  HostsDiscoverResponseSchema,
  HostsOverviewResponseSchema,
  HostsStatusResponseSchema,
  HostTestResultSchema,
  LocalHostInfoSchema,
  PutHostSyncBodySchema,
  PutHostSyncResponseSchema,
  RemoteHostSummarySchema,
  TestHostBodySchema,
  UpdateHostBodySchema,
  UpdateHostOrderBodySchema,
  UpdateHostOrderResponseSchema,
  UpdateLocalHostBodySchema,
} from "../schemas/hosts"

const hostErrors = errorResponses(400, 404, 409, 500)
const internalError = errorResponses(500)

export const hostsRoutes = {
  listHosts: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.hosts),
    summary: "获取主机概览",
    responses: {
      200: jsonContent(HostsOverviewResponseSchema, "主机概览"),
      ...internalError,
    },
  }),
  getHostsStatus: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.hostsStatus),
    summary: "轻量探测各启用远程主机在线状态",
    responses: {
      200: jsonContent(HostsStatusResponseSchema, "远程主机在线状态"),
      ...internalError,
    },
  }),
  updateLocalHost: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.hostsLocal),
    summary: "更新本机信息",
    request: { body: jsonBody(UpdateLocalHostBodySchema) },
    responses: {
      200: jsonContent(LocalHostInfoSchema, "本机信息"),
      ...hostErrors,
    },
  }),
  updateHostOrder: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.hostsOrder),
    summary: "保存主机顺序并同步到各启用主机",
    request: { body: jsonBody(UpdateHostOrderBodySchema) },
    responses: {
      200: jsonContent(UpdateHostOrderResponseSchema, "同步结果"),
      ...hostErrors,
    },
  }),
  getHostSync: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.hostsSync),
    summary: "获取主机配置同步快照",
    responses: {
      200: jsonContent(HostSyncSnapshotSchema, "同步快照"),
      ...internalError,
    },
  }),
  putHostSync: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.hostsSync),
    summary: "接收并按 digest 乐观锁应用主机配置同步快照",
    request: { body: jsonBody(PutHostSyncBodySchema) },
    responses: {
      200: jsonContent(PutHostSyncResponseSchema, "同步应用结果"),
      ...hostErrors,
    },
  }),
  discoverHosts: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.hostsDiscover),
    summary: "扫描局域网主机",
    responses: {
      200: jsonContent(HostsDiscoverResponseSchema, "局域网扫描结果"),
      ...internalError,
    },
  }),
  getHostBeacon: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.hostsBeacon),
    summary: "获取免鉴权信标",
    responses: {
      200: jsonContent(HostBeaconResponseSchema, "免鉴权信标"),
      ...internalError,
    },
  }),
  getHostSelf: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.hostsSelf),
    summary: "获取本机身份",
    responses: {
      200: jsonContent(HostIdentityResponseSchema, "本机身份"),
      ...internalError,
    },
  }),
  createHost: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.hosts),
    summary: "创建远程主机",
    request: { body: jsonBody(CreateHostBodySchema) },
    responses: {
      201: jsonContent(RemoteHostSummarySchema, "已创建远程主机"),
      ...hostErrors,
    },
  }),
  updateHost: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.host),
    summary: "更新远程主机",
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
    summary: "删除远程主机",
    request: { params: HostIdPathParamsSchema },
    responses: {
      200: jsonContent(ActionResponseSchema, "已删除远程主机"),
      ...hostErrors,
    },
  }),
  testHostConnection: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.hostsTest),
    summary: "探测主机连通性",
    request: { body: jsonBody(TestHostBodySchema) },
    responses: {
      200: jsonContent(HostTestResultSchema, "连通性探测结果"),
      ...hostErrors,
    },
  }),
} as const
