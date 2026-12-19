import { createDomainApp, respondCommonError } from "@server/common/hono"
import { killProcesses } from "@server/common/kill"
import { trafficRoutes } from "@shared/api-contract/routes/traffic"
import { collectLiveTraffic } from "./service"

export const createTrafficApp = () =>
  createDomainApp()
    .openapi(trafficRoutes.getTrafficLive, async (c) => {
      try {
        return c.json(await collectLiveTraffic(), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(trafficRoutes.killTrafficProcesses, (c) => {
      const body = c.req.valid("json")
      return c.json(killProcesses(body.pids, body.force ?? false), 200)
    })
