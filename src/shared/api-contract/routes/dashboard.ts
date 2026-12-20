import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { createRoute, errorResponses, jsonContent } from "../openapi"
import {
  DashboardOverviewSchema,
  PortsResponseSchema,
  ProcessesQuerySchema,
  ProcessesResponseSchema,
} from "../schemas/dashboard"

const readErrors = errorResponses(400, 500)

export const dashboardRoutes = {
  dashboardOverview: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.dashboardOverview),
    summary: "获取仪表盘概览",
    responses: {
      200: jsonContent(DashboardOverviewSchema, "仪表盘概览"),
      ...readErrors,
    },
  }),
  listTopProcesses: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.dashboardProcesses),
    summary: "获取热门进程",
    request: { query: ProcessesQuerySchema },
    responses: {
      200: jsonContent(ProcessesResponseSchema, "热门进程"),
      ...readErrors,
    },
  }),
  listListeningPorts: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.dashboardPorts),
    summary: "获取监听端口",
    responses: {
      200: jsonContent(PortsResponseSchema, "监听端口"),
      ...readErrors,
    },
  }),
} as const
