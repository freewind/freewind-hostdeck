import { ApiPath, toOpenApiPath } from "@shared/api-path"
import { createRoute, errorResponses, jsonBody, jsonContent } from "../openapi"
import {
  ServerConfigResponseSchema,
  UpdateServerConfigBodySchema,
} from "../schemas/server-config"

const configErrors = errorResponses(400, 500)
const internalError = errorResponses(500)

export const serverConfigRoutes = {
  getServerConfig: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.serverConfig),
    responses: {
      200: jsonContent(ServerConfigResponseSchema, "当前主机能力与配置"),
      ...internalError,
    },
  }),
  updateServerConfig: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.serverConfig),
    request: { body: jsonBody(UpdateServerConfigBodySchema) },
    responses: {
      200: jsonContent(ServerConfigResponseSchema, "更新后的主机能力与配置"),
      ...configErrors,
    },
  }),
} as const
