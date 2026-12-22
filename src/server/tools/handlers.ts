import { createDomainApp } from "@server/common/hono"
import { toolsRoutes } from "@shared/api-contract/routes/tools"
import { describeError } from "@shared/format"
import {
  collectToolsOverview,
  installToolById,
  ToolsServiceError,
} from "./service"

export const createToolsApp = () =>
  createDomainApp()
    .openapi(toolsRoutes.overview, async (c) => {
      try {
        const query = c.req.valid("query")
        const result = await collectToolsOverview({
          refresh: query.refresh === true,
        })
        return c.json(result, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(toolsRoutes.install, async (c) => {
      try {
        const body = c.req.valid("json")
        const result = await installToolById(body.id)
        return c.json(result, 200)
      } catch (error) {
        if (error instanceof ToolsServiceError) {
          return c.json({ message: error.message }, error.status)
        }
        return c.json({ message: describeError(error) }, 500)
      }
    })
