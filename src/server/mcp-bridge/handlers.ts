import { createDomainApp, respondPublicError } from "@server/common/hono"
import { mcpBridgeRoutes } from "@shared/api-contract/routes/mcp-bridge"
import type { McpBridgeService } from "./service"

export const createMcpBridgeApp = (service: McpBridgeService) =>
  createDomainApp()
    .openapi(mcpBridgeRoutes.getMcpBridgeState, async (c) => {
      try {
        return c.json(await service.getState(), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mcpBridgeRoutes.updateMcpBridgeConfig, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await service.updateConfig(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mcpBridgeRoutes.rotateMcpBridgeToken, async (c) => {
      try {
        return c.json(await service.rotateToken(), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mcpBridgeRoutes.restartMcpBridge, async (c) => {
      try {
        return c.json(await service.restart(), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mcpBridgeRoutes.getMcpBridgeLogs, (c) => {
      try {
        return c.json(service.getLogs(), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mcpBridgeRoutes.clearMcpBridgeLogs, (c) => {
      try {
        service.clearLogs()
        return c.body(null, 204)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mcpBridgeRoutes.getMcpBridgePerfLog, (c) => {
      try {
        return c.json(service.getPerfLog(), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mcpBridgeRoutes.clearMcpBridgePerfLog, (c) => {
      try {
        service.clearPerfLog()
        return c.body(null, 204)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
