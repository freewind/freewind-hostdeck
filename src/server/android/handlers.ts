import {
  type AppEnv,
  createDomainApp,
  respondPublicError,
} from "@server/common/hono"
import { publicSystemError } from "@server/common/public-error"
import { androidRoutes } from "@shared/api-contract/routes/android"
import type { Context } from "hono"
import {
  createAvd,
  launchRedroidScrcpy,
  performAvdAction,
  performRedroidContainerAction,
  performRedroidVmAction,
  readAndroidOverview,
  readAvdLogs,
  readAvdsList,
  readRedroidLogs,
  readRedroidStatus,
  startRedroidContainer,
} from "./service"

const failRead = (c: Context<AppEnv>, error: unknown) => {
  const mapped = publicSystemError(error)
  switch (mapped.status) {
    case 400:
      return c.json(mapped.body, 400)
    case 403:
      return c.json(mapped.body, 403)
    case 404:
      return c.json(mapped.body, 404)
    case 409:
    case 500:
      return c.json(mapped.body, 500)
  }
}

export const createAndroidApp = () =>
  createDomainApp()
    .openapi(androidRoutes.getAndroidOverview, async (c) => {
      try {
        return c.json(await readAndroidOverview(), 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(androidRoutes.listAndroidAvds, async (c) => {
      try {
        return c.json(await readAvdsList(), 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(androidRoutes.createAndroidAvd, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await createAvd(body), 201)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.actOnAndroidAvd, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await performAvdAction(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.getAndroidAvdLogs, async (c) => {
      const { name, lines } = c.req.valid("query")
      try {
        return c.json(readAvdLogs(name, lines), 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(androidRoutes.getAndroidRedroid, async (c) => {
      try {
        return c.json(await readRedroidStatus(), 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(androidRoutes.actOnAndroidRedroidVm, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await performRedroidVmAction(body.action), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.startAndroidRedroidContainer, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await startRedroidContainer(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.actOnAndroidRedroidContainer, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await performRedroidContainerAction(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.viewAndroidRedroidContainer, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await launchRedroidScrcpy(body.id), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.getAndroidRedroidLogs, async (c) => {
      const { id, lines } = c.req.valid("query")
      try {
        return c.json(await readRedroidLogs(id, lines), 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
