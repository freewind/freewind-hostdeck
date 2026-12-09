import { createDomainApp, respondPublicError } from "@server/common/hono"
import { mcpServersRoutes } from "@shared/api-contract/routes/mcp-servers"
import type { McpServersService } from "./service"

export const createMcpServersApp = (service: McpServersService) =>
  createDomainApp()
    .openapi(mcpServersRoutes.listMcpServers, (c) => {
      try {
        return c.json(service.listServers(), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mcpServersRoutes.listMcpCalls, (c) => {
      const query = c.req.valid("query")
      try {
        return c.json(service.listCalls(query), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mcpServersRoutes.createMcpServer, (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(service.createServer(body), 201)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mcpServersRoutes.updateMcpServer, async (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(await service.updateServer(params.id, body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mcpServersRoutes.deleteMcpServer, async (c) => {
      const params = c.req.valid("param")
      try {
        await service.deleteServer(params.id)
        return c.body(null, 204)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mcpServersRoutes.connectMcpServer, async (c) => {
      const params = c.req.valid("param")
      try {
        return c.json(await service.connectServer(params.id), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mcpServersRoutes.disconnectMcpServer, async (c) => {
      const params = c.req.valid("param")
      try {
        return c.json(await service.disconnectServer(params.id), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mcpServersRoutes.getMcpCapabilities, (c) => {
      const params = c.req.valid("param")
      try {
        return c.json(service.getCapabilities(params.id), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mcpServersRoutes.getMcpLogs, (c) => {
      const params = c.req.valid("param")
      try {
        return c.json(service.getLogs(params.id), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mcpServersRoutes.callMcpTool, async (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(await service.callTool(params.id, body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mcpServersRoutes.readMcpResource, async (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(await service.readResource(params.id, body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mcpServersRoutes.getMcpPrompt, async (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(await service.getPrompt(params.id, body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
