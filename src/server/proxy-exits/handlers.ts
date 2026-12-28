import { type AppEnv, createDomainApp } from "@server/common/hono"
import { publicSystemError } from "@server/common/public-error"
import { proxyExitsRoutes } from "@shared/api-contract/routes/proxy-exits"
import type { Context } from "hono"
import {
  applyProxyExitsToEngine,
  checkProxyExitsByTarget,
  deleteProxyExitItem,
  getProxyExitsOverview,
  probeProxyExitsByTarget,
  upsertProxyExitItem,
} from "./service"
import type { ProxyExitsStore } from "./store"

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

export const createProxyExitsApp = (injectedStore?: ProxyExitsStore) =>
  createDomainApp()
    .openapi(proxyExitsRoutes.getProxyExits, (c) => {
      try {
        return c.json(getProxyExitsOverview(injectedStore), 200)
      } catch (error) {
        return c.json(publicSystemError(error).body, 500)
      }
    })
    .openapi(proxyExitsRoutes.upsertProxyExit, (c) => {
      try {
        const body = c.req.valid("json")
        return c.json(upsertProxyExitItem(body, injectedStore), 200)
      } catch (error) {
        return respondError(c, error)
      }
    })
    .openapi(proxyExitsRoutes.deleteProxyExit, (c) => {
      try {
        const { id } = c.req.valid("param")
        return c.json({ message: deleteProxyExitItem(id, injectedStore) }, 200)
      } catch (error) {
        return respondError(c, error)
      }
    })
    .openapi(proxyExitsRoutes.probeProxyExits, async (c) => {
      try {
        const body = c.req.valid("json")
        return c.json(
          await probeProxyExitsByTarget(body.id, injectedStore),
          200
        )
      } catch (error) {
        return respondError(c, error)
      }
    })
    .openapi(proxyExitsRoutes.checkProxyExits, async (c) => {
      try {
        const body = c.req.valid("json")
        return c.json(
          await checkProxyExitsByTarget(body.id, injectedStore),
          200
        )
      } catch (error) {
        return respondError(c, error)
      }
    })
    .openapi(proxyExitsRoutes.applyProxyExits, async (c) => {
      try {
        return c.json(await applyProxyExitsToEngine(injectedStore), 200)
      } catch (error) {
        return respondError(c, error)
      }
    })
