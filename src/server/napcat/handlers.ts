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
  kickNapcatGroupMember,
  leaveNapcatGroup,
  readNapcatContacts,
  readNapcatGroupInfo,
  readNapcatGroupMembers,
  readNapcatMessages,
  readNapcatProfile,
  readNapcatStatus,
  recallNapcatMessage,
  sendNapcatChatMessage,
  sendNapcatGroupNotice,
  setNapcatFriendRemark,
  setNapcatGroupAdmin,
  setNapcatGroupBan,
  setNapcatGroupCard,
  setNapcatGroupName,
  setNapcatGroupWholeBan,
  setNapcatOnlineStatus,
  updateNapcatAvatar,
  updateNapcatProfile,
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
    .openapi(napcatRoutes.recallNapcatMessage, async (c) => {
      const { instance } = c.req.valid("query")
      const { messageId } = c.req.valid("json")
      try {
        return c.json(
          await recallNapcatMessage(messageId, store, instance),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(napcatRoutes.getNapcatProfile, async (c) => {
      const { instance, userId } = c.req.valid("query")
      try {
        return c.json(await readNapcatProfile(userId, store, instance), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(napcatRoutes.updateNapcatProfile, async (c) => {
      const { instance } = c.req.valid("query")
      const body = c.req.valid("json")
      try {
        return c.json(await updateNapcatProfile(body, store, instance), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(napcatRoutes.updateNapcatAvatar, async (c) => {
      const { instance } = c.req.valid("query")
      const { file } = c.req.valid("json")
      try {
        return c.json(await updateNapcatAvatar(file, store, instance), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(napcatRoutes.setNapcatOnlineStatus, async (c) => {
      const { instance } = c.req.valid("query")
      const { status } = c.req.valid("json")
      try {
        return c.json(await setNapcatOnlineStatus(status, store, instance), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(napcatRoutes.setNapcatFriendRemark, async (c) => {
      const { instance } = c.req.valid("query")
      const { userId, remark } = c.req.valid("json")
      try {
        return c.json(
          await setNapcatFriendRemark(userId, remark, store, instance),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(napcatRoutes.getNapcatGroupInfo, async (c) => {
      const { instance } = c.req.valid("query")
      const { groupId } = c.req.valid("param")
      try {
        return c.json(await readNapcatGroupInfo(groupId, store, instance), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(napcatRoutes.setNapcatGroupName, async (c) => {
      const { instance } = c.req.valid("query")
      const { groupId } = c.req.valid("param")
      const { groupName } = c.req.valid("json")
      try {
        return c.json(
          await setNapcatGroupName(groupId, groupName, store, instance),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(napcatRoutes.setNapcatGroupWholeBan, async (c) => {
      const { instance } = c.req.valid("query")
      const { groupId } = c.req.valid("param")
      const { enable } = c.req.valid("json")
      try {
        return c.json(
          await setNapcatGroupWholeBan(groupId, enable, store, instance),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(napcatRoutes.sendNapcatGroupNotice, async (c) => {
      const { instance } = c.req.valid("query")
      const { groupId } = c.req.valid("param")
      const { content } = c.req.valid("json")
      try {
        return c.json(
          await sendNapcatGroupNotice(groupId, content, store, instance),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(napcatRoutes.leaveNapcatGroup, async (c) => {
      const { instance } = c.req.valid("query")
      const { groupId } = c.req.valid("param")
      const { isDismiss } = c.req.valid("json")
      try {
        return c.json(
          await leaveNapcatGroup(groupId, isDismiss, store, instance),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(napcatRoutes.listNapcatGroupMembers, async (c) => {
      const { instance } = c.req.valid("query")
      const { groupId } = c.req.valid("param")
      try {
        return c.json(
          await readNapcatGroupMembers(groupId, store, instance),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(napcatRoutes.setNapcatGroupCard, async (c) => {
      const { instance } = c.req.valid("query")
      const { groupId, userId } = c.req.valid("param")
      const { card } = c.req.valid("json")
      try {
        return c.json(
          await setNapcatGroupCard(groupId, userId, card, store, instance),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(napcatRoutes.setNapcatGroupBan, async (c) => {
      const { instance } = c.req.valid("query")
      const { groupId, userId } = c.req.valid("param")
      const { duration } = c.req.valid("json")
      try {
        return c.json(
          await setNapcatGroupBan(groupId, userId, duration, store, instance),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(napcatRoutes.setNapcatGroupAdmin, async (c) => {
      const { instance } = c.req.valid("query")
      const { groupId, userId } = c.req.valid("param")
      const { enable } = c.req.valid("json")
      try {
        return c.json(
          await setNapcatGroupAdmin(groupId, userId, enable, store, instance),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(napcatRoutes.kickNapcatGroupMember, async (c) => {
      const { instance } = c.req.valid("query")
      const { groupId, userId } = c.req.valid("param")
      const { rejectAddRequest } = c.req.valid("json")
      try {
        return c.json(
          await kickNapcatGroupMember(
            groupId,
            userId,
            rejectAddRequest,
            store,
            instance
          ),
          200
        )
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
