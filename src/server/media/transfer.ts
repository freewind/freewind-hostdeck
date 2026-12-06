import { execFile } from "node:child_process"
import {
  createReadStream,
  createWriteStream,
  existsSync,
  lstatSync,
  mkdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { PublicOperationError } from "@server/common/public-error"
import { DATA_DIR } from "@server/env"
import { API_BASE } from "@shared/api-path"
import { isMediaExtension, MEDIA_KINDS, type MediaKind } from "@shared/media"
import type express from "express"
import { mediaItemIdFor } from "./scanner"
import type { MediaStore } from "./store"

const execFileAsync = promisify(execFile)
const THUMB_CACHE_DIR = path.join(DATA_DIR, "media-thumbs")
const MAX_MEDIA_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024

const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
  heif: "image/heif",
  avif: "image/avif",
  bmp: "image/bmp",
  tiff: "image/tiff",
  tif: "image/tiff",
  svg: "image/svg+xml",
  mp4: "video/mp4",
  mov: "video/quicktime",
  m4v: "video/x-m4v",
  webm: "video/webm",
  mkv: "video/x-matroska",
  avi: "video/x-msvideo",
  flv: "video/x-flv",
  ts: "video/mp2t",
  mp3: "audio/mpeg",
  flac: "audio/flac",
  wav: "audio/wav",
  m4a: "audio/mp4",
  aac: "audio/aac",
  ogg: "audio/ogg",
  opus: "audio/opus",
  aiff: "audio/aiff",
  alac: "audio/mp4",
}

const isMediaKind = (value: string): value is MediaKind =>
  (MEDIA_KINDS as readonly string[]).includes(value)

export const isPathInsideConfiguredFolders = (
  store: MediaStore,
  kind: MediaKind,
  targetPath: string
): boolean => {
  let realTarget: string
  try {
    const lst = lstatSync(targetPath)
    if (lst.isSymbolicLink() || !lst.isFile()) return false
    realTarget = realpathSync(targetPath)
  } catch {
    return false
  }
  const folders = store.listFolders(kind)
  return folders.some((folder) => {
    try {
      const realRoot = realpathSync(folder.path)
      return (
        realTarget === realRoot ||
        realTarget.startsWith(`${realRoot}${path.sep}`)
      )
    } catch {
      return false
    }
  })
}

const generateThumbFile = async (
  kind: MediaKind,
  itemId: string,
  filePath: string,
  mtimeMs: number
): Promise<string | null> => {
  mkdirSync(THUMB_CACHE_DIR, { recursive: true })
  const thumbPath = path.join(
    THUMB_CACHE_DIR,
    `${kind}-${itemId}-${Math.floor(mtimeMs)}.jpg`
  )
  if (existsSync(thumbPath)) return thumbPath

  if (kind === "photos") {
    if (process.platform === "darwin") {
      try {
        await execFileAsync(
          "/usr/bin/sips",
          ["-s", "format", "jpeg", "-Z", "480", filePath, "--out", thumbPath],
          { timeout: 8_000 }
        )
        if (existsSync(thumbPath)) return thumbPath
      } catch {
        // 回落 ffmpeg
      }
    }
    try {
      await execFileAsync(
        "ffmpeg",
        [
          "-y",
          "-i",
          filePath,
          "-vf",
          "scale='min(480,iw)':-2",
          "-frames:v",
          "1",
          thumbPath,
        ],
        { timeout: 10_000 }
      )
      if (existsSync(thumbPath)) return thumbPath
    } catch {
      return null
    }
    return null
  }

  if (kind === "videos") {
    for (const seek of ["1", "0"]) {
      try {
        await execFileAsync(
          "ffmpeg",
          [
            "-y",
            "-ss",
            seek,
            "-i",
            filePath,
            "-frames:v",
            "1",
            "-vf",
            "scale='min(480,iw)':-2",
            thumbPath,
          ],
          { timeout: 12_000 }
        )
        if (existsSync(thumbPath)) return thumbPath
      } catch {
        // 尝试下一时间点
      }
    }
  }
  return null
}

