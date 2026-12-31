import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import {
  createReadStream,
  createWriteStream,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import { pipeline } from "node:stream/promises"
import { promisify } from "node:util"
import { resolveCliBin } from "@server/common/cli"
import {
  type AppEnv,
  type AppHono,
  streamToWebResponse,
  webBodyToReadable,
} from "@server/common/hono"
import { logduck } from "@server/common/logduck/client"
import { PublicOperationError } from "@server/common/public-error"
import { DATA_DIR } from "@server/env"
import {
  DEFAULT_MEDIA_THUMB_SIZE,
  type MediaThumbCacheItem,
  type MediaThumbCacheListResponse,
  type MediaThumbCacheStats,
} from "@shared/api-contract"
import { API_BASE } from "@shared/api-path"
import { detectMediaKind, type MediaKind } from "@shared/media"
import type { Context } from "hono"
import type SharpModule from "sharp"
import { extractJpegExifThumbnail } from "./fast-thumb"
import { buildMediaItem, decodeMediaItemPath, mediaItemIdFor } from "./scanner"
import type { MediaStore } from "./store"
import {
  isAbortError,
  LifoAbortableQueue,
  ThumbTaskAbortError,
} from "./thumb-queue"
import {
  computeSampleTimestamps,
  resolveSampleFilePath,
  sampleFileMimeType,
} from "./video-samples"

export { computeSampleTimestamps }

type SharpFn = typeof SharpModule

let sharpLoaderPromise: Promise<SharpFn | null> | null = null

/** 懒加载原生 sharp 并限制 libvips 单任务线程数，把总体 CPU 并发交由外层队列控制。 */
const loadSharp = (): Promise<SharpFn | null> => {
  if (!sharpLoaderPromise) {
    sharpLoaderPromise = import("sharp")
      .then((mod) => {
        const fn = mod.default
        fn.concurrency(1)
        return fn
      })
      .catch(() => null)
  }
  return sharpLoaderPromise
}

const execFileAsync = promisify(execFile)
const resolveThumbCacheDir = (): string =>
  path.resolve(
    process.env.HOSTDECK_THUMB_CACHE_DIR ?? path.join(DATA_DIR, "media-thumbs")
  )
const THUMB_CACHE_CONTROL = "private, max-age=86400"
const STREAM_CACHE_CONTROL = "private, max-age=86400"
const STREAM_BUDGET_MS = 1000
const THUMB_SLOW_WARN_MS = 500

export const getMediaThumbCacheStats = (): MediaThumbCacheStats => {
  const thumbCacheDir = resolveThumbCacheDir()
  if (!existsSync(thumbCacheDir)) {
    return { dir: thumbCacheDir, fileCount: 0, totalBytes: 0 }
  }
  let fileCount = 0
  let totalBytes = 0
  try {
    const entries = readdirSync(thumbCacheDir, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isFile()) continue
      try {
        const stat = statSync(path.join(thumbCacheDir, entry.name))
        fileCount += 1
        totalBytes += stat.size
      } catch {
        // 忽略并发删除中的文件
      }
    }
  } catch {
    // 忽略目录不可读
  }
  return { dir: thumbCacheDir, fileCount, totalBytes }
}

const isSafeThumbFileName = (fileName: string): boolean =>
  fileName.length > 0 &&
  !fileName.includes("/") &&
  !fileName.includes("\\") &&
  !fileName.includes("..") &&
  path.basename(fileName) === fileName

const parseThumbFileMeta = (
  name: string
): Pick<MediaThumbCacheItem, "kind" | "edge"> => {
  const kind: MediaThumbCacheItem["kind"] = name.startsWith("photos-")
    ? "photos"
    : name.startsWith("videos-")
      ? "videos"
      : "other"
  const edgeMatch = /-(?:e|w)(\d+)(?:-t\d+)?\.jpg$/i.exec(name)
  const edge = edgeMatch?.[1] ? Number(edgeMatch[1]) : null
  return {
    kind,
    edge: edge !== null && Number.isInteger(edge) ? edge : null,
  }
}

export const listMediaThumbCacheItems = (): Omit<
  MediaThumbCacheListResponse,
  "prewarm"
> => {
  const thumbCacheDir = resolveThumbCacheDir()
  if (!existsSync(thumbCacheDir)) {
    return { dir: thumbCacheDir, fileCount: 0, totalBytes: 0, items: [] }
  }
  const items: MediaThumbCacheItem[] = []
  let totalBytes = 0
  try {
    const entries = readdirSync(thumbCacheDir, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isFile() || entry.name.endsWith(".tmp.jpg")) continue
      try {
        const stat = statSync(path.join(thumbCacheDir, entry.name))
        const { kind, edge } = parseThumbFileMeta(entry.name)
        items.push({
          name: entry.name,
          kind,
          edge,
          size: stat.size,
          mtimeMs: Math.floor(stat.mtimeMs),
        })
        totalBytes += stat.size
      } catch {
        // 忽略并发删除中的文件
      }
    }
  } catch {
    // 忽略目录不可读
  }
  items.sort((a, b) => b.mtimeMs - a.mtimeMs || a.name.localeCompare(b.name))
  return {
    dir: thumbCacheDir,
    fileCount: items.length,
    totalBytes,
    items,
  }
}

