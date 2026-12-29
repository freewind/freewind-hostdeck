import {
  type AppEnv,
  createDomainApp,
  respondPublicError,
} from "@server/common/hono"
import { androidQqRoutes } from "@shared/api-contract/routes/android-qq"
import { ApiPath } from "@shared/api-path"
import type { Hono } from "hono"
import {
  captureAndroidQqScreen,
  inspectAndroidQqOcr,
  listAndroidQqChats,
  listAndroidQqGroups,
  openAndroidQqChat,
  readAndroidQqMessages,
  readAndroidQqStatus,
  runAndroidQqAction,
  sendAndroidQqMessage,
} from "./service"

export const createAndroidQqApp = () =>
  createDomainApp()
    .openapi(androidQqRoutes.getAndroidQqStatus, async (c) => {
      const query = c.req.valid("query")
      return c.json(await readAndroidQqStatus(query.serial), 200)
    })
    .openapi(androidQqRoutes.listAndroidQqChats, async (c) => {
      const query = c.req.valid("query")
      try {
        return c.json(await listAndroidQqChats(query.serial), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidQqRoutes.listAndroidQqGroups, async (c) => {
      const query = c.req.valid("query")
      try {
        return c.json(
          await listAndroidQqGroups(query.serial, query.scrolls),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidQqRoutes.openAndroidQqChat, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await openAndroidQqChat(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidQqRoutes.getAndroidQqMessages, async (c) => {
      const query = c.req.valid("query")
      try {
        const scrollUp = query.scrollUp === "1" || query.scrollUp === "true"
        return c.json(await readAndroidQqMessages(query.serial, scrollUp), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidQqRoutes.sendAndroidQqMessage, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await sendAndroidQqMessage(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidQqRoutes.runAndroidQqAction, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await runAndroidQqAction(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidQqRoutes.inspectAndroidQqOcr, async (c) => {
      const query = c.req.valid("query")
      try {
        return c.json(await inspectAndroidQqOcr(query.serial), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })

/** 实时截屏为二进制 PNG，作为传输例外独立挂载。 */
export const registerAndroidQqScreenEndpoint = (apiApp: Hono<AppEnv>): void => {
  apiApp.get(ApiPath.androidQqScreen, async (c) => {
    const serial = c.req.query("serial")?.trim() || undefined
    try {
      const png = await captureAndroidQqScreen(serial)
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
