import {
  type AppHono,
  createDomainApp,
  respondPublicError,
  streamToWebResponse,
} from "@server/common/hono"
import { publicSystemError } from "@server/common/public-error"
import { mediaExportRoutes } from "@shared/api-contract/routes/media-export"
import { ApiPath } from "@shared/api-path"
import { getMediaExportService, type MediaExportService } from "./service"

export const createMediaExportApp = (
  service: MediaExportService = getMediaExportService()
) =>
  createDomainApp()
    .openapi(mediaExportRoutes.getStatus, async (c) => {
      try {
        return c.json(await service.getStatus(), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaExportRoutes.connectDevice, async (c) => {
      try {
        return c.json(
          await service.connectDevice(c.req.valid("json").address),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaExportRoutes.updateSettings, (c) => {
      try {
        return c.json(service.updateSettings(c.req.valid("json")), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaExportRoutes.syncLocal, async (c) => {
      try {
        return c.json(await service.syncLocalFiles(), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaExportRoutes.listSodaPlaylists, (c) => {
      try {
        return c.json({ items: service.listSodaPlaylists() }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaExportRoutes.deleteSodaPlaylists, (c) => {
      try {
        const body = c.req.valid("json")
        return c.json(
          service.deleteSodaPlaylists(body.names, Boolean(body.deleteFiles)),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaExportRoutes.listSodaTracks, (c) => {
      try {
        return c.json(
          { items: service.listSodaTracks(c.req.valid("query")) },
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaExportRoutes.scanSoda, async (c) => {
      try {
        return c.json(
          await service.startSodaScan(c.req.valid("json").deviceSerial),
          202
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaExportRoutes.exportSoda, async (c) => {
      try {
        return c.json(await service.startSodaExport(c.req.valid("json")), 202)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaExportRoutes.getDouyinBrowserStatus, async (c) => {
      try {
        return c.json(await service.getDouyinBrowserStatus(), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaExportRoutes.createDouyinProfile, async (c) => {
      try {
        return c.json(
          await service.createDouyinProfile(c.req.valid("json").name),
          201
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaExportRoutes.openDouyinBrowser, async (c) => {
      try {
        return c.json(await service.openDouyinBrowser(), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaExportRoutes.checkDouyinBrowser, async (c) => {
      try {
        return c.json(await service.checkDouyinBrowser(), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaExportRoutes.listDouyinItems, (c) => {
      try {
        return c.json(
          { items: service.listDouyinItems(c.req.valid("query")) },
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaExportRoutes.scanDouyin, async (c) => {
      try {
        return c.json(await service.startDouyinScan(c.req.valid("json")), 202)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaExportRoutes.addDouyinLinks, async (c) => {
      try {
        return c.json(
          await service.addDouyinLinks(c.req.valid("json").text),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaExportRoutes.exportDouyin, (c) => {
      try {
        return c.json(service.startDouyinExport(c.req.valid("json")), 202)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaExportRoutes.deleteDouyinItem, (c) => {
      try {
        const { awemeId } = c.req.valid("param")
        const deleteFile = c.req.valid("query").deleteFile === "1"
        return c.json(service.deleteDouyinItem(awemeId, deleteFile), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaExportRoutes.listJobs, (c) => {
      try {
        return c.json(service.listJobs(), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaExportRoutes.cancelJob, (c) => {
      try {
        return c.json(service.cancelJob(c.req.valid("param").id), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })

/** 传输例外端点：流式下载已导出的本地音视频文件（受导出目录边界校验）。 */
export const registerMediaExportTransferEndpoints = (
  app: AppHono,
  service: MediaExportService = getMediaExportService()
): void => {
  app.get(ApiPath.mediaExportFile, (c) => {
    try {
      const targetPath = c.req.query("path") ?? ""
      const file = service.openExportedFileStream(targetPath)
      return streamToWebResponse(file.stream, 200, {
        "Content-Type": file.contentType,
        "Content-Length": String(file.size),
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      })
    } catch (error) {
      const mapped = publicSystemError(error)
      return c.json(mapped.body, mapped.status)
    }
  })

  app.get(ApiPath.mediaExportJobScreenshot, (c) => {
    try {
      const jobId = c.req.param("id") ?? ""
      const file = service.openJobScreenshotStream(jobId)
      return streamToWebResponse(file.stream, 200, {
        "Content-Type": file.contentType,
        "Content-Length": String(file.size),
        "Cache-Control": "no-store",
      })
    } catch (error) {
      const mapped = publicSystemError(error)
      return c.json(mapped.body, mapped.status)
    }
  })
}