export const deleteMediaThumbCacheFile = (
  fileName: string
): { deletedCount: number; freedBytes: number } => {
  if (!isSafeThumbFileName(fileName)) {
    throw new PublicOperationError(400, "非法缩略图文件名")
  }
  const thumbCacheDir = resolveThumbCacheDir()
  const fullPath = path.join(thumbCacheDir, fileName)
  if (!existsSync(fullPath)) {
    throw new PublicOperationError(404, "缩略图文件不存在")
  }
  const stat = lstatSync(fullPath)
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new PublicOperationError(400, "目标不是普通缩略图文件")
  }
  unlinkSync(fullPath)
  return { deletedCount: 1, freedBytes: stat.size }
}

export const clearMediaThumbCache = (): {
  deletedCount: number
  freedBytes: number
} => {
  const thumbCacheDir = resolveThumbCacheDir()
  if (!existsSync(thumbCacheDir)) {
    return { deletedCount: 0, freedBytes: 0 }
  }
  let deletedCount = 0
  let freedBytes = 0
  const entries = readdirSync(thumbCacheDir, { withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isFile()) continue
    const fullPath = path.join(thumbCacheDir, entry.name)
    try {
      const stat = statSync(fullPath)
      unlinkSync(fullPath)
      deletedCount += 1
      freedBytes += stat.size
    } catch {
      // 忽略并发已删文件
    }
  }
  return { deletedCount, freedBytes }
}

export const hasThumbCacheFile = (
  kind: MediaKind,
  filePath: string,
  mtimeMs: number,
  maxEdge: number
): boolean => {
  const thumbKey = createHash("sha256")
    .update(filePath)
    .digest("hex")
    .slice(0, 24)
  const thumbPath = path.join(
    resolveThumbCacheDir(),
    `${kind}-${thumbKey}-${Math.floor(mtimeMs)}-e${maxEdge}.jpg`
  )
  return existsSync(thumbPath)
}

export const isThumbQueueBusy = (): boolean => thumbQueue.isBusy

export const waitThumbQueueIdle = (signal?: AbortSignal): Promise<void> =>
  thumbQueue.waitUntilIdle(signal)

export const generateThumbFile = async (
  kind: MediaKind,
  filePath: string,
  mtimeMs: number,
  options?: {
    maxEdge?: number
    timeSec?: number
    signal?: AbortSignal
  }
): Promise<string | null> => {
  const thumbCacheDir = resolveThumbCacheDir()
  mkdirSync(thumbCacheDir, { recursive: true })
  const maxEdge = options?.maxEdge ?? DEFAULT_MEDIA_THUMB_SIZE
  const hasSeekTime =
    kind === "videos" &&
    typeof options?.timeSec === "number" &&
    Number.isFinite(options.timeSec) &&
    options.timeSec >= 0
  const seekBucket = hasSeekTime
    ? Math.max(0, Math.round(options?.timeSec ?? 0))
    : null
  const thumbKey = createHash("sha256")
    .update(filePath)
    .digest("hex")
    .slice(0, 24)
  const thumbPath = path.join(
    thumbCacheDir,
    seekBucket !== null
      ? `${kind}-${thumbKey}-${Math.floor(mtimeMs)}-e${maxEdge}-t${seekBucket}.jpg`
      : `${kind}-${thumbKey}-${Math.floor(mtimeMs)}-e${maxEdge}.jpg`
  )
  if (existsSync(thumbPath)) return thumbPath

  const buf = await generateThumbBuffer(kind, filePath, mtimeMs, options)
  if (!buf) return null
  const tmpPath = `${thumbPath}.${process.pid}.${Date.now()}.tmp.jpg`
  try {
    writeFileSync(tmpPath, buf)
    renameSync(tmpPath, thumbPath)
    return thumbPath
  } catch {
    rmSync(tmpPath, { force: true })
    return existsSync(thumbPath) ? thumbPath : null
  }
}

/** 按本机可用核数动态计算缩略图并发（取一半并限制在 1~6），兼顾多核速度与防打爆 CPU。 */
export const resolveThumbConcurrency = (
  cpuCount = os.availableParallelism()
): number => Math.max(1, Math.min(6, Math.floor(cpuCount / 2)))

/** 后端有界 LIFO 并发队列：同时运行数按本机核数动态受控。 */
const thumbQueue = new LifoAbortableQueue<Buffer | null>(
  resolveThumbConcurrency()
)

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
  targetPath: string,
  extraAllowedRoots?: readonly string[]
): boolean => {
  let realTarget: string
  try {
    const lst = lstatSync(targetPath)
    if (lst.isSymbolicLink() || !lst.isFile()) return false
    realTarget = realpathSync(targetPath)
  } catch {
    return false
  }
  const roots = [
    ...store.listFolders().map((folder) => folder.path),
    ...(extraAllowedRoots ?? []),
  ]
  return roots.some((rootPath) => {
    try {
      const realRoot = realpathSync(rootPath)
      return (
        realTarget === realRoot ||
        realTarget.startsWith(`${realRoot}${path.sep}`)
      )
    } catch {
      return false
    }
  })
}

