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
  ServiceEnabledBodySchema,
  ServiceLogsQuerySchema,
  ServiceLogsResponseSchema,
  ServicesResponseSchema,
  ServiceTargetBodySchema,
  ServiceTargetQuerySchema,
} from "../schemas/system-services"

const taskResponses = {
  200: jsonContent(ActionResponseSchema, "操作完成"),
  202: jsonContent(TaskAcceptedSchema, "已受理后台任务"),
  ...errorResponses(409),
  ...commonErrorResponses,
} as const

export const systemServicesRoutes = {
  listSystemServices: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.systemServices),
    summary: "获取系统服务列表",
    responses: {
      200: jsonContent(ServicesResponseSchema, "系统服务列表"),
      ...commonErrorResponses,
    },
  }),
  getSystemServiceLogs: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.systemServicesLogs),
    summary: "获取服务日志",
    request: { query: ServiceLogsQuerySchema },
    responses: {
      200: jsonContent(ServiceLogsResponseSchema, "服务日志"),
      ...commonErrorResponses,
    },
  }),
  startSystemService: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.systemServicesRun),
    summary: "启动系统服务",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(ServiceTargetBodySchema),
    },
    responses: taskResponses,
  }),
  stopSystemService: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.systemServicesRun),
    summary: "停止系统服务",
    request: {
      headers: TaskRequestIdHeadersSchema,
      query: ServiceTargetQuerySchema,
    },
    responses: taskResponses,
  }),
  restartSystemService: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.systemServicesRestart),
    summary: "重启系统服务",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(ServiceTargetBodySchema),
    },
    responses: taskResponses,
  }),
  restartSelfSystemService: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.systemServicesRestartSelf),
    summary: "重启当前服务",
    responses: {
      200: jsonContent(ActionResponseSchema, "已触发重启当前服务"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  loadSystemService: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.systemServicesLoaded),
    summary: "加载系统服务",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(ServiceTargetBodySchema),
    },
    responses: taskResponses,
  }),
  uninstallSystemService: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.systemService),
    summary: "卸载系统服务",
    request: {
      headers: TaskRequestIdHeadersSchema,
      query: ServiceTargetQuerySchema,
    },
    responses: taskResponses,
  }),
  trashSystemService: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.systemServicesTrash),
    summary: "将系统服务移至废纸篓",
    request: {
      headers: TaskRequestIdHeadersSchema,
      query: ServiceTargetQuerySchema,
    },
    responses: taskResponses,
  }),
  setSystemServiceEnabled: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.systemService),
    summary: "设置系统服务启用状态",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(ServiceEnabledBodySchema),
    },
    responses: taskResponses,
  }),
  revealSystemService: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.systemServicesReveal),
    summary: "在访达中定位系统服务",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(ServiceTargetBodySchema),
    },
    responses: taskResponses,
  }),
} as const
