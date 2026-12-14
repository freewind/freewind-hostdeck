import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import {
  createReadStream,
  createWriteStream,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  utimesSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import { pipeline } from "node:stream/promises"
import { promisify } from "node:util"
import { resolveCliBin } from "@server/common/cli"
import {
  moveToTrashWithDest,
  resolveTrashDir,
} from "@server/common/file-actions"
import {
  type AppEnv,
  type AppHono,
  streamToWebResponse,
  webBodyToReadable,
} from "@server/common/hono"
import { PublicOperationError } from "@server/common/public-error"
import { DATA_DIR } from "@server/env"
import { API_BASE } from "@shared/api-path"
import { detectMediaKind, type MediaKind } from "@shared/media"
import type { Context } from "hono"
import { buildMediaItem, decodeMediaItemPath, mediaItemIdFor } from "./scanner"
import type { MediaStore } from "./store"

const execFileAsync = promisify(execFile)
const THUMB_CACHE_DIR = path.join(DATA_DIR, "media-thumbs")
const THUMB_CACHE_CONTROL = "private, max-age=86400"

export type ThumbWidthBucket = 320 | 480 | 640

/** 内存级并发去重表：避免列表快速滑动时对同一视频/图片重复拉起多个 ffmpeg/sips 进程。 */
const inFlightThumbMap = new Map<string, Promise<string | null>>()

export const deduplicateInFlight = <T>(
  map: Map<string, Promise<T>>,
  key: string,
  factory: () => Promise<T>
): Promise<T> => {
  const existing = map.get(key)
  if (existing) return existing
  const promise = factory().finally(() => {
    map.delete(key)
  })
  map.set(key, promise)
  return promise
}

export const parseThumbWidthBucket = (
  raw: string | undefined
): ThumbWidthBucket => {
  if (!raw) return 480
  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || parsed <= 0) return 480
  if (parsed <= 320) return 320
  if (parsed <= 480) return 480
  return 640
}

const buildFileEtag = (size: number, mtimeMs: number): string =>
  `"${size}-${Math.floor(mtimeMs)}"`

const matchesIfNoneMatch = (
  ifNoneMatchHeader: string | undefined,
  etag: string
): boolean => {
  if (!ifNoneMatchHeader) return false
  return ifNoneMatchHeader
    .split(",")
    .map((part) => part.trim())
    .some((tag) => tag === "*" || tag === etag || tag === `W/${etag}`)
}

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
  wmv: "video/x-ms-wmv",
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