const resolveMediaItemById = (
  store: MediaStore,
  itemId: string,
  extraAllowedRoots?: readonly string[]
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
    !isPathInsideConfiguredFolders(store, decoded, extraAllowedRoots)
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

const ATTACHED_PIC_EXTS = new Set([".mp4", ".m4v", ".mov", ".mkv"])

const execFileBuffer = (
  bin: string,
  args: string[],
  timeoutMs: number,
  signal: AbortSignal
): Promise<Buffer | null> =>
  new Promise((resolve, reject) => {
    execFile(
      bin,
      args,
      {
        encoding: "buffer",
        maxBuffer: 16 * 1024 * 1024,
        timeout: timeoutMs,
        signal,
      },
      (error, stdout) => {
        if (signal.aborted) {
          reject(new ThumbTaskAbortError())
          return
        }
        if (error || !stdout || stdout.length === 0) {
          resolve(null)
          return
        }
        resolve(stdout)
      }
    )
  })

const generateThumbBufferUncached = async (
  kind: MediaKind,
  filePath: string,
  maxEdge: number,
  seekBucket: number | null,
  signal: AbortSignal
): Promise<Buffer | null> => {
  if (signal.aborted) {
    throw new ThumbTaskAbortError()
  }

  const ffmpegScaleFastExpr = `scale='min(${maxEdge},iw)':'min(${maxEdge},ih)':force_original_aspect_ratio=decrease:flags=fast_bilinear`
  const ext = path.extname(filePath).toLowerCase()

  if (kind === "photos") {
    // 1. JPEG 优先直接读 EXIF 内嵌缩略图（零解码，< 1ms）
    if (ext === ".jpg" || ext === ".jpeg") {
      const exifThumb = extractJpegExifThumbnail(filePath)
      if (exifThumb) return exifThumb
    }

    // 2. sharp（libvips）直接输出内存 JPEG Buffer，不写磁盘
    const sharpFn = await loadSharp()
    if (sharpFn) {
      try {
        return await sharpFn(filePath, {
          failOn: "none",
          limitInputPixels: false,
        })
          .rotate()
          .resize({
            width: maxEdge,
            height: maxEdge,
            fit: "inside",
            withoutEnlargement: true,
          })
          .jpeg({ quality: 75 })
          .toBuffer()
      } catch (error) {
        if (signal.aborted || isAbortError(error)) {
          throw new ThumbTaskAbortError()
        }
        // HEIC/特殊格式回落 sips / ffmpeg
      }
    }

    // 3. macOS 回落 sips（临时文件读完即删）
    if (process.platform === "darwin") {
      const tmpPath = path.join(
        os.tmpdir(),
        `hostdeck-thumb-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.jpg`
      )
      try {
        await execFileAsync(
          "/usr/bin/sips",
          [
            "-s",
            "format",
            "jpeg",
            "-Z",
            String(maxEdge),
            filePath,
            "--out",
            tmpPath,
          ],
          { timeout: 8_000, signal }
        )
        if (signal.aborted) throw new ThumbTaskAbortError()
        if (existsSync(tmpPath)) {
          const buf = readFileSync(tmpPath)
          if (buf.length > 0) return buf
        }
      } catch (error) {
        if (signal.aborted || isAbortError(error)) {
          throw new ThumbTaskAbortError()
        }
      } finally {
        rmSync(tmpPath, { force: true })
      }
    }

    // 4. ffmpeg 管道直出内存 JPEG
    return execFileBuffer(
      resolveCliBin("ffmpeg"),
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-threads",
        "1",
        "-i",
        filePath,
        "-vf",
        ffmpegScaleFastExpr,
        "-frames:v",
        "1",
        "-q:v",
        "5",
        "-f",
        "image2pipe",
        "-vcodec",
        "mjpeg",
        "pipe:1",
      ],
      10_000,
      signal
    )
  }

  if (kind === "videos") {
    const ffmpegBin = resolveCliBin("ffmpeg")

    // 1. 默认封面优先尝试读取容器内嵌封面流（attached_pic）
    if (seekBucket === null && ATTACHED_PIC_EXTS.has(ext)) {
      const cover = await execFileBuffer(
        ffmpegBin,
        [
          "-hide_banner",
          "-loglevel",
          "error",
          "-i",
          filePath,
          "-map",
          "0:v:m:attached_pic",
          "-frames:v",
          "1",
          "-vf",
          ffmpegScaleFastExpr,
          "-q:v",
          "5",
          "-f",
          "image2pipe",
          "-vcodec",
          "mjpeg",
          "pipe:1",
        ],
        5_000,
        signal
      )
      if (
        cover &&
        cover.length >= 2 &&
        cover[0] === 0xff &&
        cover[1] === 0xd8
      ) {
        return cover
      }
    }

    // 2. 优先只解关键帧 + 跳过音字幕数据流 + fast_bilinear 管道直出
    const seekPoints = seekBucket !== null ? [String(seekBucket)] : ["1", "0"]
    for (const seek of seekPoints) {
      if (signal.aborted) throw new ThumbTaskAbortError()
      const fast = await execFileBuffer(
        ffmpegBin,
        [
          "-hide_banner",
          "-loglevel",
          "error",
          "-skip_frame",
          "nokey",
          "-ss",
          seek,
          "-i",
          filePath,
          "-map",
          "0:v:0",
          "-frames:v",
          "1",
          "-an",
          "-sn",
          "-dn",
          "-vf",
          ffmpegScaleFastExpr,
          "-q:v",
          "5",
          "-f",
          "image2pipe",
          "-vcodec",
          "mjpeg",
          "pipe:1",
        ],
        12_000,
        signal
      )
      if (fast && fast.length >= 2 && fast[0] === 0xff && fast[1] === 0xd8) {
        return fast
      }

      // 关键帧跳过未命中时（如部分老 AVI），回落常规解码
      const normal = await execFileBuffer(
        ffmpegBin,
        [
          "-hide_banner",
          "-loglevel",
          "error",
          "-ss",
          seek,
          "-i",
          filePath,
          "-map",
          "0:v:0",
          "-frames:v",
          "1",
          "-an",
          "-sn",
          "-dn",
          "-vf",
          ffmpegScaleFastExpr,
          "-q:v",
          "5",
          "-f",
          "image2pipe",
          "-vcodec",
          "mjpeg",
          "pipe:1",
        ],
        12_000,
        signal
      )
      if (
        normal &&
        normal.length >= 2 &&
        normal[0] === 0xff &&
        normal[1] === 0xd8
      ) {
        return normal
      }
    }
  }

  return null
}

