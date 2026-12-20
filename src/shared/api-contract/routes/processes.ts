import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { createRoute, errorResponses, jsonBody, jsonContent } from "../openapi"
import {
  KillProcessesBodySchema,
  KillProcessesResponseSchema,
} from "../schemas/common"
import { ProcessListResponseSchema } from "../schemas/processes"

const readErrors = errorResponses(400, 500)

export const processesRoutes = {
  listProcesses: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.processes),
    summary: "获取进程列表",
    responses: {
      200: jsonContent(ProcessListResponseSchema, "进程列表"),
      ...readErrors,
    },
  }),
  // 结束进程是不可逆动作，按语义用 POST；body 与流量监控的结束进程同形。
  killProcesses: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.processesKill),
    summary: "结束进程",
    request: { body: jsonBody(KillProcessesBodySchema) },
    responses: {
      200: jsonContent(KillProcessesResponseSchema, "结束进程结果"),
      ...readErrors,
    },
  }),
} as const
