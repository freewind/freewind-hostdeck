import { createDomainApp, respondPublicError } from "@server/common/hono"
import { googleRoutes } from "@shared/api-contract/routes/google"
import {
  type GoogleServiceDeps,
  getGoogleCredentialsOverview,
  inspectGoogleCredential,
  readGoogleCredentialSecret,
} from "./service"

export const createGoogleApp = (deps?: GoogleServiceDeps) =>
  createDomainApp()
    .openapi(googleRoutes.getGoogleCredentials, async (c) => {
      try {
        return c.json(await getGoogleCredentialsOverview(deps), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(googleRoutes.readGoogleCredentialSecret, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await readGoogleCredentialSecret(body, deps), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(googleRoutes.inspectGoogleCredential, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await inspectGoogleCredential(body, deps), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