export const generateThumbBuffer = async (
  kind: MediaKind,
  filePath: string,
  mtimeMs: number,
  options?: {
    maxEdge?: number
    timeSec?: number
    signal?: AbortSignal
  }
): Promise<Buffer | null> => {
  const maxEdge = options?.maxEdge ?? DEFAULT_MEDIA_THUMB_SIZE
  const hasSeekTime =
    kind === "videos" &&
    typeof options?.timeSec === "number" &&
    Number.isFinite(options.timeSec) &&
    options.timeSec >= 0
  const seekBucket = hasSeekTime
    ? Math.max(0, Math.round(options?.timeSec ?? 0))
    : null
  const queueKey =
    seekBucket !== null
      ? `${kind}:${filePath}:${Math.floor(mtimeMs)}:e${maxEdge}:t${seekBucket}`
      : `${kind}:${filePath}:${Math.floor(mtimeMs)}:e${maxEdge}`

  return thumbQueue.enqueue(
    queueKey,
    (taskSignal) =>
      generateThumbBufferUncached(
        kind,
        filePath,
        maxEdge,
        seekBucket,
        taskSignal
      ),
    options?.signal
  )
}

const streamFileWithRange = (
  c: Context<AppEnv>,
  filePath: string,
  ext: string,
  fileName: string,
  download: boolean,
  headOnly = false,
  telemetry?: {
    startedAt: number
    resolveMs: number
    thumbQueueActive: number
    thumbQueuePending: number
  }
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
  } else {
    headers.set("Cache-Control", STREAM_CACHE_CONTROL)
  }

  const rangeHeader = c.req.header("range")
  const emitStreamLog = (status: number, bytes: number) => {
    if (!telemetry || headOnly) return
    const totalMs = Math.round(performance.now() - telemetry.startedAt)
    const streamMs = Math.max(0, totalMs - telemetry.resolveMs)
    const aborted = c.req.raw.signal.aborted
    const isSlow = totalMs > STREAM_BUDGET_MS
    logduck[isSlow || aborted ? "warn" : "info"](
      aborted ? "媒体流传输已中断" : "媒体流传输完成",
      {
        tag: "media-stream",
        durationMs: totalMs,
        extra: {
          ext: ext.toLowerCase(),
          status,
          bytes,
          file_size: total,
          download,
          range: rangeHeader ?? null,
          resolve_ms: telemetry.resolveMs,
          stream_ms: streamMs,
          aborted,
          thumb_queue_active: telemetry.thumbQueueActive,
          thumb_queue_pending: telemetry.thumbQueuePending,
          budget_ms: STREAM_BUDGET_MS,
        },
      }
    )
  }

  if (!rangeHeader && matchesIfNoneMatch(c.req.header("if-none-match"), etag)) {
    emitStreamLog(304, 0)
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
    const rangeBytes = end - start + 1
    headers.set("Content-Range", `bytes ${start}-${end}/${total}`)
    headers.set("Content-Length", String(rangeBytes))
    if (headOnly) {
      return new Response(null, { status: 206, headers })
    }
    const stream = createReadStream(filePath, { start, end })
    return streamToWebResponse(stream, 206, headers, () => {
      emitStreamLog(206, rangeBytes)
    })
  }

  headers.set("Content-Length", String(total))
  if (headOnly) {
    return new Response(null, { status: 200, headers })
  }
  const stream = createReadStream(filePath)
  return streamToWebResponse(stream, 200, headers, () => {
    emitStreamLog(200, total)
  })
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

