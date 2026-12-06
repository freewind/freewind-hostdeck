import { existsSync, lstatSync, realpathSync } from "node:fs"
import path from "node:path"
import {
  PublicOperationError,
  publicSystemError,
} from "@server/common/public-error"
import { contract } from "@shared/api-contract"
import { initServer } from "@ts-rest/express"
import { scanKindLibrary } from "./scanner"
import type { MediaStore } from "./store"
import { deleteMediaItemsSafe } from "./transfer"

const s = initServer()

export const mediaContract = {
  getMediaLibrary: contract.getMediaLibrary,
  addMediaFolder: contract.addMediaFolder,
  deleteMediaFolder: contract.deleteMediaFolder,
  scanMediaLibrary: contract.scanMediaLibrary,
  deleteMediaItems: contract.deleteMediaItems,
}

export const createMediaRouter = (store: MediaStore) =>
  s.router(mediaContract, {
    getMediaLibrary: async ({ params }) => {
      try {
        const folders = store.listFolders(params.kind)
        const { items, lastScannedAt } = store.listItems(params.kind)
        return {
          status: 200 as const,
          body: {
            kind: params.kind,
            folders,
            items,
            lastScannedAt,
          },
        }
      } catch (error) {
        return publicSystemError(error)
      }
    },

    addMediaFolder: async ({ params, body }) => {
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
        return { status: 201 as const, body: created }
      } catch (error) {
        return publicSystemError(error)
      }
    },

    deleteMediaFolder: async ({ params }) => {
      try {
        const removed = store.deleteFolder(params.kind, params.folderId)
        if (!removed) {
          throw new PublicOperationError(404, "目录不存在")
        }
        return {
          status: 200 as const,
          body: { message: "已移除目录及其缓存索引" },
        }
      } catch (error) {
        return publicSystemError(error)
      }
    },

    scanMediaLibrary: async ({ params }) => {
      try {
        const result = await scanKindLibrary(store, params.kind)
        return {
          status: 200 as const,
          body: {
            kind: params.kind,
            scannedCount: result.items.length,
            folderCount: result.folderCount,
            scannedAt: result.scannedAt,
            items: result.items,
          },
        }
      } catch (error) {
        return publicSystemError(error)
      }
    },

    deleteMediaItems: async ({ params, body }) => {
      try {
        return {
          status: 200 as const,
          body: deleteMediaItemsSafe(store, params.kind, body.ids),
        }
      } catch (error) {
        return publicSystemError(error)
      }
    },
  })
