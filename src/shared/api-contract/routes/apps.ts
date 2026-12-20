import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { createRoute, errorResponses, jsonBody, jsonContent } from "../openapi"
import {
  AppsActionResponseSchema,
  AppsOverviewSchema,
  RevealAppBodySchema,
  UninstallAppBodySchema,
} from "../schemas/apps"

const errors = errorResponses(400, 404, 409, 500)

export const appsRoutes = {
  overview: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.appsOverview),
    summary: "获取应用列表",
    responses: {
      200: jsonContent(AppsOverviewSchema, "应用列表"),
      ...errors,
    },
  }),
  uninstall: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.appsUninstall),
    summary: "卸载应用",
    request: { body: jsonBody(UninstallAppBodySchema) },
    responses: {
      200: jsonContent(AppsActionResponseSchema, "卸载结果"),
      ...errors,
    },
  }),
  reveal: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.appsReveal),
    summary: "在访达中定位应用",
    request: { body: jsonBody(RevealAppBodySchema) },
    responses: {
      200: jsonContent(AppsActionResponseSchema, "定位结果"),
      ...errors,
    },
  }),
} as const