const serveThumbBuffer = (
  c: Context<AppEnv>,
  buf: Buffer,
  contentType: string,
  etag: string,
  lastModified: string
): Response => {
  const headers = new Headers({
    "Content-Type": contentType,
    "Content-Length": String(buf.length),
    "Cache-Control": THUMB_CACHE_CONTROL,
    ETag: etag,
    "Last-Modified": lastModified,
  })
  if (matchesIfNoneMatch(c.req.header("if-none-match"), etag)) {
    return new Response(null, { status: 304, headers })
  }
  return new Response(new Uint8Array(buf), { status: 200, headers })
}

const DEFAULT_LIVE_SAMPLE_COUNT = 12
const MAX_LIVE_SAMPLE_COUNT = 48
const durationProbeInFlight = new Map<string, Promise<number | null>>()

const probeVideoDurationCached = async (
  store: MediaStore,
  filePath: string,
  size: number,
  mtimeMs: number
): Promise<number | null> => {
  const flooredMtime = Math.floor(mtimeMs)
  const cached = store.getMeta(filePath, size, flooredMtime)
  if (cached?.durationSec && cached.durationSec > 0) {
    return cached.durationSec
  }
  const inflightKey = `${filePath}:${size}:${flooredMtime}`
  const existing = durationProbeInFlight.get(inflightKey)
  if (existing) return existing

  const promise = (async (): Promise<number | null> => {
    try {
      const { stdout } = await execFileAsync(
        resolveCliBin("ffprobe"),
        [
          "-v",
          "error",
          "-show_entries",
          "format=duration:stream=width,height,codec_type",
          "-of",
          "json",
          filePath,
        ],
        { timeout: 10_000 }
      )
      const parsed = JSON.parse(stdout) as {
        format?: { duration?: string }
        streams?: {
          width?: number
          height?: number
          codec_type?: string
        }[]
      }
      const rawDuration = Number(parsed.format?.duration)
      const durationSec =
        Number.isFinite(rawDuration) && rawDuration > 0
          ? Math.round(rawDuration)
          : null
      const videoStream = parsed.streams?.find((s) => s.codec_type === "video")
      const width =
        typeof videoStream?.width === "number" && videoStream.width > 0
          ? videoStream.width
          : null
      const height =
        typeof videoStream?.height === "number" && videoStream.height > 0
          ? videoStream.height
          : null
      if (durationSec && durationSec > 0) {
        store.upsertMetaBatch([
          {
            path: filePath,
            size,
            mtimeMs: flooredMtime,
            width,
            height,
            durationSec,
            detailProbed: false,
          },
        ])
      }
      return durationSec
    } catch {
      return null
    } finally {
      durationProbeInFlight.delete(inflightKey)
    }
  })()

  durationProbeInFlight.set(inflightKey, promise)
  return promise
}

const isJpegBuffer = (buf: Buffer | null): buf is Buffer =>
  buf !== null && buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xd8

/** 实时抽取视频指定时间点的样图帧（内存 JPEG，走 LIFO 可取消并发队列）。 */
const extractVideoSampleFrameBuffer = async (
  filePath: string,
  mtimeMs: number,
  timeSec: number,
  options: { maxEdge: number; full: boolean; signal: AbortSignal }
): Promise<Buffer | null> => {
  const modeTag = options.full ? "full" : `e${options.maxEdge}`
  const queueKey = `sample:${filePath}:${Math.floor(mtimeMs)}:t${timeSec.toFixed(2)}:${modeTag}`
  const ffmpegBin = resolveCliBin("ffmpeg")
  const seek = timeSec.toFixed(3)
  const outputArgs = options.full
    ? ["-q:v", "3"]
    : [
        "-vf",
        `scale='min(${options.maxEdge},iw)':'min(${options.maxEdge},ih)':force_original_aspect_ratio=decrease:flags=fast_bilinear`,
        "-q:v",
        "5",
      ]

  return thumbQueue.enqueue(
    queueKey,
    async (taskSignal) => {
      if (taskSignal.aborted) throw new ThumbTaskAbortError()
      const fast = await execFileBuffer(
        ffmpegBin,
        [
          "-hide_banner",
          "-loglevel",
          "error",
          "-skip_frame",
          "nokey",
          "-ss",
          seek,
          "-i",
          filePath,
          "-map",
          "0:v:0",
          "-frames:v",
          "1",
          "-an",
          "-sn",
          "-dn",
          ...outputArgs,
          "-f",
          "image2pipe",
          "-vcodec",
          "mjpeg",
          "pipe:1",
        ],
        12_000,
        taskSignal
      )
      if (isJpegBuffer(fast)) return fast

      const normal = await execFileBuffer(
        ffmpegBin,
        [
          "-hide_banner",
          "-loglevel",
          "error",
          "-ss",
          seek,
          "-i",
          filePath,
          "-map",
          "0:v:0",
          "-frames:v",
          "1",
          "-an",
          "-sn",
          "-dn",
          ...outputArgs,
          "-f",
          "image2pipe",
          "-vcodec",
          "mjpeg",
          "pipe:1",
        ],
        12_000,
        taskSignal
      )
      return isJpegBuffer(normal) ? normal : null
    },
    options.signal
  )
}

