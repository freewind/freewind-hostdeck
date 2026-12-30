import {
  type AppEnv,
  createDomainApp,
  respondPublicError,
} from "@server/common/hono"
import { linuxQqRoutes } from "@shared/api-contract/routes/linux-qq"
import { ApiPath } from "@shared/api-path"
import type { Hono } from "hono"
import {
  captureLinuxQqScreenPng,
  createLinuxQqInstance,
  inspectLinuxQqOcr,
  listLinuxQqContacts,
  listLinuxQqHistory,
  listLinuxQqInstances,
  listLinuxQqSessions,
  openLinuxQqChat,
  readLinuxQqLogs,
  runLinuxQqAction,
  runLinuxQqInput,
  searchLinuxQqContacts,
  sendLinuxQqClipboard,
  sendLinuxQqMessage,
  suggestLinuxQqAiReply,
  syncLinuxQqHistory,
  updateLinuxQqMeta,
} from "./service"
import type { LinuxQqStore } from "./store"

export const createLinuxQqApp = (store?: LinuxQqStore) =>
  createDomainApp()
    .openapi(linuxQqRoutes.listLinuxQqInstances, async (c) => {
      try {
        return c.json(await listLinuxQqInstances(store), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(linuxQqRoutes.createLinuxQqInstance, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await createLinuxQqInstance(body, store), 201)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(linuxQqRoutes.runLinuxQqAction, async (c) => {
      const { name } = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(await runLinuxQqAction(name, body, store), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(linuxQqRoutes.updateLinuxQqMeta, async (c) => {
      const { name } = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(await updateLinuxQqMeta(name, body, store), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(linuxQqRoutes.getLinuxQqLogs, async (c) => {
      const { name } = c.req.valid("param")
      const query = c.req.valid("query")
      try {
        return c.json(await readLinuxQqLogs(name, query.tail), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(linuxQqRoutes.inspectLinuxQqOcr, async (c) => {
      const { name } = c.req.valid("param")
      try {
        return c.json(await inspectLinuxQqOcr(name), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(linuxQqRoutes.sendLinuxQqClipboard, async (c) => {
      const { name } = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(await sendLinuxQqClipboard(name, body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(linuxQqRoutes.runLinuxQqInput, async (c) => {
      const { name } = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(await runLinuxQqInput(name, body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(linuxQqRoutes.suggestLinuxQqAiReply, async (c) => {
      const { name } = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(await suggestLinuxQqAiReply(name, body, store), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(linuxQqRoutes.listLinuxQqSessions, async (c) => {
      const { name } = c.req.valid("param")
      try {
        return c.json(await listLinuxQqSessions(name), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(linuxQqRoutes.listLinuxQqContacts, async (c) => {
      const { name } = c.req.valid("param")
      try {
        return c.json(await listLinuxQqContacts(name), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(linuxQqRoutes.searchLinuxQqContacts, async (c) => {
      const { name } = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(await searchLinuxQqContacts(name, body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(linuxQqRoutes.openLinuxQqChat, async (c) => {
      const { name } = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(await openLinuxQqChat(name, body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(linuxQqRoutes.sendLinuxQqMessage, async (c) => {
      const { name } = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(await sendLinuxQqMessage(name, body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(linuxQqRoutes.syncLinuxQqHistory, async (c) => {
      const { name } = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(await syncLinuxQqHistory(name, body, store), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(linuxQqRoutes.listLinuxQqHistory, async (c) => {
      const { name } = c.req.valid("param")
      const query = c.req.valid("query")
      try {
        return c.json(await listLinuxQqHistory(name, query, store), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })

/** 实时截屏为二进制 PNG，作为传输例外独立挂载。 */
export const registerLinuxQqScreenEndpoint = (apiApp: Hono<AppEnv>): void => {
  apiApp.get(ApiPath.linuxQqScreen, async (c) => {
    const name = c.req.param("name")?.trim() ?? ""
    if (!name) {
      return c.json({ message: "缺少实例名称" }, 400)
    }
    try {
      const png = await captureLinuxQqScreenPng(name)
      return new Response(new Uint8Array(png), {
        status: 200,
        headers: {
          "content-type": "image/png",
          "cache-control": "no-store",
        },
      })
    } catch (error) {
      return respondPublicError(c, error)
    }
  })
}
