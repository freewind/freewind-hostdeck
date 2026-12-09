import { createDomainApp } from "@server/common/hono"
import { healthRoutes } from "@shared/api-contract/routes/health"
import { getHealth } from "./health.get"

export const createHealthApp = () =>
  createDomainApp().openapi(healthRoutes.getHealth, async (c) => {
    const result = await getHealth()
    return c.json(result.body, 200)
  })
