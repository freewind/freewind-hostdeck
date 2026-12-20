import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { createRoute, errorResponses, jsonBody, noContent } from "../openapi"
import { LogDuckLogBatchSchema } from "../schemas/logduck"

export const logduckRoutes = {
  postLogs: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.logduckLogs),
    summary: "上报日志",
    request: { body: jsonBody(LogDuckLogBatchSchema) },
    responses: {
      204: noContent("已接收；LogDuck 未配置或转发失败时同样静默返回"),
      ...errorResponses(400),
    },
  }),
} as const
