import {
  type AppHono,
  createDomainApp,
  respondCommonError,
  streamToWebResponse,
} from "@server/common/hono"
import { publicSystemError } from "@server/common/public-error"
import type { UrlcapExportFormat } from "@shared/api-contract"
import { URLCAP_EXPORT_FORMATS } from "@shared/api-contract"
import { urlcapRoutes } from "@shared/api-contract/routes/urlcap"
import { ApiPath } from "@shared/api-path"
import { createUrlcapService, type UrlcapService } from "./service"

export const createUrlcapApp = (
  service: UrlcapService = createUrlcapService()
) =>
  createDomainApp()
    .openapi(urlcapRoutes.getStatus, async (c) => {
      try {
        return c.json(await service.getStatus(), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(urlcapRoutes.getConfig, (c) => {
      try {
        return c.json(service.getConfig(), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(urlcapRoutes.updateConfig, async (c) => {
      try {
        return c.json(await service.updateConfig(c.req.valid("json")), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(urlcapRoutes.getStats, (c) => {
      try {
        return c.json(service.getStats(c.req.valid("query")), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(urlcapRoutes.listUrls, (c) => {
      try {
        return c.json(service.listUrls(c.req.valid("query")), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(urlcapRoutes.getUrlDetail, (c) => {
      try {
        return c.json(
          service.getUrlDetail(Number(c.req.valid("param").id)),
          200
        )
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(urlcapRoutes.clearUrls, (c) => {
      try {
        return c.json(service.clearUrls(c.req.valid("json").beforeDays), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(urlcapRoutes.downloadUrl, async (c) => {
      try {
        return c.json(await service.downloadUrl(c.req.valid("json")), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(urlcapRoutes.listDownloads, (c) => {
      try {
        return c.json(service.listDownloads(), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(urlcapRoutes.deleteDownload, (c) => {
      try {
        return c.json(service.deleteDownload(c.req.valid("query").path), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })

/**
 * 传输例外端点：CA 证书下载、已下载文件流式下载、URL 筛选结果导出（TXT/CSV/JSON）。
 */
export const registerUrlcapTransferEndpoints = (
  app: AppHono,
  service: UrlcapService = createUrlcapService()
): void => {
  app.get(ApiPath.urlcapCert, (c) => {
    try {
      const format = c.req.query("format") ?? "cer"
      const cert = service.readCertFile(format)
      return new Response(cert.bytes, {
        status: 200,
        headers: {
          "Content-Type": cert.contentType,
          "Content-Disposition": `attachment; filename="${cert.filename}"`,
          "Cache-Control": "no-store",
        },
      })
    } catch (error) {
      const mapped = publicSystemError(error)
      return c.json(mapped.body, mapped.status)
    }
  })

  app.get(ApiPath.urlcapDownloadFile, (c) => {
    try {
      const relPath = c.req.query("path") ?? ""
      const file = service.openDownloadStream(relPath)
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

  app.get(ApiPath.urlcapUrlsExport, (c) => {
    try {
      const rawFmt = (c.req.query("format") ?? "txt").toLowerCase()
      const format: UrlcapExportFormat = (
        URLCAP_EXPORT_FORMATS as readonly string[]
      ).includes(rawFmt)
        ? (rawFmt as UrlcapExportFormat)
        : "txt"
      const exported = service.exportUrls(format, {
        q: c.req.query("q"),
        host: c.req.query("host"),
        clientIp: c.req.query("clientIp"),
        method: c.req.query("method"),
        status: c.req.query("status"),
        contentType: c.req.query("contentType"),
        mediaKind: c.req.query("mediaKind"),
        hours: c.req.query("hours"),
        dedupe: c.req.query("dedupe") === "0" ? "0" : "1",
      })
      return new Response(exported.content, {
        status: 200,
        headers: {
          "Content-Type": exported.contentType,
          "Content-Disposition": `attachment; filename="${exported.filename}"`,
          "Cache-Control": "no-store",
        },
      })
    } catch (error) {
      const mapped = publicSystemError(error)
      return c.json(mapped.body, mapped.status)
    }
  })
}
