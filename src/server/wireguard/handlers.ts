import { createDomainApp } from "@server/common/hono"
import { PublicOperationError } from "@server/common/public-error"
import type { HostStore } from "@server/hosts/store"
import { wireguardRoutes } from "@shared/api-contract/routes/wireguard"
import { describeError } from "@shared/format"
import {
  collectWireguardOverview,
  pingWireguardTarget,
  restartHysteria2Daemon,
  restartWireguardIface,
  restartXrayDaemon,
  unbanFail2banAddress,
} from "./service"
import { collectWireguardTopology } from "./topology"

const mapErrorStatus = (error: unknown): 400 | 403 | 409 | 500 => {
  if (error instanceof PublicOperationError) {
    if (error.status === 400 || error.status === 403 || error.status === 409) {
      return error.status
    }
  }
  return 500
}

export const createWireguardApp = (hostStore: HostStore) =>
  createDomainApp()
    .openapi(wireguardRoutes.overview, async (c) => {
      try {
        return c.json(await collectWireguardOverview(), 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(wireguardRoutes.topology, async (c) => {
      try {
        return c.json(await collectWireguardTopology(hostStore), 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(wireguardRoutes.ping, async (c) => {
      try {
        const { target } = c.req.valid("json")
        return c.json(await pingWireguardTarget(target), 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, mapErrorStatus(error))
      }
    })
    .openapi(wireguardRoutes.restartInterface, async (c) => {
      try {
        const { name } = c.req.valid("json")
        return c.json(await restartWireguardIface(name), 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, mapErrorStatus(error))
      }
    })
    .openapi(wireguardRoutes.restartXray, async (c) => {
      try {
        return c.json(await restartXrayDaemon(), 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, mapErrorStatus(error))
      }
    })
    .openapi(wireguardRoutes.restartHysteria2, async (c) => {
      try {
        return c.json(await restartHysteria2Daemon(), 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, mapErrorStatus(error))
      }
    })
    .openapi(wireguardRoutes.unbanIp, async (c) => {
      try {
        const { jail, ip } = c.req.valid("json")
        return c.json(await unbanFail2banAddress(jail, ip), 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, mapErrorStatus(error))
      }
    })
