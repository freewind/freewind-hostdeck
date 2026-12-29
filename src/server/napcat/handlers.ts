import { requireAiPersona } from "@server/ai-personas/store"
import {
  type AppEnv,
  createDomainApp,
  respondPublicError,
} from "@server/common/hono"
import { publicSystemError } from "@server/common/public-error"
import { napcatRoutes } from "@shared/api-contract/routes/napcat"
import type { Context } from "hono"
import { generateNapcatAiCandidates } from "./ai"
import { napcatWsListener } from "./listener"
import {
  enableNapcatAutoLogin,
  readNapcatContacts,
  readNapcatMessages,
  readNapcatStatus,
  sendNapcatChatMessage,
} from "./service"
import { getNapcatStore, type NapcatStore } from "./store"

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

export const createNapcatApp = (injectedStore?: NapcatStore) => {
  const store = injectedStore ?? getNapcatStore()

  return createDomainApp()
    .openapi(napcatRoutes.listNapcatInstances, async (c) => {
      try {
        return c.json(await store.listInstances(), 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(napcatRoutes.getNapcatStatus, async (c) => {
      const { instance } = c.req.valid("query")
      try {
        return c.json(await readNapcatStatus(store, instance), 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(napcatRoutes.enableNapcatAutoLogin, async (c) => {
      const { instance } = c.req.valid("query")
      try {
        return c.json(await enableNapcatAutoLogin(store, instance), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(napcatRoutes.getNapcatSettings, async (c) => {
      const { instance } = c.req.valid("query")
      try {
        const container = await store.resolveContainer(instance)
        return c.json(store.getSettings(instance, container), 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(napcatRoutes.updateNapcatSettings, (c) => {
      const { instance } = c.req.valid("query")
      const body = c.req.valid("json")
      try {
        if (body.aiPersonaId.trim()) {
          requireAiPersona(body.aiPersonaId.trim())
        }
        const updated = store.updateSettings(body, instance)
        if (!injectedStore) {
          napcatWsListener.reload(instance)
        }
        return c.json(updated, 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(napcatRoutes.listNapcatContacts, async (c) => {
      const { instance } = c.req.valid("query")
      try {
        return c.json(await readNapcatContacts(store, instance), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(napcatRoutes.listNapcatMessages, async (c) => {
      const query = c.req.valid("query")
      try {
        return c.json(
          await readNapcatMessages(query, store, query.instance),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(napcatRoutes.sendNapcatMessage, async (c) => {
      const { instance } = c.req.valid("query")
      const body = c.req.valid("json")
      try {
        return c.json(await sendNapcatChatMessage(body, store, instance), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(napcatRoutes.generateNapcatAiReply, async (c) => {
      const { instance } = c.req.valid("query")
      const body = c.req.valid("json")
      try {
        return c.json(
          await generateNapcatAiCandidates(body, store, instance),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
}
