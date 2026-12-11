import type {
  McpBridgeConfigUpdateInput,
  McpBridgePerfLogResponse,
  McpBridgeStateResponse,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const mcpBridgeApi = createDomainClient<"mcpBridge">()

export const fetchMcpBridgeState = async (): Promise<McpBridgeStateResponse> =>
  unwrapResponse<McpBridgeStateResponse>(
    await mcpBridgeApi.api["mcp-bridge"].$get()
  )

export const updateMcpBridgeConfig = async (
  input: McpBridgeConfigUpdateInput
): Promise<McpBridgeStateResponse> =>
  unwrapResponse<McpBridgeStateResponse>(
    await mcpBridgeApi.api["mcp-bridge"].config.$put({ json: input })
  )

export const rotateMcpBridgeToken = async (): Promise<McpBridgeStateResponse> =>
  unwrapResponse<McpBridgeStateResponse>(
    await mcpBridgeApi.api["mcp-bridge"].token.rotate.$post()
  )

export const fetchMcpBridgePerfLog =
  async (): Promise<McpBridgePerfLogResponse> =>
    unwrapResponse<McpBridgePerfLogResponse>(
      await mcpBridgeApi.api["mcp-bridge"]["perf-log"].$get()
    )

export const clearMcpBridgePerfLog = async (): Promise<void> => {
  await unwrapResponse(
    await mcpBridgeApi.api["mcp-bridge"]["perf-log"].$delete()
  )
}
