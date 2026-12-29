import {
  type AppHono,
  createDomainApp,
  respondPublicError,
} from "@server/common/hono"
import {
  PublicOperationError,
  publicSystemError,
} from "@server/common/public-error"
import {
  CHAT_EXPORT_FORMATS,
  CHAT_EXPORT_MODES,
  type ChatExportFormat,
  type ChatExportMode,
} from "@shared/api-contract"
import { chatExportRoutes } from "@shared/api-contract/routes/chat-export"
import { ApiPath } from "@shared/api-path"
import { type ChatExportQqService, getChatExportQqService } from "./qq-service"

export const createChatExportApp = (
  qqService: ChatExportQqService = getChatExportQqService()
) =>
  createDomainApp()
    .openapi(chatExportRoutes.getQqStatus, async (c) => {
      try {
        return c.json(await qqService.getStatus(), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(chatExportRoutes.syncQq, async (c) => {
      try {
        return c.json(
          await qqService.sync(c.req.valid("json").deviceSerial),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(chatExportRoutes.listQqGroups, (c) => {
      try {
        return c.json(qqService.listGroups(c.req.valid("query").q), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(chatExportRoutes.listQqMessages, (c) => {
      try {
        const { groupCode } = c.req.valid("param")
        const query = c.req.valid("query")
        return c.json(
          qqService.listMessages(groupCode, {
            q: query.q,
            limit: query.limit,
            offset: query.offset,
            order: query.order,
            onlyNew: query.onlyNew === "1",
          }),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(chatExportRoutes.startQqScroll, async (c) => {
      try {
        const { groupCode } = c.req.valid("param")
        const body = c.req.valid("json")
        return c.json(await qqService.startScrollJob(groupCode, body), 202)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(chatExportRoutes.resetQqCursor, (c) => {
      try {
        const { groupCode } = c.req.valid("param")
        return c.json(qqService.resetCursor(groupCode), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(chatExportRoutes.listQqJobs, (c) => {
      try {
        return c.json(qqService.listJobs(), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(chatExportRoutes.cancelQqJob, (c) => {
      try {
        return c.json(qqService.cancelJob(c.req.valid("param").id), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })

/** 传输例外端点：导出指定 QQ 群聊记录为可下载文件（md / json / txt / csv，支持全量/增量）。 */
export const registerChatExportDownloadEndpoints = (
  app: AppHono,
  qqService: ChatExportQqService = getChatExportQqService()
): void => {
  app.get(ApiPath.chatExportQqDownload, (c) => {
    try {
      const groupCode = c.req.param("groupCode") ?? ""
      if (!/^\d{4,15}$/.test(groupCode)) {
        throw new PublicOperationError(400, "群号必须为 4 到 15 位数字")
      }
      const rawFormat = (c.req.query("format") ?? "md").trim().toLowerCase()
      if (!CHAT_EXPORT_FORMATS.includes(rawFormat as ChatExportFormat)) {
        throw new PublicOperationError(
          400,
          `不支持的导出格式：${rawFormat}（支持 ${CHAT_EXPORT_FORMATS.join(", ")}）`
        )
      }
      const rawMode = (c.req.query("mode") ?? "full").trim().toLowerCase()
      if (!CHAT_EXPORT_MODES.includes(rawMode as ChatExportMode)) {
        throw new PublicOperationError(
          400,
          `不支持的导出模式：${rawMode}（支持 ${CHAT_EXPORT_MODES.join(", ")}）`
        )
      }
      const q = c.req.query("q")
      const exported = qqService.buildGroupExport(
        groupCode,
        rawFormat as ChatExportFormat,
        {
          mode: rawMode as ChatExportMode,
          q,
        }
      )
      return new Response(exported.content, {
        status: 200,
        headers: {
          "Content-Type": exported.contentType,
          "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(exported.filename)}`,
          "X-Exported-Count": String(exported.exportedCount),
          "X-Export-Mode": rawMode,
          "X-Cursor-Updated": exported.cursorUpdated ? "1" : "0",
          "Cache-Control": "no-store",
        },
      })
    } catch (error) {
      const mapped = publicSystemError(error)
      return c.json(mapped.body, mapped.status)
    }
  })
}
