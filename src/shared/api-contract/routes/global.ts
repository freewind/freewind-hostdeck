import { createRoute } from "@hono/zod-openapi"
import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { ApiErrorSchema } from "../schemas/common"
import { GlobalOverviewSchema } from "../schemas/global"

export const globalRoutes = {
  overview: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.globalOverview),
    tags: ["global"],
    summary: "跨主机全局总览（资源、磁盘、服务与安全告警聚合）",
    responses: {
      200: {
        description: "成功",
        content: {
          "application/json": { schema: GlobalOverviewSchema },
        },
      },
      500: {
        description: "服务内部错误",
        content: { "application/json": { schema: ApiErrorSchema } },
      },
    },
  }),
} as const
