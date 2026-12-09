import { createDomainApp } from "@server/common/hono"
import { portsRoutes } from "@shared/api-contract/routes/ports"
import { describeError } from "@shared/format"
import { killPortProcesses } from "./process-actions"
import { collectPortBindings } from "./scanner"

export const createPortsApp = () =>
  createDomainApp()
    .openapi(portsRoutes.listPortBindings, async (c) => {
      try {
        return c.json({ bindings: await collectPortBindings() }, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(portsRoutes.killPortProcesses, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(
          { results: await killPortProcesses(body.port, body.pids) },
          200
        )
      } catch (error) {
        return c.json({ message: describeError(error) }, 400)
      }
    })
