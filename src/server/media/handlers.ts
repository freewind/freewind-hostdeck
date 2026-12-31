import { existsSync, lstatSync, realpathSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  type AppHono,
  createDomainApp,
  respondPublicError,
  respondTaskOutcome,
} from "@server/common/hono"
import { PublicOperationError } from "@server/common/public-error"
import type { FileSyncStore } from "@server/file-sync/store"
import type { FreewindFsIndexClient } from "@server/fs-index/client"
import type { TaskRuntime } from "@server/tasks/runtime"
import {
  type MediaVideoSamplesResult,
  TASK_REQUEST_ID_HEADER,
} from "@shared/api-contract"
import { mediaRoutes } from "@shared/api-contract/routes/media"
import {
  MediaItemsBasicBodySchema,
  MediaScanBodySchema,
  MediaVideoSamplesResultSchema,
} from "@shared/api-contract/schemas/media"
import { API_BASE, ApiPath } from "@shared/api-path"
import { mediaVideoSamplesTaskTarget } from "@shared/task-targets"
import { stream, streamSSE } from "hono/streaming"
import {
  getMediaDedupStatus,
  listLocalFileSyncPaths,
  listMediaDedupRoots,
  startMediaDedupScan,
  stopMediaDedupScan,
} from "./dedup"
import {
  discoverMediaDirectoriesAsync,
  getMediaCapabilities,
  getMediaItemDetail,
  listMediaDirectories,
  listMediaFoldersWithStats,
  listMediaItemsFromIndex,
  listMediaTrashItems,
  type MediaDiscoverProgress,
  type MediaScanProgress,
  queryMediaItemsBasic,
  queryMediaItemsBatch,
  scanMediaLibrary,
  setMediaFavorites,
  setMediaTrashed,
  streamMediaItemsBasic,
} from "./scanner"
import type { MediaStore } from "./store"
import {
  getThumbPrewarmStatus,
  startThumbPrewarm,
  stopThumbPrewarm,
} from "./thumb-prewarm"
import {
  clearMediaThumbCache,
  deleteMediaDirectorySafe,
  deleteMediaItemsSafe,
  deleteMediaThumbCacheFile,
  getMediaThumbCacheStats,
  listMediaThumbCacheItems,
} from "./transfer"
import {
  cleanupOrphanMediaSamples,
  clearAllMediaSamples,
  deleteMediaSampleGroup,
  getMediaSamplesMap,
  listMediaSamplesSummary,
  MEDIA_VIDEO_SAMPLES_KIND,
  relinkMediaSamples,
  resolveMediaVideoSamplesDir,
} from "./video-samples"

/** 展开开头的 ~ 为当前用户主目录并规范化为绝对路径。 */
export const resolveMediaFolderPath = (
  rawPath: string,
  homeDir: string = os.homedir()
): string => {
  const trimmed = rawPath.trim()
  if (trimmed === "~") return path.resolve(homeDir)
  if (trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    return path.resolve(homeDir, trimmed.slice(2))
  }
  return path.resolve(trimmed)
}