export const registerMediaTransferEndpoints = (
  app: AppHono,
  store: MediaStore,
  getExtraAllowedRoots?: () => string[]
): void => {
  const resolveItem = (itemId: string) =>
    resolveMediaItemById(store, itemId, getExtraAllowedRoots?.())
  app.get(`${API_BASE}/media/thumbs/file/:fileName`, (c) => {
    const fileName = c.req.param("fileName") ?? ""
    if (!isSafeThumbFileName(fileName)) {
      return c.json({ message: "非法缩略图文件名" }, 400)
    }
    const fullPath = path.join(resolveThumbCacheDir(), fileName)
    if (!existsSync(fullPath)) {
      return c.json({ message: "缩略图文件不存在" }, 404)
    }
    const lst = lstatSync(fullPath)
    if (lst.isSymbolicLink() || !lst.isFile()) {
      return c.json({ message: "目标不是普通文件" }, 400)
    }
    return serveThumbFile(c, fullPath, "image/jpeg")
  })

  app.get(
    `${API_BASE}/media/samples/thumb/:fingerprint/:fileName`,
    async (c) => {
      const fingerprint = c.req.param("fingerprint") ?? ""
      const fileName = c.req.param("fileName") ?? ""
      const fullPath = resolveSampleFilePath(fingerprint, fileName)
      if (!fullPath) {
        return c.json({ message: "样图文件不存在" }, 404)
      }
      const stat = statSync(fullPath)
      const maxEdge = store.getThumbSize()
      if (store.getThumbCacheEnabled()) {
        let thumbPath: string | null
        try {
          thumbPath = await generateThumbFile(
            "photos",
            fullPath,
            Math.floor(stat.mtimeMs),
            { maxEdge, signal: c.req.raw.signal }
          )
        } catch (error) {
          if (isAbortError(error) || c.req.raw.signal.aborted) {
            return new Response(null, { status: 499 })
          }
          throw error
        }
        return serveThumbFile(
          c,
          thumbPath ?? fullPath,
          thumbPath ? "image/jpeg" : sampleFileMimeType(fileName)
        )
      }
      const etag = `"${stat.size}-${Math.floor(stat.mtimeMs)}-e${maxEdge}"`
      if (matchesIfNoneMatch(c.req.header("if-none-match"), etag)) {
        return new Response(null, {
          status: 304,
          headers: {
            "Cache-Control": THUMB_CACHE_CONTROL,
            ETag: etag,
            "Last-Modified": stat.mtime.toUTCString(),
          },
        })
      }
      let thumbBuf: Buffer | null
      try {
        thumbBuf = await generateThumbBuffer(
          "photos",
          fullPath,
          Math.floor(stat.mtimeMs),
          { maxEdge, signal: c.req.raw.signal }
        )
      } catch (error) {
        if (isAbortError(error) || c.req.raw.signal.aborted) {
          return new Response(null, { status: 499 })
        }
        throw error
      }
      if (!thumbBuf) {
        return serveThumbFile(c, fullPath, sampleFileMimeType(fileName))
      }
      return serveThumbBuffer(
        c,
        thumbBuf,
        "image/jpeg",
        etag,
        stat.mtime.toUTCString()
      )
    }
  )

  app.get(`${API_BASE}/media/samples/file/:fingerprint/:fileName`, (c) => {
    const fingerprint = c.req.param("fingerprint") ?? ""
    const fileName = c.req.param("fileName") ?? ""
    const fullPath = resolveSampleFilePath(fingerprint, fileName)
    if (!fullPath) {
      return c.json({ message: "样图文件不存在" }, 404)
    }
    return serveThumbFile(c, fullPath, sampleFileMimeType(fileName))
  })

  app.get(`${API_BASE}/media/samples/live/:itemId/:index`, async (c) => {
    const itemId = c.req.param("itemId") ?? ""
    const item = resolveItem(itemId)
    if (item?.kind !== "videos") {
      return c.json({ message: "视频文件不存在" }, 404)
    }
    const rawCount = c.req.query("count")
    const parsedCount = rawCount !== undefined ? Number(rawCount) : Number.NaN
    const count =
      Number.isInteger(parsedCount) && parsedCount >= 1
        ? Math.min(MAX_LIVE_SAMPLE_COUNT, parsedCount)
        : DEFAULT_LIVE_SAMPLE_COUNT
    const index = Number(c.req.param("index") ?? "")
    if (!Number.isInteger(index) || index < 1 || index > count) {
      return c.json({ message: "样图序号无效" }, 400)
    }
    const full = c.req.query("full") === "1"
    const maxEdge = store.getThumbSize()
    const stat = statSync(item.path)

    // 开启样图预生成时，优先读取已落盘的样图文件（zero ffmpeg）
    if (store.getSampleCacheEnabled()) {
      const stored = store.getMediaSampleByPath(item.path)
      const storedFileName = stored?.files[index - 1]
      if (stored && storedFileName) {
        const storedPath = resolveSampleFilePath(
          stored.fingerprint,
          storedFileName
        )
        if (storedPath) {
          if (full) {
            return serveThumbFile(
              c,
              storedPath,
              sampleFileMimeType(storedFileName)
            )
          }
          const storedStat = statSync(storedPath)
          if (store.getThumbCacheEnabled()) {
            try {
              const thumbPath = await generateThumbFile(
                "photos",
                storedPath,
                Math.floor(storedStat.mtimeMs),
                { maxEdge, signal: c.req.raw.signal }
              )
              return serveThumbFile(
                c,
                thumbPath ?? storedPath,
                thumbPath ? "image/jpeg" : sampleFileMimeType(storedFileName)
              )
            } catch (error) {
              if (isAbortError(error) || c.req.raw.signal.aborted) {
                return new Response(null, { status: 499 })
              }
              throw error
            }
          }
          const etag = `"${storedStat.size}-${Math.floor(storedStat.mtimeMs)}-e${maxEdge}"`
          if (matchesIfNoneMatch(c.req.header("if-none-match"), etag)) {
            return new Response(null, {
              status: 304,
              headers: {
                "Cache-Control": THUMB_CACHE_CONTROL,
                ETag: etag,
                "Last-Modified": storedStat.mtime.toUTCString(),
              },
            })
          }
          try {
            const thumbBuf = await generateThumbBuffer(
              "photos",
              storedPath,
              Math.floor(storedStat.mtimeMs),
              { maxEdge, signal: c.req.raw.signal }
            )
            if (thumbBuf) {
              return serveThumbBuffer(
                c,
                thumbBuf,
                "image/jpeg",
                etag,
                storedStat.mtime.toUTCString()
              )
            }
          } catch (error) {
            if (isAbortError(error) || c.req.raw.signal.aborted) {
              return new Response(null, { status: 499 })
            }
            throw error
          }
          return serveThumbFile(
            c,
            storedPath,
            sampleFileMimeType(storedFileName)
          )
        }
      }
    }

    const modeTag = full ? "full" : `e${maxEdge}`
    const etag = `"live-${stat.size}-${Math.floor(stat.mtimeMs)}-n${count}-i${index}-${modeTag}"`
    if (matchesIfNoneMatch(c.req.header("if-none-match"), etag)) {
      return new Response(null, {
        status: 304,
        headers: {
          "Cache-Control": THUMB_CACHE_CONTROL,
          ETag: etag,
          "Last-Modified": stat.mtime.toUTCString(),
        },
      })
    }
    const durationSec = await probeVideoDurationCached(
      store,
      item.path,
      stat.size,
      stat.mtimeMs
    )
    if (!durationSec || durationSec <= 0) {
      return c.json({ message: "无法获取视频时长" }, 404)
    }
    const timestamps = computeSampleTimestamps(durationSec, count)
    const targetSec = timestamps[index - 1] ?? 0
    let frameBuf: Buffer | null
    try {
      frameBuf = await extractVideoSampleFrameBuffer(
        item.path,
        Math.floor(stat.mtimeMs),
        targetSec,
        {
          maxEdge,
          full,
          signal: c.req.raw.signal,
        }
      )
    } catch (error) {
      if (isAbortError(error) || c.req.raw.signal.aborted) {
        return new Response(null, { status: 499 })
      }
      throw error
    }
    if (!frameBuf) {
      return c.json({ message: "无法截取视频样图帧" }, 404)
    }
    return serveThumbBuffer(
      c,
      frameBuf,
      "image/jpeg",
      etag,
      stat.mtime.toUTCString()
    )
  })

  app.get(`${API_BASE}/media/thumb/:itemId`, async (c) => {
    const startedAt = performance.now()
    const itemId = c.req.param("itemId") ?? ""
    const item = resolveItem(itemId)
    if (!item) {
      return c.json({ message: "媒体文件不存在" }, 404)
    }
    if (item.kind === "photos" && item.ext === "svg") {
      return serveThumbFile(c, item.path, "image/svg+xml")
    }
    const maxEdge = store.getThumbSize()
    const rawTime = c.req.query("t")
    const parsedTime = rawTime !== undefined ? Number(rawTime) : Number.NaN
    const timeSec =
      item.kind === "videos" && Number.isFinite(parsedTime) && parsedTime >= 0
        ? parsedTime
        : undefined
    const fileStat = statSync(item.path)
    const seekTag = timeSec !== undefined ? `-t${Math.round(timeSec)}` : ""
    const etag = `"${fileStat.size}-${Math.floor(fileStat.mtimeMs)}-e${maxEdge}${seekTag}"`
    if (matchesIfNoneMatch(c.req.header("if-none-match"), etag)) {
      return new Response(null, {
        status: 304,
        headers: {
          "Cache-Control": THUMB_CACHE_CONTROL,
          ETag: etag,
          "Last-Modified": fileStat.mtime.toUTCString(),
        },
      })
    }
    const queueActive = thumbQueue.activeCount
    const queuePending = thumbQueue.pendingCount
    const useDiskCache = store.getThumbCacheEnabled()
    let thumbPath: string | null = null
    let thumbBuf: Buffer | null = null
    try {
      if (useDiskCache) {
        thumbPath = await generateThumbFile(
          item.kind,
          item.path,
          item.mtimeMs,
          {
            maxEdge,
            timeSec,
            signal: c.req.raw.signal,
          }
        )
      } else {
        thumbBuf = await generateThumbBuffer(
          item.kind,
          item.path,
          item.mtimeMs,
          {
            maxEdge,
            timeSec,
            signal: c.req.raw.signal,
          }
        )
      }
    } catch (error) {
      if (isAbortError(error) || c.req.raw.signal.aborted) {
        return new Response(null, { status: 499 })
      }
      throw error
    }
    const durationMs = Math.round(performance.now() - startedAt)
    if (durationMs >= THUMB_SLOW_WARN_MS) {
      logduck.warn("缩略图生成过慢", {
        tag: "media-thumb",
        durationMs,
        extra: {
          kind: item.kind,
          ext: item.ext,
          live: !useDiskCache,
          queue_active: queueActive,
          queue_pending: queuePending,
          budget_ms: THUMB_SLOW_WARN_MS,
        },
      })
    }
    if (thumbPath) {
      return serveThumbFile(c, thumbPath, "image/jpeg")
    }
    if (thumbBuf) {
      return serveThumbBuffer(
        c,
        thumbBuf,
        "image/jpeg",
        etag,
        fileStat.mtime.toUTCString()
      )
    }
    if (item.kind === "photos") {
      const mime =
        MIME_BY_EXT[item.ext.toLowerCase()] ?? "application/octet-stream"
      return serveThumbFile(c, item.path, mime)
    }
    return c.json({ message: "无法生成缩略图" }, 404)
  })

  app.on(["GET", "HEAD"], `${API_BASE}/media/stream/:itemId`, (c) => {
    const startedAt = performance.now()
    const thumbQueueActive = thumbQueue.activeCount
    const thumbQueuePending = thumbQueue.pendingCount
    const itemId = c.req.param("itemId") ?? ""
    const item = resolveItem(itemId)
    const resolveMs = Math.round(performance.now() - startedAt)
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
      c.req.method === "HEAD",
      {
        startedAt,
        resolveMs,
        thumbQueueActive,
        thumbQueuePending,
      }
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
      .map((id) => resolveItem(id))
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

const collectMediaFilePathsRecursive = (dirPath: string): string[] => {
  const files: string[] = []
  try {
    const entries = readdirSync(dirPath, { withFileTypes: true })
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name)
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        files.push(...collectMediaFilePathsRecursive(fullPath))
      } else if (entry.isFile() && detectMediaKind(entry.name)) {
        files.push(fullPath)
      }
    }
  } catch {
    // 忽略无权读取的子项
  }
  return files
}

