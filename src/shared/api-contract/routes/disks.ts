import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { createRoute, errorResponses, jsonBody, jsonContent } from "../openapi"
import {
  DiskActionBodySchema,
  DiskActionResponseSchema,
  DisksOverviewSchema,
} from "../schemas/disks"

const errors = errorResponses(400, 409, 500)

export const disksRoutes = {
  overview: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.disksOverview),
    responses: {
      200: jsonContent(DisksOverviewSchema, "磁盘与挂载概览"),
      ...errors,
    },
  }),
  action: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.disksAction),
    request: { body: jsonBody(DiskActionBodySchema) },
    responses: {
      200: jsonContent(DiskActionResponseSchema, "磁盘操作结果"),
      ...errors,
    },
  }),
} as const
