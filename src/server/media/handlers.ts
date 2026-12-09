import { existsSync, lstatSync, realpathSync } from "node:fs"
import path from "node:path"
import { createDomainApp, respondPublicError } from "@server/common/hono"
import { PublicOperationError } from "@server/common/public-error"
import { mediaRoutes } from "@shared/api-contract/routes/media"
import { scanKindLibrary } from "./scanner"
import type { MediaStore } from "./store"
import { deleteMediaItemsSafe } from "./transfer"

export const createMediaApp = (store: MediaStore) =>
  createDomainApp()
    .openapi(mediaRoutes.getMediaLibrary, (c) => {
      const params = c.req.valid("param")
      try {
        const folders = store.listFolders(params.kind)
        const { items, lastScannedAt } = store.listItems(params.kind)
        return c.json(
          {
            kind: params.kind,
            folders,
            items,
            lastScannedAt,
          },
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.addMediaFolder, (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        const resolved = path.resolve(body.path)
        if (!existsSync(resolved)) {
          throw new PublicOperationError(404, `目录不存在：${resolved}`)
        }
        const lst = lstatSync(resolved)
        if (lst.isSymbolicLink() || !lst.isDirectory()) {
          throw new PublicOperationError(400, "只支持添加真实存在的普通目录")
        }
        const real = realpathSync(resolved)
        if (store.findFolderByPath(params.kind, real)) {
          throw new PublicOperationError(409, `目录已添加：${real}`)
        }
        const label = body.label?.trim() || path.basename(real) || real
        const created = store.addFolder(params.kind, real, label)
        return c.json(created, 201)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.deleteMediaFolder, (c) => {
      const params = c.req.valid("param")
      try {
        const removed = store.deleteFolder(params.kind, params.folderId)
        if (!removed) {
          throw new PublicOperationError(404, "目录不存在")
        }
        return c.json({ message: "已移除目录及其缓存索引" }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.scanMediaLibrary, async (c) => {
      const params = c.req.valid("param")
      try {
        const result = await scanKindLibrary(store, params.kind)
        return c.json(
          {
            kind: params.kind,
            scannedCount: result.items.length,
            folderCount: result.folderCount,
            scannedAt: result.scannedAt,
            items: result.items,
          },
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.deleteMediaItems, (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(deleteMediaItemsSafe(store, params.kind, body.ids), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