export const isPathInsideConfiguredFolders = (
  store: MediaStore,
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
  const folders = store.listFolders()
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

export const isPathInsideTrashDir = (targetPath: string): boolean => {
  let realTarget: string
  let realTrash: string
  try {
    const lst = lstatSync(targetPath)
    if (lst.isSymbolicLink() || !lst.isFile()) return false
    realTarget = realpathSync(targetPath)
    realTrash = realpathSync(resolveTrashDir())
  } catch {
    return false
  }
  return (
    realTarget === realTrash || realTarget.startsWith(`${realTrash}${path.sep}`)
  )
}

const resolveMediaItemById = (
  store: MediaStore,
  itemId: string
): {
  id: string
  kind: MediaKind
  path: string
  name: string
  ext: string
  mtimeMs: number
} | null => {
  const decoded = decodeMediaItemPath(itemId)
  if (
    !decoded ||
    (!isPathInsideConfiguredFolders(store, decoded) &&
      !isPathInsideTrashDir(decoded))
  ) {
    return null
  }
  const name = path.basename(decoded)
  const kind = detectMediaKind(name)
  if (!kind) return null
  try {
    const stat = statSync(decoded)
    if (!stat.isFile()) return null
    return {
      id: itemId,
      kind,
      path: decoded,
      name,
      ext: path.extname(name).slice(1).toLowerCase(),
      mtimeMs: Math.floor(stat.mtimeMs),
    }
  } catch {
    return null
  }
}

const countMediaFilesRecursive = (dirPath: string): number => {
  let total = 0
  try {
    const entries = readdirSync(dirPath, { withFileTypes: true })
    for (const entry of entries) {
      const full = path.join(dirPath, entry.name)
      if (entry.isDirectory()) {
        total += countMediaFilesRecursive(full)
      } else if (entry.isFile() && detectMediaKind(entry.name)) {
        total += 1
      }
    }
  } catch {
    // 忽略不可读子目录
  }
  return total
}

const generateThumbFileUncached = async (
  kind: MediaKind,
  filePath: string,
  thumbPath: string,
  width: ThumbWidthBucket,
  seekBucket: number | null
): Promise<string | null> => {
  const tmpPath = `${thumbPath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp.jpg`
  const commitTmp = (): string | null => {
    if (!existsSync(tmpPath)) return null
    try {
      renameSync(tmpPath, thumbPath)
      return thumbPath
    } catch {
      rmSync(tmpPath, { force: true })
      return existsSync(thumbPath) ? thumbPath : null
    }
  }

  try {
    if (kind === "photos") {
      if (process.platform === "darwin") {
        try {
          await execFileAsync(
            "/usr/bin/sips",
            [
              "-s",
              "format",
              "jpeg",
              "-Z",
              String(width),
              filePath,
              "--out",
              tmpPath,
            ],
            { timeout: 8_000 }
          )
          const committed = commitTmp()
          if (committed) return committed
        } catch {
          rmSync(tmpPath, { force: true })
          // 回落 ffmpeg
        }
      }
      try {
        await execFileAsync(
          resolveCliBin("ffmpeg"),
          [
            "-y",
            "-i",
            filePath,
            "-vf",
            `scale='min(${width},iw)':-2`,
            "-frames:v",
            "1",
            tmpPath,
          ],
          { timeout: 10_000 }
        )
        return commitTmp()
      } catch {
        rmSync(tmpPath, { force: true })
        return null
      }
    }

    if (kind === "videos") {
      const seekPoints = seekBucket !== null ? [String(seekBucket)] : ["1", "0"]
      const scaleExpr = `scale='min(${width},iw)':-2`
      for (const seek of seekPoints) {
        try {
          await execFileAsync(
            resolveCliBin("ffmpeg"),
            [
              "-y",
              "-ss",
              seek,
              "-i",
              filePath,
              "-frames:v",
              "1",
              "-vf",
              scaleExpr,
              tmpPath,
            ],
            { timeout: 12_000 }
          )
          const committed = commitTmp()
          if (committed) return committed
        } catch {
          rmSync(tmpPath, { force: true })
          // 尝试下一时间点
        }
      }
    }
    return null
  } finally {
    rmSync(tmpPath, { force: true })
  }
}

const generateThumbFile = async (
  kind: MediaKind,
  filePath: string,
  mtimeMs: number,
  options?: {
    timeSec?: number
    width?: ThumbWidthBucket
  }
): Promise<string | null> => {
  mkdirSync(THUMB_CACHE_DIR, { recursive: true })
  const hasSeekTime =
    kind === "videos" &&
    typeof options?.timeSec === "number" &&
    Number.isFinite(options.timeSec) &&
    options.timeSec >= 0
  const seekBucket = hasSeekTime
    ? Math.max(0, Math.round(options?.timeSec ?? 0))
    : null
  const width: ThumbWidthBucket = options?.width ?? 480
  const thumbKey = createHash("sha256")
    .update(filePath)
    .digest("hex")
    .slice(0, 24)
  const thumbPath = path.join(
    THUMB_CACHE_DIR,
    seekBucket !== null
      ? `${kind}-${thumbKey}-${Math.floor(mtimeMs)}-w${width}-t${seekBucket}.jpg`
      : `${kind}-${thumbKey}-${Math.floor(mtimeMs)}-w${width}.jpg`
  )
  if (existsSync(thumbPath)) return thumbPath

  return deduplicateInFlight(inFlightThumbMap, thumbPath, () => {
    if (existsSync(thumbPath)) return Promise.resolve(thumbPath)
    return generateThumbFileUncached(
      kind,
      filePath,
      thumbPath,
      width,
      seekBucket
    )
  })
}

const streamFileWithRange = (
  c: Context<AppEnv>,
  filePath: string,
  ext: string,
  fileName: string,
  download: boolean,
  headOnly = false
): Response => {
  const stat = statSync(filePath)
  const total = stat.size
  const mime = MIME_BY_EXT[ext.toLowerCase()] ?? "application/octet-stream"
  const etag = buildFileEtag(total, stat.mtimeMs)
  const lastModified = stat.mtime.toUTCString()

  const headers = new Headers({
    "Accept-Ranges": "bytes",
    "Content-Type": mime,
    ETag: etag,
    "Last-Modified": lastModified,
  })
  if (download) {
    headers.set(
      "Content-Disposition",
      `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`
    )
  }

  const rangeHeader = c.req.header("range")
  if (!rangeHeader && matchesIfNoneMatch(c.req.header("if-none-match"), etag)) {
    return new Response(null, { status: 304, headers })
  }

  if (rangeHeader?.startsWith("bytes=")) {
    const spec = rangeHeader.slice("bytes=".length).split(",")[0]?.trim() ?? ""
    const dashIndex = spec.indexOf("-")
    if (dashIndex === -1 || total === 0) {
      headers.set("Content-Range", `bytes */${total}`)
      return new Response(null, { status: 416, headers })
    }
    const startRaw = spec.slice(0, dashIndex).trim()
    const endRaw = spec.slice(dashIndex + 1).trim()

    let start: number
    let end: number
    if (startRaw === "" && endRaw !== "") {
      // RFC 9110 suffix-byte-range: bytes=-<suffixLength>
      const suffix = Number(endRaw)
      if (!Number.isInteger(suffix) || suffix <= 0) {
        headers.set("Content-Range", `bytes */${total}`)
        return new Response(null, { status: 416, headers })
      }
      start = Math.max(0, total - suffix)
      end = total - 1
    } else {
      start = startRaw ? Number(startRaw) : Number.NaN
      end = endRaw ? Math.min(total - 1, Number(endRaw)) : total - 1
    }

    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      start >= total ||
      end >= total ||
      start > end
    ) {
      headers.set("Content-Range", `bytes */${total}`)
      return new Response(null, { status: 416, headers })
    }
    headers.set("Content-Range", `bytes ${start}-${end}/${total}`)
    headers.set("Content-Length", String(end - start + 1))
    if (headOnly) {
      return new Response(null, { status: 206, headers })
    }
    return streamToWebResponse(
      createReadStream(filePath, { start, end }),
      206,
      headers
    )
  }

  headers.set("Content-Length", String(total))
  if (headOnly) {
    return new Response(null, { status: 200, headers })
  }
  return streamToWebResponse(createReadStream(filePath), 200, headers)
}

