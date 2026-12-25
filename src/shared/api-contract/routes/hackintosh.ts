import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { createRoute, errorResponses, jsonContent } from "../openapi"
import { HackintoshOverviewSchema } from "../schemas/hackintosh"

export const hackintoshRoutes = {
  hackintoshOverview: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.hackintoshOverview),
    summary: "获取黑苹果引导、驱动与稳定性体检报告",
    responses: {
      200: jsonContent(HackintoshOverviewSchema, "黑苹果体检报告"),
      ...errorResponses(400, 500),
    },
  }),
} as const
