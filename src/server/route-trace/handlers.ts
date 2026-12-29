import { type AppEnv, createDomainApp } from "@server/common/hono"
import { publicSystemError } from "@server/common/public-error"
import type { HostStore } from "@server/hosts/store"
import { routeTraceRoutes } from "@shared/api-contract/routes/route-trace"
import type { Context } from "hono"
import {
  getRouteTraceOverview,
  probeRouteTraceExit,
  runRouteTrace,
} from "./service"
import { getRouteTraceStore, type RouteTraceStore } from "./store"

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

export const createRouteTraceApp = (injected?: {
  hosts?: HostStore
  store?: RouteTraceStore
}) =>
  createDomainApp()
    .openapi(routeTraceRoutes.getRouteTraceOverview, async (c) => {
      try {
        return c.json(
          await getRouteTraceOverview(injected?.hosts, injected?.store),
          200
        )
      } catch (error) {
        return c.json(publicSystemError(error).body, 500)
      }
    })
    .openapi(routeTraceRoutes.runRouteTrace, async (c) => {
      try {
        const body = c.req.valid("json")
        return c.json(
          await runRouteTrace(body, injected?.hosts, injected?.store),
          200
        )
      } catch (error) {
        return respondError(c, error)
      }
    })
    .openapi(routeTraceRoutes.probeRouteTraceExit, async (c) => {
      try {
        return c.json(await probeRouteTraceExit(injected?.store), 200)
      } catch (error) {
        return respondError(c, error)
      }
    })
    .openapi(routeTraceRoutes.getRouteTraceHistory, (c) => {
      try {
        const store = injected?.store ?? getRouteTraceStore()
        return c.json({ items: store.listHistory() }, 200)
      } catch (error) {
        return c.json(publicSystemError(error).body, 500)
      }
    })
    .openapi(routeTraceRoutes.clearRouteTraceHistory, (c) => {
      try {
        const store = injected?.store ?? getRouteTraceStore()
        store.clearHistory()
        return c.json({ message: "已清空线路诊断历史记录" }, 200)
      } catch (error) {
        return c.json(publicSystemError(error).body, 500)
      }
    })
