import { createDomainApp } from "@server/common/hono"
import { mcpBridgeRoutes } from "@shared/api-contract/routes/mcp-bridge"
import type { McpBridgeService } from "./service"

export const createMcpBridgeApp = (service: McpBridgeService) =>
  createDomainApp()
    .openapi(mcpBridgeRoutes.getMcpBridgeState, async (c) => {
      const state = await service.getState()
      return c.json(state, 200)
    })
    .openapi(mcpBridgeRoutes.updateMcpBridgeConfig, async (c) => {
      const body = c.req.valid("json")
      const state = await service.updateConfig(body)
      return c.json(state, 200)
    })
    .openapi(mcpBridgeRoutes.rotateMcpBridgeToken, async (c) => {
      const state = await service.rotateToken()
      return c.json(state, 200)
    })
    .openapi(mcpBridgeRoutes.getMcpBridgePerfLog, (c) => {
      const perf = service.getPerfLog()
      return c.json(perf, 200)
    })
    .openapi(mcpBridgeRoutes.clearMcpBridgePerfLog, (c) => {
      service.clearPerfLog()
      return c.body(null, 204)
    })
