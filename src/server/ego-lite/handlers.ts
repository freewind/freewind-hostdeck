import { createDomainApp, respondPublicError } from "@server/common/hono"
import { egoLiteRoutes } from "@shared/api-contract/routes/ego-lite"
import { type EgoLiteService, getEgoLiteService } from "./service"

export const createEgoLiteApp = (
  service: EgoLiteService = getEgoLiteService()
) =>
  createDomainApp()
    .openapi(egoLiteRoutes.getStatus, async (c) => {
      try {
        return c.json(await service.getStatus(), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(egoLiteRoutes.createProfile, async (c) => {
      try {
        return c.json(
          await service.createProfile(c.req.valid("json").name),
          201
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(egoLiteRoutes.deleteProfile, async (c) => {
      try {
        return c.json(
          await service.deleteProfile(c.req.valid("param").profileId),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(egoLiteRoutes.listImportSources, async (c) => {
      try {
        return c.json({ sources: await service.listImportSources() }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(egoLiteRoutes.importProfile, async (c) => {
      try {
        return c.json(await service.importProfile(c.req.valid("json")), 201)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(egoLiteRoutes.openSpace, async (c) => {
      try {
        return c.json(await service.openSpace(c.req.valid("json")), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(egoLiteRoutes.closeSpace, async (c) => {
      try {
        return c.json(
          await service.closeSpace(c.req.valid("json").idOrName),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