const streamFileWithRange = (
  request: express.Request,
  response: express.Response,
  filePath: string,
  ext: string,
  fileName: string,
  download: boolean
): void => {
  const stat = statSync(filePath)
  const total = stat.size
  const mime = MIME_BY_EXT[ext.toLowerCase()] ?? "application/octet-stream"

  response.setHeader("Accept-Ranges", "bytes")
  response.setHeader("Content-Type", mime)
  if (download) {
    response.setHeader(
      "Content-Disposition",
      `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`
    )
  }

  const rangeHeader = request.headers.range
  if (rangeHeader?.startsWith("bytes=") && total > 0) {
    const [startRaw, endRaw] = rangeHeader.slice("bytes=".length).split("-")
    const start = startRaw ? Number(startRaw) : 0
    const end = endRaw ? Number(endRaw) : total - 1
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      end >= total ||
      start > end
    ) {
      response.status(416).setHeader("Content-Range", `bytes */${total}`).end()
      return
    }
    response.status(206)
    response.setHeader("Content-Range", `bytes ${start}-${end}/${total}`)
    response.setHeader("Content-Length", String(end - start + 1))
    const stream = createReadStream(filePath, { start, end })
    stream.on("error", () => {
      if (!response.headersSent) response.status(500).end()
      else response.destroy()
    })
    stream.pipe(response)
    return
  }

  response.setHeader("Content-Length", String(total))
  const stream = createReadStream(filePath)
  stream.on("error", () => {
    if (!response.headersSent) response.status(500).end()
    else response.destroy()
  })
  stream.pipe(response)
}