export const deleteMediaItemsSafe = async (
  store: MediaStore,
  ids: readonly string[],
  options?: {
    permanent?: boolean
    extraAllowedRoots?: readonly string[]
    onDeletedPaths?: (paths: string[]) => void
  }
): Promise<{
  deletedIds: string[]
  failed: { id: string; reason: string }[]
  message: string
}> => {
  const permanent = options?.permanent === true
  const verb = permanent ? "永久删除" : "回收"
  const deletedIds: string[] = []
  const deletedPaths: string[] = []
  const markedTrashPaths: string[] = []
  const failed: { id: string; reason: string }[] = []

  for (const id of ids) {
    const decoded = decodeMediaItemPath(id)
    if (!decoded) {
      failed.push({ id, reason: "记录不存在" })
      continue
    }
    if (
      !isPathInsideConfiguredFolders(store, decoded, options?.extraAllowedRoots)
    ) {
      failed.push({ id, reason: "文件不在已配置目录内或已不存在" })
      continue
    }
    try {
      if (permanent) {
        unlinkSync(decoded)
        deletedPaths.push(decoded)
      } else {
        markedTrashPaths.push(decoded)
      }
      deletedIds.push(id)
    } catch (error) {
      failed.push({
        id,
        reason: error instanceof Error ? error.message : `${verb}失败`,
      })
    }
  }

  if (markedTrashPaths.length > 0) {
    store.setTrashed(markedTrashPaths, true)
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

  const label = path.basename(realTarget) || realTarget
  if (permanent) {
    const removedItemCount = countMediaFilesRecursive(realTarget)
    rmSync(realTarget, { recursive: true, force: false })
    store.deleteMetaByPrefix(realTarget)
    return {
      deletedDirPath: realTarget,
      removedItemCount,
      message: `已从磁盘永久删除目录：${label}`,
    }
  }

  const mediaPaths = collectMediaFilePathsRecursive(realTarget)
  store.setTrashed(mediaPaths, true)
  return {
    deletedDirPath: realTarget,
    removedItemCount: mediaPaths.length,
    message: `已回收目录下 ${mediaPaths.length} 项：${label}`,
  }
}
