import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  createRoute,
  jsonBody,
  jsonContent,
  noContent,
  publicErrorResponses,
} from "../openapi"
import {
  McpBridgeConfigUpdateSchema,
  McpBridgePerfLogResponseSchema,
  McpBridgeStateResponseSchema,
} from "../schemas/mcp-bridge"

export const mcpBridgeRoutes = {
  getMcpBridgeState: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mcpBridgeState),
    responses: {
      200: jsonContent(
        McpBridgeStateResponseSchema,
        "MCP Bridge 配置与运行状态"
      ),
      ...publicErrorResponses,
    },
  }),
  updateMcpBridgeConfig: createRoute({
    method: "put",
    path: toOpenApiPath(ApiPath.mcpBridgeConfig),
    request: { body: jsonBody(McpBridgeConfigUpdateSchema) },
    responses: {
      200: jsonContent(
        McpBridgeStateResponseSchema,
        "更新后的 MCP Bridge 配置与状态"
      ),
      ...publicErrorResponses,
    },
  }),
  rotateMcpBridgeToken: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mcpBridgeTokenRotate),
    responses: {
      200: jsonContent(
        McpBridgeStateResponseSchema,
        "重置 Token 后的 MCP Bridge 配置与状态"
      ),
      ...publicErrorResponses,
    },
  }),
  getMcpBridgePerfLog: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mcpBridgePerfLog),
    responses: {
      200: jsonContent(
        McpBridgePerfLogResponseSchema,
        "MCP Bridge 扩展性能日志"
      ),
      ...publicErrorResponses,
    },
  }),
  clearMcpBridgePerfLog: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.mcpBridgePerfLog),
    responses: {
      204: noContent("已清空性能日志"),
      ...publicErrorResponses,
    },
  }),
} as const
