import { createDomainApp } from "@server/common/hono"
import { hardwareRoutes } from "@shared/api-contract/routes/hardware"
import { describeError } from "@shared/format"
import { collectHardwareOverview } from "./collect"

export const createHardwareApp = () =>
  createDomainApp().openapi(hardwareRoutes.hardwareOverview, async (c) => {
    try {
      return c.json(await collectHardwareOverview(), 200)
    } catch (error) {
      return c.json({ message: describeError(error) }, 500)
    }
  })
