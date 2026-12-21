import { createDomainApp } from "@server/common/hono"
import type { HostStore } from "@server/hosts/store"
import { globalRoutes } from "@shared/api-contract/routes/global"
import { describeError } from "@shared/format"
import { collectGlobalOverview } from "./service"

export const createGlobalApp = (hostStore: HostStore) =>
  createDomainApp().openapi(globalRoutes.overview, async (c) => {
    try {
      const result = await collectGlobalOverview(hostStore)
      return c.json(result, 200)
    } catch (error) {
      return c.json({ message: describeError(error) }, 500)
    }
  })
