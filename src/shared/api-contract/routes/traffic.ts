import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  commonErrorResponses,
  createRoute,
  jsonBody,
  jsonContent,
} from "../openapi"
import {
  KillProcessesBodySchema,
  KillProcessesResponseSchema,
} from "../schemas/common"
import { TrafficLiveResponseSchema } from "../schemas/traffic"

export const trafficRoutes = {
  getTrafficLive: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.trafficLive),
    summary: "获取实时应用与网址流量",
    responses: {
      200: jsonContent(TrafficLiveResponseSchema, "实时应用与网址流量"),
      ...commonErrorResponses,
    },
  }),
  killTrafficProcesses: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.trafficProcessesKill),
    summary: "结束流量相关进程",
    request: { body: jsonBody(KillProcessesBodySchema) },
    responses: {
      200: jsonContent(KillProcessesResponseSchema, "结束进程结果"),
      ...commonErrorResponses,
    },
  }),
} as const