const serveThumbFile = (
  c: Context<AppEnv>,
  filePath: string,
  contentType: string
): Response => {
  const stat = statSync(filePath)
  const etag = buildFileEtag(stat.size, stat.mtimeMs)
  const headers = new Headers({
    "Cache-Control": THUMB_CACHE_CONTROL,
    "Content-Type": contentType,
    "Content-Length": String(stat.size),
    ETag: etag,
    "Last-Modified": stat.mtime.toUTCString(),
  })
  if (matchesIfNoneMatch(c.req.header("if-none-match"), etag)) {
    return new Response(null, { status: 304, headers })
  }
  return streamToWebResponse(createReadStream(filePath), 200, headers)
}

export const registerMediaTransferEndpoints = (
  app: AppHono,
  store: MediaStore
): void => {
  app.get(`${API_BASE}/media/thumb/:itemId`, async (c) => {
    const itemId = c.req.param("itemId") ?? ""
    const item = resolveMediaItemById(store, itemId)
    if (!item) {
      return c.json({ message: "媒体文件不存在" }, 404)
    }
    if (item.kind === "photos" && item.ext === "svg") {
      return serveThumbFile(c, item.path, "image/svg+xml")
    }
    const rawTime = c.req.query("t")
    const parsedTime = rawTime !== undefined ? Number(rawTime) : Number.NaN
    const timeSec =
      item.kind === "videos" && Number.isFinite(parsedTime) && parsedTime >= 0
        ? parsedTime
        : undefined
    const width = parseThumbWidthBucket(c.req.query("w"))
    const thumbPath = await generateThumbFile(
      item.kind,
      item.path,
      item.mtimeMs,
      { timeSec, width }
    )
    if (thumbPath) {
      return serveThumbFile(c, thumbPath, "image/jpeg")
    }
    if (item.kind === "photos") {
      const mime =
        MIME_BY_EXT[item.ext.toLowerCase()] ?? "application/octet-stream"
      return serveThumbFile(c, item.path, mime)
    }
    return c.json({ message: "无法生成缩略图" }, 404)
  })

  app.on(["GET", "HEAD"], `${API_BASE}/media/stream/:itemId`, (c) => {
    const itemId = c.req.param("itemId") ?? ""
    const item = resolveMediaItemById(store, itemId)
    if (!item) {
      return c.json({ message: "媒体文件不存在" }, 404)
    }
    const download = c.req.query("download") === "1"
    return streamFileWithRange(
      c,
      item.path,
      item.ext,
      item.name,
      download,
      c.req.method === "HEAD"
    )
  })

  app.get(`${API_BASE}/media/download`, async (c) => {
    const rawIds = c.req.query("ids") ?? ""
    const ids = rawIds
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
    if (ids.length === 0) {
      return c.json({ message: "缺少下载条目 ID" }, 400)
    }
    const items = ids
      .map((id) => resolveMediaItemById(store, id))
      .filter((item): item is NonNullable<typeof item> => item !== null)
    if (items.length === 0) {
      return c.json({ message: "没有可下载的媒体文件" }, 404)
    }
    if (items.length === 1 && items[0]) {
      return streamFileWithRange(
        c,
        items[0].path,
        items[0].ext,
        items[0].name,
        true
      )
    }

    const tmpZip = path.join(
      os.tmpdir(),
      `cm-media-${Date.now()}-${Math.random().toString(16).slice(2)}.zip`
    )
    try {
      await execFileAsync(
        resolveCliBin("zip", { candidates: ["/usr/bin/zip"] }),
        ["-j", "-q", tmpZip, ...items.map((item) => item.path)],
        { timeout: 120_000 }
      )
      const stat = statSync(tmpZip)
      return streamToWebResponse(
        createReadStream(tmpZip),
        200,
        {
          "Content-Type": "application/zip",
          "Content-Length": String(stat.size),
          "Content-Disposition": `attachment; filename="media-batch-${items.length}.zip"`,
        },
        () => rmSync(tmpZip, { force: true })
      )
    } catch (error) {
      rmSync(tmpZip, { force: true })
      return c.json(
        {
          message: `打包下载失败：${error instanceof Error ? error.message : "未知错误"}`,
        },
        500
      )
    }
  })

  app.post(`${API_BASE}/media/upload`, async (c) => {
    const folderId = (c.req.query("folderId") ?? "").trim()
    const rawDirPath = (c.req.query("dirPath") ?? "").trim()
    const rawFileName = c.req.query("fileName") ?? ""
    const safeName = path.basename(rawFileName).trim()
    if ((!folderId && !rawDirPath) || !safeName) {
      return c.json({ message: "缺少目标目录或文件名" }, 400)
    }
    const kind = detectMediaKind(safeName)
    if (!kind) {
      return c.json({ message: `不支持的文件格式：${safeName}` }, 400)
    }
    let folder = folderId ? store.getFolder(folderId) : null
    if (!folder && rawDirPath) {
      const cleanTarget = path.resolve(rawDirPath)
      folder =
        store.listFolders().find((f) => {
          const rel = path.relative(path.resolve(f.path), cleanTarget)
          return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel))
        }) ?? null
    }
    if (!folder || !existsSync(folder.path)) {
      return c.json({ message: "目标目录不存在" }, 404)
    }
    let targetDir = folder.path
    if (rawDirPath) {
      const cleanTarget = path.resolve(rawDirPath)
      const rel = path.relative(path.resolve(folder.path), cleanTarget)
      if (rel.startsWith("..") || path.isAbsolute(rel)) {
        return c.json({ message: "目标子目录超出媒体库范围" }, 400)
      }
      targetDir = cleanTarget
      mkdirSync(targetDir, { recursive: true })
    }
    const destPath = path.join(targetDir, safeName)
    const skipIfExists =
      c.req.query("skipIfExists") === "1" ||
      c.req.query("skipIfExists")?.toLowerCase() === "true"
    const contentLength = Number(c.req.header("content-length") ?? 0)
    if (skipIfExists && existsSync(destPath)) {
      const existingStat = statSync(destPath)
      if (
        !existingStat.isDirectory() &&
        (contentLength <= 0 || existingStat.size === contentLength)
      ) {
        const realPath = realpathSync(destPath)
        const item = buildMediaItem({
          id: mediaItemIdFor(kind, realPath),
          kind,
          folderId: folder.id,
          path: realPath,
          name: safeName,
          size: existingStat.size,
          mtimeMs: Math.floor(existingStat.mtimeMs),
          width: null,
          height: null,
          durationSec: null,
        })
        return c.json(item, 200)
      }
    }
    const partPath = path.join(
      targetDir,
      `.${safeName}.${Date.now()}.uploading.part`
    )
    const source = webBodyToReadable(c)

    try {
      await pipeline(source, createWriteStream(partPath))
      renameSync(partPath, destPath)
      const mtimeMs = Number(c.req.query("mtimeMs") ?? 0)
      if (Number.isFinite(mtimeMs) && mtimeMs > 0) {
        const t = new Date(mtimeMs)
        utimesSync(destPath, t, t)
      }
      const realPath = realpathSync(destPath)
      const stat = statSync(realPath)
      const item = buildMediaItem({
        id: mediaItemIdFor(kind, realPath),
        kind,
        folderId: folder.id,
        path: realPath,
        name: safeName,
        size: stat.size,
        mtimeMs: Math.floor(stat.mtimeMs),
        width: null,
        height: null,
        durationSec: null,
      })
      return c.json(item, 201)
    } catch (error) {
      rmSync(partPath, { force: true })
      const status = error instanceof PublicOperationError ? error.status : 500
      return c.json(
        {
          message: error instanceof Error ? error.message : "上传失败",
        },
        status
      )
    }
  })
}

