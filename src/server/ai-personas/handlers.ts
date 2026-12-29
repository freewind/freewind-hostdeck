import { createDomainApp, respondPublicError } from "@server/common/hono"
import { aiPersonasRoutes } from "@shared/api-contract/routes/ai-personas"
import { type AiPersonaStore, getAiPersonaStore } from "./store"

export const createAiPersonasApp = (injectedStore?: AiPersonaStore) => {
  const store = injectedStore ?? getAiPersonaStore()
  return createDomainApp()
    .openapi(aiPersonasRoutes.listAiPersonas, (c) => {
      try {
        return c.json({ personas: store.list() }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiPersonasRoutes.getAiPersona, (c) => {
      const params = c.req.valid("param")
      try {
        return c.json(store.require(params.personaId), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiPersonasRoutes.createAiPersona, (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(store.create(body), 201)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiPersonasRoutes.updateAiPersona, (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(store.update(params.personaId, body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(aiPersonasRoutes.deleteAiPersona, (c) => {
      const params = c.req.valid("param")
      try {
        store.delete(params.personaId)
        return c.body(null, 204)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
}
