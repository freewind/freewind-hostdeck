import { createDomainApp, respondPublicError } from "@server/common/hono"
import { modemRoutes } from "@shared/api-contract/routes/modem"
import {
  addModemDhcpStaticService,
  deleteModemDhcpStaticService,
  fetchModemOverviewFromDevice,
  rebootModemService,
  setModemLedService,
  setModemSecurityService,
  testModemConnectionService,
  updateModemDhcpStaticService,
} from "./service"
import { getModemStore, type ModemStore, toModemConfigView } from "./store"

export const createModemApp = (store: ModemStore = getModemStore()) =>
  createDomainApp()
    .openapi(modemRoutes.overview, async (c) => {
      try {
        return c.json(await fetchModemOverviewFromDevice(store), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(modemRoutes.getConfig, (c) => {
      try {
        return c.json(toModemConfigView(store.getConfig()), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(modemRoutes.updateConfig, (c) => {
      try {
        const updated = store.updateConfig(c.req.valid("json"))
        return c.json(toModemConfigView(updated), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(modemRoutes.testConnection, async (c) => {
      try {
        return c.json(
          await testModemConnectionService(store, c.req.valid("json")),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(modemRoutes.setSecurity, async (c) => {
      try {
        return c.json(
          await setModemSecurityService(store, c.req.valid("json")),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(modemRoutes.setLed, async (c) => {
      try {
        return c.json(await setModemLedService(store, c.req.valid("json")), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(modemRoutes.reboot, async (c) => {
      try {
        return c.json(await rebootModemService(store), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(modemRoutes.addDhcpStatic, async (c) => {
      try {
        return c.json(
          await addModemDhcpStaticService(store, c.req.valid("json")),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(modemRoutes.updateDhcpStatic, async (c) => {
      try {
        return c.json(
          await updateModemDhcpStaticService(store, c.req.valid("json")),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(modemRoutes.deleteDhcpStatic, async (c) => {
      try {
        return c.json(
          await deleteModemDhcpStaticService(store, c.req.valid("json")),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
