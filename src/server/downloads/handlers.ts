import {
  type AppHono,
  createDomainApp,
  respondCommonError,
  respondPublicError,
} from "@server/common/hono"
import { PublicOperationError } from "@server/common/public-error"
import { downloadsRoutes } from "@shared/api-contract/routes/downloads"
import { ApiPath } from "@shared/api-path"
import { describeError } from "@shared/format"
import { type DownloadsService, getDownloadsService } from "./service"

const mapDownloadsError = (error: unknown): unknown => {
  const msg = describeError(error)
  if (msg.includes("不存在") || msg.includes("未找到")) {
    return new PublicOperationError(404, msg)
  }
  if (msg.includes("已存在")) {
    return new PublicOperationError(409, msg)
  }
  if (
    msg.includes("不能为空") ||
    msg.includes("不是有效") ||
    msg.includes("缺少") ||
    msg.includes("暂不支持") ||
    msg.includes("解析失败") ||
    msg.includes("未安装") ||
    msg.includes("未检测到") ||
    msg.includes("不支持") ||
    msg.includes("请至少") ||
    msg.includes("未设置")
  ) {
    return new PublicOperationError(400, msg)
  }
  return error
}

export const createDownloadsApp = (
  service: DownloadsService = getDownloadsService()
) =>
  createDomainApp()
    .openapi(downloadsRoutes.getDownloadsOverview, async (c) => {
      try {
        return c.json(await service.getOverview(), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(downloadsRoutes.listDownloadEngines, async (c) => {
      try {
        return c.json({ engines: await service.getEngines() }, 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(downloadsRoutes.getDownloadSettings, (c) => {
      try {
        return c.json(service.getSettings(), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(downloadsRoutes.updateDownloadSettings, (c) => {
      try {
        const body = c.req.valid("json")
        return c.json(service.updateSettings(body), 200)
      } catch (error) {
        return respondPublicError(c, mapDownloadsError(error))
      }
    })
    .openapi(downloadsRoutes.listDownloadGroups, (c) => {
      try {
        return c.json({ groups: service.listGroups() }, 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(downloadsRoutes.createDownloadGroup, (c) => {
      try {
        const body = c.req.valid("json")
        return c.json(service.createGroup(body), 201)
      } catch (error) {
        return respondPublicError(c, mapDownloadsError(error))
      }
    })
    .openapi(downloadsRoutes.updateDownloadGroup, (c) => {
      try {
        const { id } = c.req.valid("param")
        const body = c.req.valid("json")
        return c.json(service.updateGroup(id, body), 200)
      } catch (error) {
        return respondPublicError(c, mapDownloadsError(error))
      }
    })
    .openapi(downloadsRoutes.deleteDownloadGroup, (c) => {
      try {
        const { id } = c.req.valid("param")
        service.deleteGroup(id)
        return c.json({ message: "分组已删除，组内资源已保留为未分组" }, 200)
      } catch (error) {
        return respondPublicError(c, mapDownloadsError(error))
      }
    })
    .openapi(downloadsRoutes.syncDownloadGroup, async (c) => {
      try {
        const { id } = c.req.valid("param")
        return c.json(await service.syncGroup(id), 202)
      } catch (error) {
        return respondPublicError(c, mapDownloadsError(error))
      }
    })
    .openapi(downloadsRoutes.listDownloadResources, (c) => {
      try {
        const query = c.req.valid("query")
        return c.json(service.listResources(query), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(downloadsRoutes.addDownloadResources, async (c) => {
      try {
        const body = c.req.valid("json")
        return c.json(await service.addResources(body), 201)
      } catch (error) {
        return respondPublicError(c, mapDownloadsError(error))
      }
    })
    .openapi(downloadsRoutes.getDownloadResource, (c) => {
      try {
        const { id } = c.req.valid("param")
        const item = service.getResource(id)
        if (!item) {
          return c.json({ message: "资源不存在" }, 404)
        }
        return c.json(item, 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(downloadsRoutes.updateDownloadResource, (c) => {
      try {
        const { id } = c.req.valid("param")
        const body = c.req.valid("json")
        return c.json(service.updateResource(id, body), 200)
      } catch (error) {
        return respondPublicError(c, mapDownloadsError(error))
      }
    })
    .openapi(downloadsRoutes.deleteDownloadResource, (c) => {
      try {
        const { id } = c.req.valid("param")
        const query = c.req.valid("query")
        const deleteFile =
          query.deleteFile === "1" || query.deleteFile === "true"
        const res = service.deleteResource(id, deleteFile)
        return c.json(
          {
            message: res.deletedFile
              ? "已删除索引与本地文件"
              : "已从索引库移除",
            deletedFile: res.deletedFile,
          },
          200
        )
      } catch (error) {
        return respondPublicError(c, mapDownloadsError(error))
      }
    })
    .openapi(downloadsRoutes.startDownloadResource, async (c) => {
      try {
        const { id } = c.req.valid("param")
        return c.json(await service.startDownloadResource(id), 202)
      } catch (error) {
        return respondPublicError(c, mapDownloadsError(error))
      }
    })
    .openapi(downloadsRoutes.importDouyinManifest, (c) => {
      try {
        const body = c.req.valid("json")
        return c.json(service.importDouyinManifest(body.groupId ?? null), 200)
      } catch (error) {
        return respondPublicError(c, mapDownloadsError(error))
      }
    })
    .openapi(downloadsRoutes.listDownloadTasks, (c) => {
      try {
        const query = c.req.valid("query")
        return c.json({ tasks: service.listTasks(query.limit) }, 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(downloadsRoutes.cancelDownloadTask, (c) => {
      try {
        const { id } = c.req.valid("param")
        return c.json(service.cancelTask(id), 200)
      } catch (error) {
        return respondPublicError(c, mapDownloadsError(error))
      }
    })
    .openapi(downloadsRoutes.clearFinishedDownloadTasks, (c) => {
      try {
        const count = service.clearFinishedTasks()
        return c.json({ message: `已清理 ${count} 条已结束任务`, count }, 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(downloadsRoutes.getDownloadsSync, (c) => {
      try {
        return c.json(service.buildSyncSnapshot(), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(downloadsRoutes.putDownloadsSync, (c) => {
      try {
        const body = c.req.valid("json")
        const result = service.applySyncSnapshot(
          body.snapshot,
          body.expectedDigest
        )
        if (!result.ok) {
          return c.json(
            { message: result.message, digest: result.digest },
            result.status
          )
        }
        return c.json(
          {
            applied: result.applied,
            previousDigest: result.previousDigest,
            digest: result.digest,
            groupCount: result.groupCount,
            resourceCount: result.resourceCount,
          },
          200
        )
      } catch (error) {
        return respondPublicError(c, mapDownloadsError(error))
      }
    })

export const registerDownloadsTransferEndpoints = (
  app: AppHono,
  service: DownloadsService = getDownloadsService()
): void => {
  app.post(ApiPath.downloadsResourceTorrentUpload, async (c) => {
    try {
      const form = await c.req.formData()
      const files = form.getAll("files")
      const single = form.get("file")
      const allFiles = [...files, ...(single ? [single] : [])].filter(
        (item): item is File => item instanceof File
      )
      if (allFiles.length === 0) {
        return c.json({ message: "请上传至少一个 .torrent 文件" }, 400)
      }

      const groupIdRaw = form.get("groupId")
      const groupId =
        typeof groupIdRaw === "string" &&
        groupIdRaw.trim() &&
        groupIdRaw !== "none"
          ? groupIdRaw.trim()
          : null
      const tagsRaw = form.get("tags")
      const tags =
        typeof tagsRaw === "string" && tagsRaw.trim()
          ? tagsRaw
              .split(/[,，\n]/)
              .map((s) => s.trim())
              .filter(Boolean)
          : []
      const notesRaw = form.get("notes")
      const notes = typeof notesRaw === "string" ? notesRaw : ""

      const created = []
      const duplicates = []
      const failed = []

      for (const file of allFiles) {
        try {
          const buffer = Buffer.from(await file.arrayBuffer())
          const res = service.addTorrentFile({
            buffer,
            originalName: file.name,
            groupId,
            tags,
            notes,
          })
          if (res.duplicate) duplicates.push(res.item)
          else created.push(res.item)
        } catch (err) {
          failed.push({ name: file.name, reason: describeError(err) })
        }
      }

      return c.json({ created, duplicates, failed }, 201)
    } catch (error) {
      return respondPublicError(c, mapDownloadsError(error))
    }
  })

  app.get(ApiPath.downloadsResourceTorrentFile, (c) => {
    const torrent = service.getTorrentFile(c.req.param("id"))
    if (!torrent) {
      return c.json({ message: "该资源没有本地保存的 .torrent 文件" }, 404)
    }
    const encoded = encodeURIComponent(torrent.filename)
    return new Response(new Uint8Array(torrent.buffer), {
      status: 200,
      headers: {
        "content-type": "application/x-bittorrent",
        "content-disposition": `attachment; filename="resource.torrent"; filename*=UTF-8''${encoded}`,
      },
    })
  })
}
