import { type AppEnv, createDomainApp } from "@server/common/hono"
import { publicSystemError } from "@server/common/public-error"
import { proxyLinesRoutes } from "@shared/api-contract/routes/proxy-lines"
import type { Context } from "hono"
import {
  applyProxyLinesToEngine,
  checkProxyLinesByTarget,
  deleteProxyLineItem,
  getProxyLinesOverview,
  probeProxyLinesByTarget,
  upsertProxyLineItem,
} from "./service"
import type { ProxyLinesStore } from "./store"

const respondError = (c: Context<AppEnv>, error: unknown) => {
  const mapped = publicSystemError(error)
  switch (mapped.status) {
    case 400:
      return c.json(mapped.body, 400)
    case 403:
      return c.json(mapped.body, 403)
    case 404:
      return c.json(mapped.body, 404)
    case 409:
      return c.json(mapped.body, 409)
    default:
      return c.json(mapped.body, 500)
  }
}

export const createProxyLinesApp = (injectedStore?: ProxyLinesStore) =>
  createDomainApp()
    .openapi(proxyLinesRoutes.getProxyLines, (c) => {
      try {
        return c.json(getProxyLinesOverview(injectedStore), 200)
      } catch (error) {
        return c.json(publicSystemError(error).body, 500)
      }
    })
    .openapi(proxyLinesRoutes.upsertProxyLine, (c) => {
      try {
        const body = c.req.valid("json")
        return c.json(upsertProxyLineItem(body, injectedStore), 200)
      } catch (error) {
        return respondError(c, error)
      }
    })
    .openapi(proxyLinesRoutes.deleteProxyLine, (c) => {
      try {
        const { id } = c.req.valid("param")
        return c.json({ message: deleteProxyLineItem(id, injectedStore) }, 200)
      } catch (error) {
        return respondError(c, error)
      }
    })
    .openapi(proxyLinesRoutes.probeProxyLines, async (c) => {
      try {
        const body = c.req.valid("json")
        return c.json(
          await probeProxyLinesByTarget(body.id, injectedStore),
          200
        )
      } catch (error) {
        return respondError(c, error)
      }
    })
    .openapi(proxyLinesRoutes.checkProxyLines, async (c) => {
      try {
        const body = c.req.valid("json")
        return c.json(
          await checkProxyLinesByTarget(body.id, injectedStore),
          200
        )
      } catch (error) {
        return respondError(c, error)
      }
    })
    .openapi(proxyLinesRoutes.applyProxyLines, async (c) => {
      try {
        return c.json(await applyProxyLinesToEngine(injectedStore), 200)
      } catch (error) {
        return respondError(c, error)
      }
    })
