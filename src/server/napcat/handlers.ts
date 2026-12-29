import {
  type AppEnv,
  createDomainApp,
  respondPublicError,
} from "@server/common/hono"
import { publicSystemError } from "@server/common/public-error"
import { napcatRoutes } from "@shared/api-contract/routes/napcat"
import type { Context } from "hono"
import { runNapcatAiReply } from "./ai"
import { napcatWsListener } from "./listener"
import {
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
    .openapi(napcatRoutes.getNapcatStatus, async (c) => {
      try {
        return c.json(await readNapcatStatus(store), 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(napcatRoutes.getNapcatSettings, (c) => {
      try {
        return c.json(store.getSettings(), 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(napcatRoutes.updateNapcatSettings, (c) => {
      const body = c.req.valid("json")
      try {
        const updated = store.updateSettings(body)
        if (!injectedStore) {
          napcatWsListener.reload()
        }
        return c.json(updated, 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(napcatRoutes.listNapcatContacts, async (c) => {
      try {
        return c.json(await readNapcatContacts(store), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(napcatRoutes.listNapcatMessages, async (c) => {
      const query = c.req.valid("query")
      try {
        return c.json(await readNapcatMessages(query, store), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(napcatRoutes.sendNapcatMessage, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await sendNapcatChatMessage(body, store), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(napcatRoutes.generateNapcatAiReply, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await runNapcatAiReply(body, store), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
}
