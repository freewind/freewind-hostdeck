import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  commonErrorResponses,
  createRoute,
  errorResponses,
  jsonBody,
  jsonContent,
} from "../openapi"
import {
  KillProcessesBodySchema,
  KillProcessesResponseSchema,
  TaskAcceptedSchema,
  TaskRequestIdHeadersSchema,
} from "../schemas/common"
import {
  DeleteSnapshotsQuerySchema,
  MergeSnapshotsBodySchema,
  SnapshotMutationResultSchema,
  SnapshotSaveResultSchema,
  TrafficGroupsQuerySchema,
  TrafficGroupsResponseSchema,
  TrafficSnapshotsResponseSchema,
  TrafficStatusSchema,
} from "../schemas/traffic"

const conflictError = errorResponses(409)

export const trafficRoutes = {
  getTrafficStatus: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.trafficStatus),
    responses: {
      200: jsonContent(TrafficStatusSchema, "流量状态"),
      ...commonErrorResponses,
    },
  }),
  listTrafficSnapshots: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.trafficSnapshots),
    responses: {
      200: jsonContent(TrafficSnapshotsResponseSchema, "流量快照列表"),
      ...commonErrorResponses,
    },
  }),
  listTrafficGroups: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.trafficGroups),
    request: { query: TrafficGroupsQuerySchema },
    responses: {
      200: jsonContent(TrafficGroupsResponseSchema, "流量进程明细"),
      ...commonErrorResponses,
    },
  }),
  // 保存、合并、删除都会重算增量链，因此共用一把域级锁，并且都是长任务。
  createTrafficSnapshot: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.trafficSnapshots),
    request: { headers: TaskRequestIdHeadersSchema },
    responses: {
      201: jsonContent(SnapshotSaveResultSchema, "已创建快照"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台任务"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  mergeTrafficSnapshots: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.trafficSnapshotsMerge),
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(MergeSnapshotsBodySchema),
    },
    responses: {
      200: jsonContent(SnapshotMutationResultSchema, "已合并快照"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台任务"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  deleteTrafficSnapshots: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.trafficSnapshots),
    request: {
      headers: TaskRequestIdHeadersSchema,
      query: DeleteSnapshotsQuerySchema,
    },
    responses: {
      200: jsonContent(SnapshotMutationResultSchema, "已删除快照"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台任务"),
      ...conflictError,
      ...commonErrorResponses,
    },
  }),
  killTrafficProcesses: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.trafficProcessesKill),
    request: { body: jsonBody(KillProcessesBodySchema) },
    responses: {
      200: jsonContent(KillProcessesResponseSchema, "结束进程结果"),
      ...commonErrorResponses,
    },
  }),
} as const