export const deleteMediaItemsSafe = async (
  store: MediaStore,
  ids: readonly string[],
  options?: {
    permanent?: boolean
    onDeletedPaths?: (paths: string[]) => void
  }
): Promise<{
  deletedIds: string[]
  failed: { id: string; reason: string }[]
  message: string
  trashed?: { sourcePath: string; trashPath: string }[]
}> => {
  const permanent = options?.permanent === true
  const verb = permanent ? "永久删除" : "回收"
  const deletedIds: string[] = []
  const deletedPaths: string[] = []
  const trashed: { sourcePath: string; trashPath: string }[] = []
  const failed: { id: string; reason: string }[] = []

  for (const id of ids) {
    const decoded = decodeMediaItemPath(id)
    if (!decoded) {
      failed.push({ id, reason: "记录不存在" })
      continue
    }
    const inConfigured = isPathInsideConfiguredFolders(store, decoded)
    const inTrash = !inConfigured && isPathInsideTrashDir(decoded)
    if (!inConfigured && !inTrash) {
      failed.push({ id, reason: "文件不在已配置目录内或已不存在" })
      continue
    }
    if (inTrash && !permanent) {
      failed.push({
        id,
        reason: "该文件已在废纸篓中，如需清理请执行永久删除",
      })
      continue
    }
    try {
      if (permanent) {
        unlinkSync(decoded)
      } else {
        const moved = await moveToTrashWithDest(decoded)
        trashed.push({ sourcePath: decoded, trashPath: moved.dest })
      }
      deletedIds.push(id)
      deletedPaths.push(decoded)
    } catch (error) {
      failed.push({
        id,
        reason: error instanceof Error ? error.message : `${verb}失败`,
      })
    }
  }

  if (deletedPaths.length > 0) {
    store.deleteMetaByPaths(deletedPaths)
    options?.onDeletedPaths?.(deletedPaths)
  }
  return {
    deletedIds,
    failed,
    message:
      deletedIds.length > 0
        ? `已${verb} ${deletedIds.length} 个文件${failed.length > 0 ? `，${failed.length} 个失败` : ""}`
        : `没有文件被${verb}`,
    ...(trashed.length > 0 ? { trashed } : {}),
  }
}

