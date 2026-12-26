import { createDomainApp } from "@server/common/hono"
import type { HostStore } from "@server/hosts/store"
import { globalRoutes } from "@shared/api-contract/routes/global"
import { describeError } from "@shared/format"
import { collectGlobalFeatures } from "./features"
import { collectGlobalFsIndex } from "./fs-index"
import { collectGlobalHardware } from "./hardware"
import { collectGlobalNetwork } from "./network"
import { collectGlobalPorts } from "./ports"
import { collectGlobalOverview } from "./service"
import { collectGlobalServices } from "./services"
import { executeGlobalSpeedtest } from "./speedtest"
import { collectGlobalTools } from "./tools"

export const createGlobalApp = (hostStore: HostStore) =>
  createDomainApp()
    .openapi(globalRoutes.overview, async (c) => {
      try {
        const result = await collectGlobalOverview(hostStore)
        return c.json(result, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(globalRoutes.hardware, async (c) => {
      try {
        const result = await collectGlobalHardware(hostStore)
        return c.json(result, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(globalRoutes.ports, async (c) => {
      try {
        const result = await collectGlobalPorts(hostStore)
        return c.json(result, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(globalRoutes.services, async (c) => {
      try {
        const result = await collectGlobalServices(hostStore)
        return c.json(result, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(globalRoutes.network, async (c) => {
      try {
        const result = await collectGlobalNetwork(hostStore)
        return c.json(result, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(globalRoutes.features, async (c) => {
      try {
        const result = await collectGlobalFeatures(hostStore)
        return c.json(result, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(globalRoutes.fsIndex, async (c) => {
      try {
        const result = await collectGlobalFsIndex(hostStore)
        return c.json(result, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(globalRoutes.tools, async (c) => {
      try {
        const result = await collectGlobalTools(hostStore)
        return c.json(result, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(globalRoutes.speedtest, async (c) => {
      try {
        const body = c.req.valid("json")
        const outcome = await executeGlobalSpeedtest(
          hostStore,
          body,
          c.req.raw.signal
        )
        if (outcome.status === 200) {
          return c.json(outcome.data, 200)
        }
        return c.json({ message: outcome.message }, outcome.status)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
