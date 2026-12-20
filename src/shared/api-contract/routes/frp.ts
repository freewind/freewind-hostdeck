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
  FrpConfigInputSchema,
  FrpConfigSchema,
  FrpProbeBodySchema,
  FrpProbeSchema,
  FrpServiceActionSchema,
} from "../schemas/frp"

export const frpRoutes = {
  // 读取 frpc 配置文件，并补上 launchd 里的运行态。
  getFrpConfig: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.frpConfig),
    summary: "获取 FRP 配置与运行态",
    responses: {
      200: jsonContent(FrpConfigSchema, "FRP 配置与运行态"),
      ...commonErrorResponses,
    },
  }),
  // 保存：整份配置替换配置文件内容，幂等，用 PUT。写配置文件按配置文件加锁。
  saveFrpConfig: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.frpConfig),
    summary: "保存 FRP 配置",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(FrpConfigInputSchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "配置已保存"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台任务"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
  // 探测：由服务端发起一次 TCP 连接，浏览器无法直接建裸连接。
  probeFrpProxy: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.frpProbe),
    summary: "探测 FRP 代理",
    request: { body: jsonBody(FrpProbeBodySchema) },
    responses: {
      200: jsonContent(FrpProbeSchema, "FRP 探测结果"),
      ...commonErrorResponses,
    },
  }),
  // 服务控制：启动、停止或重启整个 frpc 服务进程。
  controlFrpService: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.frpService),
    summary: "控制 FRP 服务",
    request: {
      headers: TaskRequestIdHeadersSchema,
      body: jsonBody(FrpServiceActionSchema),
    },
    responses: {
      200: jsonContent(ActionResponseSchema, "FRP 服务操作完成"),
      202: jsonContent(TaskAcceptedSchema, "已受理后台任务"),
      ...errorResponses(409),
      ...commonErrorResponses,
    },
  }),
} as const
