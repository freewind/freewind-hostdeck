import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  commonErrorResponses,
  createRoute,
  errorResponses,
  jsonBody,
  jsonContent,
} from "../openapi"
import {
  ActionResponseSchema,
  TaskAcceptedSchema,
  TaskRequestIdHeadersSchema,
} from "../schemas/common"
import {
  PiDaemonProcessDetailSchema,
  PiDaemonProcessListSchema,
  PiDaemonProcessParamsSchema,
  PiDaemonRpcBodySchema,
  PiDaemonRpcResultSchema,
  PiDaemonServiceActionSchema,
  PiDaemonStatusSchema,
} from "../schemas/pi-daemon"

export const piDaemonRoutes = {
  getPiDaemonStatus: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.piDaemonStatus),
    summary: "获取 Pi Daemon 状态",
    responses: {
      200: jsonContent(
        PiDaemonStatusSchema,
        "pi-daemon 可达性、健康状态与 launchd 服务状态"
      ),
      ...commonErrorResponses,
    },
  }),
  listPiDaemonProcesses: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.piDaemonProcesses),
    summary: "获取托管进程列表",
    responses: {
      200: jsonContent(PiDaemonProcessListSchema, "pi-daemon 托管的进程列表"),
      ...commonErrorResponses,
    },
  }),
  getPiDaemonProcess: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.piDaemonProcess),
    summary: "获取托管进程详情",
    request: { params: PiDaemonProcessParamsSchema },
    responses: {
      200: jsonContent(PiDaemonProcessDetailSchema, "托管进程详情与最近事件"),
      ...commonErrorResponses,
    },
  }),
  rpcPiDaemonProcess: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.piDaemonProcessRpc),
    summary: "调用托管进程 RPC",
    request: {
      params: PiDaemonProcessParamsSchema,
      body: jsonBody(PiDaemonRpcBodySchema),
    },
    responses: {
      200: jsonContent(
        PiDaemonRpcResultSchema,
        "按需读取的进程 RPC 结果（getState / getSessionStats）"
      ),
      ...commonErrorResponses,
    },
  }),
  abortPiDaemonProcess: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.piDaemonProcessAbort),
    summary: "中止托管进程",
    request: { params: PiDaemonProcessParamsSchema },
    responses: {
      200: jsonContent(ActionResponseSchema, "已向进程发送中止请求"),
      ...commonErrorResponses,
    },
  }),
  stopPiDaemonProcess: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.piDaemonProcess),
    summary: "停止托管进程",
    request: { params: PiDaemonProcessParamsSchema },
    responses: {
      200: jsonContent(ActionResponseSchema, "进程已停止或已不在托管列表"),
      ...commonErrorResponses,
    },
  }),
  controlPiDaemonService: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.piDaemonService),
    summary: "控制 Pi Daemon 服务",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(PiDaemonServiceActionSchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "pi-daemon 服务操作完成"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台任务"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
} as const
