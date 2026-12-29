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
  ProbeRouteTraceExitBodySchema,
  ProbeRouteTraceExitResponseSchema,
  RouteTraceHistoryResponseSchema,
  RouteTraceOverviewSchema,
  RouteTraceResultSchema,
  RouteTraceRunBodySchema,
} from "../schemas/route-trace"

export const routeTraceRoutes = {
  getRouteTraceOverview: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.routeTraceOverview),
    tags: ["route-trace"],
    summary: "获取当前主机的线路诊断能力、网关、快捷目标与缓存出口",
    responses: {
      200: jsonContent(RouteTraceOverviewSchema, "成功"),
      ...errorResponses(500),
    },
  }),
  runRouteTrace: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.routeTraceRun),
    tags: ["route-trace"],
    summary: "从当前主机对目标执行 Trace 或 MTR 路径实测",
    request: {
      body: jsonBody(RouteTraceRunBodySchema),
    },
    responses: {
      200: jsonContent(RouteTraceResultSchema, "实测完成"),
      ...fullErrorResponses,
    },
  }),
  probeRouteTraceExit: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.routeTraceExit),
    tags: ["route-trace"],
    summary: "主动探测当前主机的公网 IPv4 / IPv6 出口与运营商线路",
    request: {
      body: jsonBody(ProbeRouteTraceExitBodySchema),
    },
    responses: {
      200: jsonContent(ProbeRouteTraceExitResponseSchema, "探测完成"),
      ...fullErrorResponses,
    },
  }),
  getRouteTraceHistory: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.routeTraceHistory),
    tags: ["route-trace"],
    summary: "获取本机最近的线路诊断实测记录",
    responses: {
      200: jsonContent(RouteTraceHistoryResponseSchema, "成功"),
      ...errorResponses(500),
    },
  }),
  clearRouteTraceHistory: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.routeTraceHistory),
    tags: ["route-trace"],
    summary: "清空本机线路诊断历史记录",
    responses: {
      200: jsonContent(ActionResponseSchema, "已清空"),
      ...errorResponses(500),
    },
  }),
} as const
