import { createDomainApp, respondCommonError } from "@server/common/hono"
import { selfInspectRoutes } from "@shared/api-contract/routes/self-inspect"
import {
  collectSelfInspectLogduck,
  collectSelfInspectOverview,
} from "./service"

export const createSelfInspectApp = () =>
  createDomainApp()
    .openapi(selfInspectRoutes.getSelfInspectOverview, async (c) => {
      try {
        return c.json(await collectSelfInspectOverview(), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(selfInspectRoutes.getSelfInspectLogduck, async (c) => {
      const query = c.req.valid("query")
      try {
        return c.json(
          await collectSelfInspectLogduck({
            hours: query.hours,
            level: query.level,
          }),
          200
        )
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
