import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { createRoute, errorResponses, jsonContent } from "../openapi"
import { HardwareOverviewSchema } from "../schemas/hardware"

export const hardwareRoutes = {
  hardwareOverview: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.hardwareOverview),
    summary: "获取硬件概览",
    responses: {
      200: jsonContent(HardwareOverviewSchema, "硬件概览"),
      ...errorResponses(400, 500),
    },
  }),
} as const
