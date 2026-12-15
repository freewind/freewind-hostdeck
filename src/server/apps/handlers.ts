import { createDomainApp } from "@server/common/hono"
import { appsRoutes } from "@shared/api-contract/routes/apps"
import { describeError } from "@shared/format"
import { collectApps, revealApp, uninstallApp } from "./service"

export const createAppsApp = () =>
  createDomainApp()
    .openapi(appsRoutes.overview, async (c) => {
      try {
        return c.json(await collectApps(), 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(appsRoutes.uninstall, async (c) => {
      try {
        return c.json(await uninstallApp(c.req.valid("json")), 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 400)
      }
    })
    .openapi(appsRoutes.reveal, async (c) => {
      try {
        return c.json(await revealApp(c.req.valid("json")), 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 400)
      }
    })
