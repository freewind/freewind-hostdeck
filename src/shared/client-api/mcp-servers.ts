import type {
  McpCallRecord,
  McpCallsQueryInput,
  McpCallsResponse,
  McpCapabilitiesResponse,
  McpLogsResponse,
  McpPromptGetInput,
  McpResourceReadInput,
  McpServer,
  McpServerInput,
  McpServersResponse,
  McpToolCallInput,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const mcpServersApi = createDomainClient<"mcpServers">()

/** 服务器列表：配置 + 当前运行状态 + 能力快照。 */
export const fetchMcpServers = async (): Promise<McpServersResponse> =>
  unwrapResponse<McpServersResponse>(
    await mcpServersApi.api["mcp-servers"].$get()
  )

/** 调用记录，可按服务器过滤；不传 serverId 时返回全部。 */
export const fetchMcpCalls = async (
  query: McpCallsQueryInput
): Promise<McpCallsResponse> =>
  unwrapResponse<McpCallsResponse>(
    await mcpServersApi.api["mcp-servers"].calls.$get({ query })
  )

/** 能力清单：连接时是实时读取，未连接时是缓存并带 stale 标记。 */
export const fetchMcpCapabilities = async (
  id: string
): Promise<McpCapabilitiesResponse> =>
  unwrapResponse<McpCapabilitiesResponse>(
    await mcpServersApi.api["mcp-servers"][":id"].capabilities.$get({
      param: { id },
    })
  )

/** 子进程 stderr 尾部，用于排错。 */
export const fetchMcpLogs = async (id: string): Promise<McpLogsResponse> =>
  unwrapResponse<McpLogsResponse>(
    await mcpServersApi.api["mcp-servers"][":id"].logs.$get({
      param: { id },
    })
  )

export const createMcpServer = async (
  input: McpServerInput
): Promise<McpServer> =>
  unwrapResponse<McpServer>(
    await mcpServersApi.api["mcp-servers"].$post({ json: input })
  )

export const updateMcpServer = async (
  id: string,
  input: McpServerInput
): Promise<McpServer> =>
  unwrapResponse<McpServer>(
    await mcpServersApi.api["mcp-servers"][":id"].$patch({
      param: { id },
      json: input,
    })
  )

export const deleteMcpServer = async (id: string): Promise<void> => {
  await unwrapResponse<null>(
    await mcpServersApi.api["mcp-servers"][":id"].$delete({ param: { id } })
  )
}

/**
 * 连接：会按配置启动本机进程或访问远程地址。
 * 连不上是业务结果（返回 failed 状态与原因），不是请求失败。
 */
export const connectMcpServer = async (id: string): Promise<McpServer> =>
  unwrapResponse<McpServer>(
    await mcpServersApi.api["mcp-servers"][":id"].connect.$post({
      param: { id },
    })
  )

export const disconnectMcpServer = async (id: string): Promise<McpServer> =>
  unwrapResponse<McpServer>(
    await mcpServersApi.api["mcp-servers"][":id"].disconnect.$post({
      param: { id },
    })
  )

/** 调用工具；可能产生副作用，失败与超时都不自动重试。 */
export const callMcpTool = async (
  id: string,
  input: McpToolCallInput
): Promise<McpCallRecord> =>
  unwrapResponse<McpCallRecord>(
    await mcpServersApi.api["mcp-servers"][":id"]["tool-call"].$post({
      param: { id },
      json: input,
    })
  )

export const readMcpResource = async (
  id: string,
  input: McpResourceReadInput
): Promise<McpCallRecord> =>
  unwrapResponse<McpCallRecord>(
    await mcpServersApi.api["mcp-servers"][":id"]["resource-read"].$post({
      param: { id },
      json: input,
    })
  )

export const getMcpPrompt = async (
  id: string,
  input: McpPromptGetInput
): Promise<McpCallRecord> =>
  unwrapResponse<McpCallRecord>(
    await mcpServersApi.api["mcp-servers"][":id"]["prompt-get"].$post({
      param: { id },
      json: input,
    })
  )
