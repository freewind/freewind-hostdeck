import { createDomainApp } from "@server/common/hono"
import { disksRoutes } from "@shared/api-contract/routes/disks"
import { describeError } from "@shared/format"
import { collectDisks, runDiskAction } from "./service"

export const createDisksApp = () =>
  createDomainApp()
    .openapi(disksRoutes.overview, async (c) => {
      try {
        return c.json(await collectDisks(), 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(disksRoutes.action, async (c) => {
      try {
        return c.json(await runDiskAction(c.req.valid("json")), 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 400)
      }
    })
