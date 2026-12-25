import { createDomainApp } from "@server/common/hono"
import { hackintoshRoutes } from "@shared/api-contract/routes/hackintosh"
import { describeError } from "@shared/format"
import { collectHackintoshOverview } from "./service"

export const createHackintoshApp = () =>
  createDomainApp().openapi(hackintoshRoutes.hackintoshOverview, async (c) => {
    try {
      return c.json(await collectHackintoshOverview(), 200)
    } catch (error) {
      return c.json({ message: describeError(error) }, 500)
    }
  })