export const deleteMediaDirectorySafe = async (
  store: MediaStore,
  rawDirPath: string,
  options?: { permanent?: boolean }
): Promise<{
  deletedDirPath: string
  removedItemCount: number
  message: string
  trashPath?: string
}> => {
  const permanent = options?.permanent === true
  const trimmed = rawDirPath.trim()
  if (!trimmed || !path.isAbsolute(trimmed)) {
    throw new PublicOperationError(400, "目录路径必须为绝对路径")
  }
  if (!existsSync(trimmed)) {
    throw new PublicOperationError(404, `目录不存在：${trimmed}`)
  }
  const lst = lstatSync(trimmed)
  if (lst.isSymbolicLink() || !lst.isDirectory()) {
    throw new PublicOperationError(400, "只能操作真实存在的普通目录")
  }
  const realTarget = realpathSync(trimmed)

  const folders = store.listFolders()
  let insideSubdir = false
  for (const folder of folders) {
    try {
      const realRoot = realpathSync(folder.path)
      if (realTarget === realRoot) {
        throw new PublicOperationError(
          403,
          "不允许直接移除已配置的媒体库根目录，请在「目录」管理中移除"
        )
      }
      if (realTarget.startsWith(`${realRoot}${path.sep}`)) {
        insideSubdir = true
        break
      }
    } catch (error) {
      if (error instanceof PublicOperationError) throw error
      // 忽略已失效的配置目录
    }
  }

  if (!insideSubdir) {
    throw new PublicOperationError(403, "目录不在已配置的媒体库范围内")
  }

  const removedItemCount = countMediaFilesRecursive(realTarget)
  let trashPath: string | undefined
  if (permanent) {
    rmSync(realTarget, { recursive: true, force: false })
  } else {
    const moved = await moveToTrashWithDest(realTarget)
    trashPath = moved.dest
  }
  store.deleteMetaByPrefix(realTarget)

  const label = path.basename(realTarget) || realTarget
  return {
    deletedDirPath: realTarget,
    removedItemCount,
    message: permanent
      ? `已从磁盘永久删除目录：${label}`
      : `已回收目录至废纸篓：${label}`,
    ...(trashPath ? { trashPath } : {}),
  }
}
