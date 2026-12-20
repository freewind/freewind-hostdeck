import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { createRoute, jsonContent } from "../openapi"
import { HealthSchema } from "../schemas/health"

export const healthRoutes = {
  getHealth: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.health),
    summary: "服务健康检查",
    responses: {
      200: jsonContent(HealthSchema, "服务健康"),
    },
  }),
} as const
