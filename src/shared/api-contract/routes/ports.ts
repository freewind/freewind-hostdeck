import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { createRoute, errorResponses, jsonBody, jsonContent } from "../openapi"
import {
  KillPortProcessesBodySchema,
  KillPortProcessesResponseSchema,
  PortBindingsResponseSchema,
} from "../schemas/ports"

const readErrors = errorResponses(400, 500)

export const portsRoutes = {
  listPortBindings: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.portsBindings),
    summary: "获取端口绑定列表",
    responses: {
      200: jsonContent(PortBindingsResponseSchema, "端口绑定列表"),
      ...readErrors,
    },
  }),
  killPortProcesses: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.portsProcessesKill),
    summary: "结束端口进程",
    request: { body: jsonBody(KillPortProcessesBodySchema) },
    responses: {
      200: jsonContent(KillPortProcessesResponseSchema, "结束端口进程结果"),
      ...readErrors,
    },
  }),
} as const