export const registerMediaTransferEndpoints = (
  app: express.Express,
  store: MediaStore
): void => {
  app.get(`${API_BASE}/media/:kind/thumb/:itemId`, async (req, res) => {
    const { kind, itemId } = req.params
    if (!isMediaKind(kind)) {
      res.status(400).json({ message: "不支持的媒体类型" })
      return
    }
    const item = store.getItemById(kind, itemId)
    if (!item || !isPathInsideConfiguredFolders(store, kind, item.path)) {
      res.status(404).json({ message: "媒体文件不存在" })
      return
    }
    if (kind === "photos" && item.ext === "svg") {
      res.setHeader("Cache-Control", "private, max-age=3600")
      res.setHeader("Content-Type", "image/svg+xml")
      res.sendFile(item.path)
      return
    }
    const thumbPath = await generateThumbFile(
      kind,
      item.id,
      item.path,
      item.mtimeMs
    )
    if (thumbPath) {
      res.setHeader("Cache-Control", "private, max-age=3600")
      res.sendFile(thumbPath)
      return
    }
    if (kind === "photos") {
      res.setHeader("Cache-Control", "private, max-age=3600")
      res.sendFile(item.path)
      return
    }
    res.status(404).json({ message: "无法生成缩略图" })
  })

  app.get(`${API_BASE}/media/:kind/stream/:itemId`, (req, res) => {
    const { kind, itemId } = req.params
    if (!isMediaKind(kind)) {
      res.status(400).json({ message: "不支持的媒体类型" })
      return
    }
    const item = store.getItemById(kind, itemId)
    if (!item || !isPathInsideConfiguredFolders(store, kind, item.path)) {
      res.status(404).json({ message: "媒体文件不存在" })
      return
    }
    const download = req.query.download === "1"
    streamFileWithRange(req, res, item.path, item.ext, item.name, download)
  })

  app.get(`${API_BASE}/media/:kind/download`, async (req, res) => {
    const { kind } = req.params
    if (!isMediaKind(kind)) {
      res.status(400).json({ message: "不支持的媒体类型" })
      return
    }
    const rawIds = typeof req.query.ids === "string" ? req.query.ids : ""
    const ids = rawIds
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
    if (ids.length === 0) {
      res.status(400).json({ message: "缺少下载条目 ID" })
      return
    }
    const items = store
      .getItemsByIds(kind, ids)
      .filter((item) => isPathInsideConfiguredFolders(store, kind, item.path))
    if (items.length === 0) {
      res.status(404).json({ message: "没有可下载的媒体文件" })
      return
    }
    if (items.length === 1 && items[0]) {
      streamFileWithRange(
        req,
        res,
        items[0].path,
        items[0].ext,
        items[0].name,
        true
      )
      return
    }

    const tmpZip = path.join(
      os.tmpdir(),
      `cm-media-${kind}-${Date.now()}-${Math.random().toString(16).slice(2)}.zip`
    )
    try {
      await execFileAsync(
        "/usr/bin/zip",
        ["-j", "-q", tmpZip, ...items.map((item) => item.path)],
        { timeout: 120_000 }
      )
      res.setHeader("Content-Type", "application/zip")
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${kind}-batch-${items.length}.zip"`
      )
      res.sendFile(tmpZip, () => {
        rmSync(tmpZip, { force: true })
      })
    } catch (error) {
      rmSync(tmpZip, { force: true })
      res.status(500).json({
        message: `打包下载失败：${error instanceof Error ? error.message : "未知错误"}`,
      })
    }
  })

  app.post(`${API_BASE}/media/:kind/upload`, async (req, res) => {
    const { kind } = req.params
    if (!isMediaKind(kind)) {
      res.status(400).json({ message: "不支持的媒体类型" })
      return
    }
    const folderId =
      typeof req.query.folderId === "string" ? req.query.folderId : ""
    const rawFileName =
      typeof req.query.fileName === "string" ? req.query.fileName : ""
    const safeName = path.basename(rawFileName).trim()
    if (!folderId || !safeName) {
      res.status(400).json({ message: "缺少目标目录或文件名" })
      return
    }
    if (!isMediaExtension(kind, safeName)) {
      res.status(400).json({ message: `不支持的文件格式：${safeName}` })
      return
    }
    const folder = store.getFolder(kind, folderId)
    if (!folder || !existsSync(folder.path)) {
      res.status(404).json({ message: "目标目录不存在" })
      return
    }
    const contentLength = Number(req.get("content-length") ?? 0)
    if (contentLength > MAX_MEDIA_UPLOAD_BYTES) {
      res.status(413).json({ message: "上传文件超过 2 GiB 上限" })
      return
    }

    const destPath = path.join(folder.path, safeName)
    const partPath = path.join(
      folder.path,
      `.${safeName}.${Date.now()}.uploading.part`
    )

    try {
      await new Promise<void>((resolve, reject) => {
        let received = 0
        const out = createWriteStream(partPath)
        req.on("data", (chunk: Buffer) => {
          received += chunk.length
          if (received > MAX_MEDIA_UPLOAD_BYTES) {
            req.destroy(
              new PublicOperationError(400, "上传文件超过 2 GiB 上限")
            )
          }
        })
        req.on("error", reject)
        out.on("error", reject)
        out.on("finish", resolve)
        req.pipe(out)
      })
      renameSync(partPath, destPath)
      const realPath = realpathSync(destPath)
      const stat = statSync(realPath)
      const item = {
        id: mediaItemIdFor(kind, realPath),
        kind,
        folderId: folder.id,
        path: realPath,
        name: safeName,
        ext: path.extname(safeName).slice(1).toLowerCase(),
        size: stat.size,
        mtimeMs: Math.floor(stat.mtimeMs),
        width: null,
        height: null,
        durationSec: null,
      }
      store.upsertItem(item, Date.now())
      res.status(201).json(item)
    } catch (error) {
      rmSync(partPath, { force: true })
      const status = error instanceof PublicOperationError ? error.status : 500
      res.status(status).json({
        message: error instanceof Error ? error.message : "上传失败",
      })
    }
  })
}

export const deleteMediaItemsSafe = (
  store: MediaStore,
  kind: MediaKind,
  ids: readonly string[]
): {
  deletedIds: string[]
  failed: { id: string; reason: string }[]
  message: string
} => {
  const items = store.getItemsByIds(kind, ids)
  const itemById = new Map(items.map((item) => [item.id, item]))
  const deletedIds: string[] = []
  const failed: { id: string; reason: string }[] = []

  for (const id of ids) {
    const item = itemById.get(id)
    if (!item) {
      failed.push({ id, reason: "记录不存在" })
      continue
    }
    if (!isPathInsideConfiguredFolders(store, kind, item.path)) {
      failed.push({ id, reason: "文件不在已配置目录内或已不存在" })
      continue
    }
    try {
      unlinkSync(item.path)
      deletedIds.push(id)
    } catch (error) {
      failed.push({
        id,
        reason: error instanceof Error ? error.message : "删除失败",
      })
    }
  }

  store.deleteItemsByIds(kind, deletedIds)
  return {
    deletedIds,
    failed,
    message:
      deletedIds.length > 0
        ? `已删除 ${deletedIds.length} 个文件${failed.length > 0 ? `，${failed.length} 个失败` : ""}`
        : "没有文件被删除",
  }
}
