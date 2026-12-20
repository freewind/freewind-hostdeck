import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  createRoute,
  jsonBody,
  jsonContent,
  noContent,
  publicErrorResponses,
} from "../openapi"
import {
  McpCallRecordSchema,
  McpCallsQuerySchema,
  McpCallsResponseSchema,
  McpCapabilitiesResponseSchema,
  McpLogsResponseSchema,
  McpPromptGetInputSchema,
  McpResourceReadInputSchema,
  McpServerIdPathParamsSchema,
  McpServerInputSchema,
  McpServerSchema,
  McpServersResponseSchema,
  McpToolCallInputSchema,
} from "../schemas/mcp-servers"

export const mcpServersRoutes = {
  listMcpServers: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mcpServers),
    summary: "获取 MCP 服务器列表",
    responses: {
      200: jsonContent(McpServersResponseSchema, "MCP 服务器列表"),
      ...publicErrorResponses,
    },
  }),
  listMcpCalls: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mcpServerCalls),
    summary: "获取 MCP 调用记录",
    request: { query: McpCallsQuerySchema },
    responses: {
      200: jsonContent(McpCallsResponseSchema, "MCP 调用记录"),
      ...publicErrorResponses,
    },
  }),
  createMcpServer: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mcpServers),
    summary: "创建 MCP 服务器配置",
    request: { body: jsonBody(McpServerInputSchema) },
    responses: {
      201: jsonContent(McpServerSchema, "已创建服务器配置"),
      ...publicErrorResponses,
    },
  }),
  updateMcpServer: createRoute({
    method: "patch",
    path: toOpenApiPath(ApiPath.mcpServer),
    summary: "更新 MCP 服务器配置",
    request: {
      params: McpServerIdPathParamsSchema,
      body: jsonBody(McpServerInputSchema),
    },
    responses: {
      200: jsonContent(McpServerSchema, "已更新服务器配置"),
      ...publicErrorResponses,
    },
  }),
  deleteMcpServer: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.mcpServer),
    summary: "删除 MCP 服务器配置",
    request: { params: McpServerIdPathParamsSchema },
    responses: {
      204: noContent("已删除服务器配置"),
      ...publicErrorResponses,
    },
  }),
  connectMcpServer: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mcpServerConnect),
    summary: "连接 MCP 服务器",
    request: { params: McpServerIdPathParamsSchema },
    responses: {
      200: jsonContent(McpServerSchema, "连接结果"),
      ...publicErrorResponses,
    },
  }),
  disconnectMcpServer: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mcpServerDisconnect),
    summary: "断开 MCP 服务器",
    request: { params: McpServerIdPathParamsSchema },
    responses: {
      200: jsonContent(McpServerSchema, "断开结果"),
      ...publicErrorResponses,
    },
  }),
  getMcpCapabilities: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mcpServerCapabilities),
    summary: "获取 MCP 能力清单",
    request: { params: McpServerIdPathParamsSchema },
    responses: {
      200: jsonContent(McpCapabilitiesResponseSchema, "MCP 能力清单"),
      ...publicErrorResponses,
    },
  }),
  getMcpLogs: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.mcpServerLogs),
    summary: "获取 MCP 日志",
    request: { params: McpServerIdPathParamsSchema },
    responses: {
      200: jsonContent(McpLogsResponseSchema, "MCP 日志"),
      ...publicErrorResponses,
    },
  }),
  callMcpTool: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mcpServerToolCall),
    summary: "调用 MCP 工具",
    request: {
      params: McpServerIdPathParamsSchema,
      body: jsonBody(McpToolCallInputSchema),
    },
    responses: {
      200: jsonContent(McpCallRecordSchema, "工具调用记录"),
      ...publicErrorResponses,
    },
  }),
  readMcpResource: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mcpServerResourceRead),
    summary: "读取 MCP 资源",
    request: {
      params: McpServerIdPathParamsSchema,
      body: jsonBody(McpResourceReadInputSchema),
    },
    responses: {
      200: jsonContent(McpCallRecordSchema, "资源读取记录"),
      ...publicErrorResponses,
    },
  }),
  getMcpPrompt: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.mcpServerPromptGet),
    summary: "获取 MCP 提示词",
    request: {
      params: McpServerIdPathParamsSchema,
      body: jsonBody(McpPromptGetInputSchema),
    },
    responses: {
      200: jsonContent(McpCallRecordSchema, "提示词获取记录"),
      ...publicErrorResponses,
    },
  }),
} as const
