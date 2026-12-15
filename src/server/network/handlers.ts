import { createDomainApp } from "@server/common/hono"
import { networkRoutes } from "@shared/api-contract/routes/network"
import { describeError } from "@shared/format"
import { collectNetwork, setDns, setIpv4 } from "./service"

export const createNetworkApp = () =>
  createDomainApp()
    .openapi(networkRoutes.overview, async (c) => {
      try {
        return c.json(await collectNetwork(), 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(networkRoutes.setDns, async (c) => {
      try {
        return c.json(await setDns(c.req.valid("json")), 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 400)
      }
    })
    .openapi(networkRoutes.setIpv4, async (c) => {
      try {
        return c.json(await setIpv4(c.req.valid("json")), 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 400)
      }
    })
