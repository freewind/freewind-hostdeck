import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { commonErrorResponses, createRoute, jsonContent } from "../openapi"
import {
  SelfInspectLogduckQuerySchema,
  SelfInspectLogduckSchema,
  SelfInspectOverviewSchema,
} from "../schemas/self-inspect"

export const selfInspectRoutes = {
  getSelfInspectOverview: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.selfInspectOverview),
    responses: {
      200: jsonContent(SelfInspectOverviewSchema, "项目自身运行态与存储概览"),
      ...commonErrorResponses,
    },
  }),
  getSelfInspectLogduck: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.selfInspectLogduck),
    request: { query: SelfInspectLogduckQuerySchema },
    responses: {
      200: jsonContent(SelfInspectLogduckSchema, "项目 LogDuck 观测汇总"),
      ...commonErrorResponses,
    },
  }),
} as const
