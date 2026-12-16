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
    responses: {
      200: jsonContent(ServicesResponseSchema, "系统服务列表"),
      ...commonErrorResponses,
    },
  }),
  getSystemServiceLogs: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.systemServicesLogs),
    request: { query: ServiceLogsQuerySchema },
    responses: {
      200: jsonContent(ServiceLogsResponseSchema, "服务日志"),
      ...commonErrorResponses,
    },
  }),
  startSystemService: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.systemServicesRun),
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(ServiceTargetBodySchema),
    },
    responses: taskResponses,
  }),
  stopSystemService: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.systemServicesRun),
    request: {
      headers: TaskRequestIdHeadersSchema,
      query: ServiceTargetQuerySchema,
    },
    responses: taskResponses,
  }),
  restartSystemService: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.systemServicesRestart),
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(ServiceTargetBodySchema),
    },
    responses: taskResponses,
  }),
  restartSelfSystemService: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.systemServicesRestartSelf),
    responses: {
      200: jsonContent(ActionResponseSchema, "已触发重启当前服务"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  loadSystemService: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.systemServicesLoaded),
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(ServiceTargetBodySchema),
    },
    responses: taskResponses,
  }),
  uninstallSystemService: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.systemService),
    request: {
      headers: TaskRequestIdHeadersSchema,
      query: ServiceTargetQuerySchema,
    },
    responses: taskResponses,
  }),
  trashSystemService: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.systemServicesTrash),
    request: {
      headers: TaskRequestIdHeadersSchema,
      query: ServiceTargetQuerySchema,
    },
    responses: taskResponses,
  }),
  setSystemServiceEnabled: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.systemService),
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(ServiceEnabledBodySchema),
    },
    responses: taskResponses,
  }),
  revealSystemService: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.systemServicesReveal),
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(ServiceTargetBodySchema),
    },
    responses: taskResponses,
  }),
} as const