export const createMediaApp = (
  store: MediaStore,
  runtime: TaskRuntime,
  fsIndex?: FreewindFsIndexClient,
  fileSyncStore?: FileSyncStore
) =>
  createDomainApp()
    .openapi(mediaRoutes.getMediaLibrary, async (c) => {
      try {
        const folders = store.listFolders()
        const { items, lastScannedAt } = await listMediaItemsFromIndex(store, {
          fsIndex,
        })
        return c.json(
          {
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
    .openapi(mediaRoutes.getMediaTrash, async (c) => {
      try {
        const result = await listMediaTrashItems(store, { fsIndex })
        return c.json(result, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.getMediaCapabilities, async (c) => {
      try {
        const result = await getMediaCapabilities(store, { fsIndex })
        return c.json(result, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.getMediaSettings, (c) => {
      try {
        return c.json(
          {
            thumbSize: store.getThumbSize(),
            thumbCacheEnabled: store.getThumbCacheEnabled(),
            sampleCacheEnabled: store.getSampleCacheEnabled(),
            thumbCache: getMediaThumbCacheStats(),
          },
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.updateMediaSettings, (c) => {
      const body = c.req.valid("json")
      try {
        const thumbSize =
          body.thumbSize !== undefined
            ? store.setThumbSize(body.thumbSize)
            : store.getThumbSize()
        const thumbCacheEnabled =
          body.thumbCacheEnabled !== undefined
            ? store.setThumbCacheEnabled(body.thumbCacheEnabled)
            : store.getThumbCacheEnabled()
        const sampleCacheEnabled =
          body.sampleCacheEnabled !== undefined
            ? store.setSampleCacheEnabled(body.sampleCacheEnabled)
            : store.getSampleCacheEnabled()
        if (!thumbCacheEnabled) {
          stopThumbPrewarm(store)
        } else if (
          body.thumbCacheEnabled === true ||
          body.thumbSize !== undefined
        ) {
          startThumbPrewarm(store, fsIndex)
        }
        return c.json(
          {
            thumbSize,
            thumbCacheEnabled,
            sampleCacheEnabled,
            thumbCache: getMediaThumbCacheStats(),
          },
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.listMediaThumbs, (c) => {
      try {
        return c.json(
          {
            ...listMediaThumbCacheItems(),
            prewarm: getThumbPrewarmStatus(store),
          },
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.clearMediaThumbs, (c) => {
      try {
        stopThumbPrewarm(store)
        const { deletedCount, freedBytes } = clearMediaThumbCache()
        return c.json(
          {
            deletedCount,
            freedBytes,
            message:
              deletedCount > 0
                ? `已清空 ${deletedCount} 个缩略图文件`
                : "缩略图缓存已是空的",
          },
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.deleteMediaThumbFile, (c) => {
      const { fileName } = c.req.valid("param")
      try {
        const { deletedCount, freedBytes } = deleteMediaThumbCacheFile(fileName)
        return c.json(
          {
            deletedCount,
            freedBytes,
            message: `已删除缩略图 ${fileName}`,
          },
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.startMediaThumbsPrewarm, (c) => {
      try {
        if (!store.getThumbCacheEnabled()) {
          throw new PublicOperationError(409, "请先开启缩略图预生成开关")
        }
        return c.json(startThumbPrewarm(store, fsIndex), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.stopMediaThumbsPrewarm, (c) => {
      try {
        return c.json(stopThumbPrewarm(store), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.listMediaFolders, async (c) => {
      try {
        const result = await listMediaFoldersWithStats(store, { fsIndex })
        return c.json(result, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.addMediaFolder, (c) => {
      const body = c.req.valid("json")
      try {
        const resolved = resolveMediaFolderPath(body.path)
        if (!existsSync(resolved)) {
          throw new PublicOperationError(404, `目录不存在：${resolved}`)
        }
        const lst = lstatSync(resolved)
        if (lst.isSymbolicLink() || !lst.isDirectory()) {
          throw new PublicOperationError(400, "只支持添加真实存在的普通目录")
        }
        const real = realpathSync(resolved)
        if (store.findFolderByPath(real)) {
          throw new PublicOperationError(409, `目录已添加：${real}`)
        }
        const label = body.label?.trim() || path.basename(real) || real
        const created = store.addFolder(real, label)
        return c.json(created, 201)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.deleteMediaFolder, (c) => {
      const params = c.req.valid("param")
      try {
        const removed = store.deleteFolder(params.folderId)
        if (!removed) {
          throw new PublicOperationError(404, "目录不存在")
        }
        return c.json({ message: "已移除目录及其缓存索引" }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.listMediaDirectories, async (c) => {
      const query = c.req.valid("query")
      try {
        const result = await listMediaDirectories(store, query, { fsIndex })
        return c.json(result, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.queryMediaItemsBasic, async (c) => {
      const body = c.req.valid("json")
      try {
        const result = await queryMediaItemsBasic(store, body, { fsIndex })
        return c.json(result, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.queryMediaItemsBatch, (c) => {
      const body = c.req.valid("json")
      try {
        const result = queryMediaItemsBatch(store, body)
        return c.json(result, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.setMediaFavorites, (c) => {
      const body = c.req.valid("json")
      try {
        const result = setMediaFavorites(store, body.ids, body.favorite)
        return c.json(result, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.setMediaTrashed, (c) => {
      const body = c.req.valid("json")
      try {
        const result = setMediaTrashed(store, body.ids, body.trashed)
        return c.json(result, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.deleteMediaItems, async (c) => {
      const body = c.req.valid("json")
      try {
        const result = await deleteMediaItemsSafe(store, body.ids, {
          permanent: body.permanent,
          extraAllowedRoots: listLocalFileSyncPaths(fileSyncStore),
        })
        return c.json(result, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.getMediaItem, async (c) => {
      const params = c.req.valid("param")
      const query = c.req.valid("query")
      try {
        const result = await getMediaItemDetail(store, params.itemId, {
          fsIndex,
          probe: query.probe,
        })
        return c.json(result, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.discoverMediaFolders, async (c) => {
      try {
        const result = await discoverMediaDirectoriesAsync(store, {
          fsIndex,
        })
        return c.json(result, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.scanMediaLibrary, async (c) => {
      try {
        let scanOptions: { dirPath?: string; forceProbe?: boolean } = {}
        const rawText = await c.req.text()
        if (rawText.trim()) {
          let rawJson: unknown
          try {
            rawJson = JSON.parse(rawText)
          } catch {
            throw new PublicOperationError(400, "扫描参数不是合法 JSON")
          }
          const parsed = MediaScanBodySchema.safeParse(rawJson)
          if (!parsed.success) {
            throw new PublicOperationError(400, "扫描参数非法")
          }
          scanOptions = parsed.data
        }
        const result = await scanMediaLibrary(store, {
          fsIndex,
          dirPath: scanOptions.dirPath,
          forceProbe: scanOptions.forceProbe,
        })
        return c.json(
          {
            scannedCount: result.items.length,
            folderCount: result.folderCount,
            counts: result.counts,
            scannedAt: result.scannedAt,
            items: result.items,
          },
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.deleteMediaDirectory, async (c) => {
      const body = c.req.valid("json")
      try {
        const result = await deleteMediaDirectorySafe(store, body.dirPath, {
          permanent: body.permanent,
        })
        return c.json(result, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.generateMediaVideoSamples, async (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      try {
        if (!store.getSampleCacheEnabled()) {
          throw new PublicOperationError(409, "请先开启视频样图预生成开关")
        }
        const realDir = body.dirPath
          ? resolveMediaVideoSamplesDir(store, body.dirPath)
          : undefined
        const outcome = await runtime.runner.submit<MediaVideoSamplesResult>({
          kind: MEDIA_VIDEO_SAMPLES_KIND,
          target: mediaVideoSamplesTaskTarget(realDir ?? "__all__"),
          payload: {
            ...(realDir ? { dirPath: realDir } : {}),
            count: body.count,
            maxWidth: body.maxWidth ?? null,
            jobs: body.jobs,
            overwrite: body.overwrite,
          },
          requestId: headers[TASK_REQUEST_ID_HEADER],
          toCompletedResponse: (result) => {
            const parsed = MediaVideoSamplesResultSchema.safeParse(
              result.result
            )
            if (!parsed.success) {
              throw new Error(
                "视频样图生成结果不符合契约，无法作为完成结果返回"
              )
            }
            return { status: 200, body: parsed.data }
          },
        })
        return respondTaskOutcome(c, outcome, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.listMediaSamples, (c) => {
      try {
        return c.json(listMediaSamplesSummary(store), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.getMediaSamplesMap, (c) => {
      try {
        return c.json(getMediaSamplesMap(store), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.relinkMediaSamples, async (c) => {
      try {
        const result = await relinkMediaSamples(store, { fsIndex })
        return c.json(result, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.cleanupOrphanMediaSamples, (c) => {
      try {
        return c.json(cleanupOrphanMediaSamples(store), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.clearMediaSamples, (c) => {
      try {
        return c.json(clearAllMediaSamples(store), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.deleteMediaSampleGroup, (c) => {
      const { fingerprint } = c.req.valid("param")
      try {
        return c.json(deleteMediaSampleGroup(store, fingerprint), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.listMediaDedupRoots, (c) => {
      try {
        return c.json({ items: listMediaDedupRoots(store, fileSyncStore) }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.getMediaDedupStatus, async (c) => {
      try {
        return c.json(await getMediaDedupStatus(store), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.startMediaDedupScan, async (c) => {
      const body = c.req.valid("json")
      try {
        const status = await startMediaDedupScan(store, body, {
          fsIndex,
          fileSyncStore,
        })
        return c.json(status, 202)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(mediaRoutes.stopMediaDedupScan, async (c) => {
      try {
        return c.json(await stopMediaDedupScan(store), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })

export const registerMediaDiscoverStreamEndpoint = (
  app: AppHono,
  store: MediaStore,
  fsIndex?: FreewindFsIndexClient
) => {
  app.get(`${API_BASE}/media/discover/stream`, (c) => {
    return streamSSE(c, async (stream) => {
      const controller = new AbortController()
      stream.onAbort(() => {
        controller.abort()
      })
      let lastEmit = 0
      let lastStage = ""
      const emitProgress = async (progress: MediaDiscoverProgress) => {
        const now = Date.now()
        if (
          progress.stage === lastStage &&
          progress.percent < 98 &&
          now - lastEmit < 80
        ) {
          return
        }
        lastEmit = now
        lastStage = progress.stage
        if (controller.signal.aborted) return
        await stream.writeSSE({
          event: "progress",
          data: JSON.stringify(progress),
        })
      }
      try {
        const result = await discoverMediaDirectoriesAsync(store, {
          fsIndex,
          signal: controller.signal,
          onProgress: (p) => {
            void emitProgress(p)
          },
        })
        if (!controller.signal.aborted) {
          if (store.getThumbCacheEnabled()) {
            startThumbPrewarm(store, fsIndex)
          }
          await stream.writeSSE({
            event: "result",
            data: JSON.stringify(result),
          })
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          const message =
            error instanceof Error ? error.message : "全盘索引查找失败"
          await stream.writeSSE({
            event: "error",
            data: JSON.stringify({ message }),
          })
        }
      }
    })
  })
}

export const registerMediaBasicItemsStreamEndpoint = (
  app: AppHono,
  store: MediaStore,
  fsIndex?: FreewindFsIndexClient
) => {
  app.post(ApiPath.mediaItemsBasicStream, async (c) => {
    let rawBody: unknown
    try {
      rawBody = await c.req.json()
    } catch {
      return respondPublicError(
        c,
        new PublicOperationError(400, "列表参数 JSON 解析失败")
      )
    }
    const parsed = MediaItemsBasicBodySchema.safeParse(rawBody)
    if (!parsed.success) {
      return respondPublicError(
        c,
        new PublicOperationError(400, "列表参数非法")
      )
    }
    const body = parsed.data
    return stream(c, async (s) => {
      c.header("Content-Type", "application/x-ndjson; charset=utf-8")
      c.header("Cache-Control", "no-cache")
      const controller = new AbortController()
      s.onAbort(() => controller.abort())
      const writeLine = async (payload: unknown) => {
        if (controller.signal.aborted) return
        await s.write(`${JSON.stringify(payload)}\n`)
      }
      try {
        const result = await streamMediaItemsBasic(store, body, {
          fsIndex,
          signal: controller.signal,
          onTotal: async (total) => {
            await writeLine({ type: "meta", total })
          },
          onBatch: async (items, received) => {
            await writeLine({ type: "batch", items, received })
          },
        })
        await writeLine({ type: "done", ...result })
      } catch (error) {
        await writeLine({
          type: "error",
          message: error instanceof Error ? error.message : "加载媒体列表失败",
        })
      }
    })
  })
}

export const registerMediaScanStreamEndpoint = (
  app: AppHono,
  store: MediaStore,
  fsIndex?: FreewindFsIndexClient
) => {
  app.post(`${API_BASE}/media/scan/stream`, async (c) => {
    let scanOptions: { dirPath?: string; forceProbe?: boolean } = {}
    try {
      const rawText = await c.req.text()
      if (rawText.trim()) {
        const parsed = MediaScanBodySchema.safeParse(JSON.parse(rawText))
        if (!parsed.success) {
          return respondPublicError(
            c,
            new PublicOperationError(400, "扫描参数非法")
          )
        }
        scanOptions = parsed.data
      }
    } catch {
      return respondPublicError(
        c,
        new PublicOperationError(400, "扫描参数 JSON 解析失败")
      )
    }
    return streamSSE(c, async (stream) => {
      const controller = new AbortController()
      stream.onAbort(() => {
        controller.abort()
      })
      let writeChain = Promise.resolve()
      const enqueueWrite = (event: string, payload: unknown) => {
        if (controller.signal.aborted) return
        writeChain = writeChain.then(async () => {
          if (controller.signal.aborted) return
          await stream.writeSSE({
            event,
            data: JSON.stringify(payload),
          })
        })
      }
      try {
        const result = await scanMediaLibrary(store, {
          fsIndex,
          dirPath: scanOptions.dirPath,
          forceProbe: scanOptions.forceProbe,
          signal: controller.signal,
          onProgress: (progress: MediaScanProgress) => {
            enqueueWrite("progress", progress)
          },
          onBatch: (items, progress) => {
            enqueueWrite("batch", { items, progress })
          },
          onProbeBatch: (items, progress) => {
            enqueueWrite("update", { items, progress })
          },
        })
        await writeChain
        if (!controller.signal.aborted) {
          if (store.getThumbCacheEnabled()) {
            startThumbPrewarm(store, fsIndex)
          }
          await stream.writeSSE({
            event: "result",
            data: JSON.stringify({
              scannedCount: result.items.length,
              folderCount: result.folderCount,
              counts: result.counts,
              scannedAt: result.scannedAt,
            }),
          })
        }
      } catch (error) {
        await writeChain
        if (!controller.signal.aborted) {
          const message =
            error instanceof Error ? error.message : "媒体库扫描失败"
          const status =
            error instanceof PublicOperationError ? error.status : 500
          await stream.writeSSE({
            event: "error",
            data: JSON.stringify({ message, status }),
          })
        }
      }
    })
  })
}
