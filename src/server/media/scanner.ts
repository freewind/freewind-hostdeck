import { execFile } from "node:child_process"
import { existsSync, statSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { findCliBin, resolveCliBin } from "@server/common/cli"
import { resolveTrashDir } from "@server/common/file-actions"
import { PublicOperationError } from "@server/common/public-error"
import {
  type FreewindFsIndexClient,
  getFsIndexClient,
} from "@server/fs-index/client"
import type {
  MediaCapabilitiesResponse,
  MediaDirectoriesQuery,
  MediaDirectoriesResponse,
  MediaDirectoryItem,
  MediaDiscoverDir,
  MediaDiscoverResponse,
  MediaFolderSummary,
  MediaItem,
  MediaItemDetailResponse,
  MediaItemsQueryBody,
  MediaItemsQueryResponse,
  MediaProbeInfo,
  MediaTrashResponse,
} from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import {
  ALL_MEDIA_EXTENSIONS,
  detectMediaKind,
  MEDIA_EXTENSIONS,
  type MediaKind,
} from "@shared/media"
import type { MediaMetaUpsertInput, MediaStore } from "./store"

const execFileAsync = promisify(execFile)

const MEDIA_API_VERSION = 1
const MAX_SCAN_DEPTH = 12
const SKIP_DIR_NAMES = [".git", "node_modules", ".Trash", "$RECYCLE.BIN"]
const TRASH_SKIP_DIR_NAMES = [".git", "node_modules"]

/** 媒体库回收站条目的虚拟 folderId，不与任何已配置目录冲突。 */
export const MEDIA_TRASH_FOLDER_ID = "__trash__"

/** 使用可逆 base64url 编码真实路径作为媒体条目 ID，消除对本地 SQLite 映射表的依赖。 */
export const mediaItemIdFor = (
  _kind: MediaKind,
  realFilePath: string
): string => Buffer.from(realFilePath, "utf8").toString("base64url")

export const decodeMediaItemPath = (itemId: string): string | null => {
  if (!itemId) return null
  try {
    const decoded = Buffer.from(itemId, "base64url").toString("utf8")
    if (!decoded || !path.isAbsolute(decoded)) return null
    return decoded
  } catch {
    return null
  }
}

export const buildMediaItemPaths = (
  id: string
): { streamPath: string; thumbPath: string } => {
  const encodedId = encodeURIComponent(id)
  return {
    streamPath: ApiPath.mediaStream.replace(":itemId", encodedId),
    thumbPath: ApiPath.mediaThumb.replace(":itemId", encodedId),
  }
}

export const buildMediaItem = (input: {
  id: string
  kind: MediaKind
  folderId: string
  path: string
  name: string
  size: number
  mtimeMs: number
  width: number | null
  height: number | null
  durationSec: number | null
  favorite?: boolean
  attrs?: Record<string, unknown>
}): MediaItem => {
  const { streamPath, thumbPath } = buildMediaItemPaths(input.id)
  return {
    id: input.id,
    kind: input.kind,
    folderId: input.folderId,
    path: input.path,
    dirPath: path.dirname(input.path),
    name: input.name,
    ext: path.extname(input.name).slice(1).toLowerCase(),
    size: input.size,
    mtimeMs: input.mtimeMs,
    width: input.width,
    height: input.height,
    durationSec: input.durationSec,
    streamPath,
    thumbPath,
    favorite: input.favorite === true,
    ...(input.attrs !== undefined ? { attrs: input.attrs } : {}),
  }
}

const asNonEmptyString = (val: unknown): string | null =>
  typeof val === "string" && val.trim().length > 0 ? val.trim() : null

const parseFrameRate = (raw: unknown): number | null => {
  if (typeof raw !== "string" || !raw.trim()) return null
  if (raw.includes("/")) {
    const [numStr, denStr] = raw.split("/")
    const num = Number(numStr)
    const den = Number(denStr)
    if (
      !Number.isFinite(num) ||
      !Number.isFinite(den) ||
      den <= 0 ||
      num <= 0
    ) {
      return null
    }
    return Math.round((num / den) * 100) / 100
  }
  const value = Number(raw)
  return Number.isFinite(value) && value > 0
    ? Math.round(value * 100) / 100
    : null
}

const probeDetailedMedia = async (
  filePath: string
): Promise<{
  width: number | null
  height: number | null
  durationSec: number | null
  probe: MediaProbeInfo
} | null> => {
  try {
    const { stdout } = await execFileAsync(
      resolveCliBin("ffprobe"),
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration,format_name,bit_rate:stream=width,height,codec_type,codec_name,avg_frame_rate,r_frame_rate",
        "-of",
        "json",
        filePath,
      ],
      { timeout: 5000 }
    )
    const parsed = JSON.parse(stdout) as {
      format?: {
        duration?: string
        format_name?: string
        bit_rate?: string
      }
      streams?: {
        width?: number
        height?: number
        codec_type?: string
        codec_name?: string
        avg_frame_rate?: string
        r_frame_rate?: string
      }[]
    }
    const durationRaw = Number(parsed.format?.duration)
    const durationSec =
      Number.isFinite(durationRaw) && durationRaw > 0
        ? Math.round(durationRaw)
        : null
    const bitrateRaw = Number(parsed.format?.bit_rate)
    const bitrate =
      Number.isFinite(bitrateRaw) && bitrateRaw > 0
        ? Math.round(bitrateRaw)
        : null
    const videoStream = parsed.streams?.find((s) => s.codec_type === "video")
    const audioStream = parsed.streams?.find((s) => s.codec_type === "audio")
    const width =
      typeof videoStream?.width === "number" && videoStream.width > 0
        ? videoStream.width
        : null
    const height =
      typeof videoStream?.height === "number" && videoStream.height > 0
        ? videoStream.height
        : null
    const fps =
      parseFrameRate(videoStream?.avg_frame_rate) ??
      parseFrameRate(videoStream?.r_frame_rate)
    return {
      width,
      height,
      durationSec,
      probe: {
        videoCodec: asNonEmptyString(videoStream?.codec_name),
        audioCodec: asNonEmptyString(audioStream?.codec_name),
        container: asNonEmptyString(parsed.format?.format_name),
        bitrate,
        fps,
        hasAudio: Boolean(audioStream),
      },
    }
  } catch {
    return null
  }
}

const probeVideoOrAudio = async (
  filePath: string
): Promise<{
  width: number | null
  height: number | null
  durationSec: number | null
}> => {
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
      { timeout: 3000 }
    )
    const parsed = JSON.parse(stdout) as {
      format?: { duration?: string }
      streams?: { width?: number; height?: number; codec_type?: string }[]
    }
    const durationRaw = Number(parsed.format?.duration)
    const durationSec =
      Number.isFinite(durationRaw) && durationRaw > 0
        ? Math.round(durationRaw)
        : null
    const videoStream = parsed.streams?.find((s) => s.codec_type === "video")
    const width =
      typeof videoStream?.width === "number" ? videoStream.width : null
    const height =
      typeof videoStream?.height === "number" ? videoStream.height : null
    return { width, height, durationSec }
  } catch {
    return { width: null, height: null, durationSec: null }
  }
}

export type MediaScanProgress = {
  stage: "indexing" | "scanning" | "probing"
  scannedCount: number
  probedCount: number
  probeTotal: number
  currentPath?: string | null
  counts: Record<MediaKind, number>
}

export type ScanLibraryResult = {
  items: MediaItem[]
  folderCount: number
  counts: Record<MediaKind, number>
  scannedAt: number
}

const STREAM_BATCH_SIZE = 50
const STREAM_FLUSH_MS = 120
const PROBE_BATCH_SIZE = 10
const PROBE_FLUSH_MS = 200

/**
 * 直接从 freewind-fs-index（含 attrs.db 扩展属性）读取已配置媒体目录下的全部媒体条目，
 * 不再依赖本地 SQLite 缓存表，文件增删改即时同步。
 */
export const listMediaItemsFromIndex = async (
  store: MediaStore,
  options?: {
    fsIndex?: FreewindFsIndexClient
    signal?: AbortSignal
  }
): Promise<{ items: MediaItem[]; lastScannedAt: number | null }> => {
  const folders = store.listFolders()
  if (folders.length === 0) {
    return { items: [], lastScannedAt: null }
  }
  const client = options?.fsIndex ?? getFsIndexClient()
  const status = await client.status(options?.signal)
  if (!status.ready) {
    return { items: [], lastScannedAt: null }
  }

  const favoritePaths = store.listFavoritePaths()
  const rawEntries: {
    id: string
    kind: MediaKind
    folderId: string
    path: string
    name: string
    size: number
    mtimeMs: number
  }[] = []
  const seenIds = new Set<string>()
  const extensions = [...ALL_MEDIA_EXTENSIONS]
  const excludeRules = SKIP_DIR_NAMES.map((name) => `${name}/`)

  for (const folder of folders) {
    if (options?.signal?.aborted) break
    await client.searchStream({
      roots: [folder.path],
      kind: "file",
      noHidden: true,
      ext: extensions,
      exclude: excludeRules,
      maxDepth: MAX_SCAN_DEPTH,
      limit: 0,
      signal: options?.signal,
      onItem: (file) => {
        const kind = detectMediaKind(file.name)
        if (!kind) return
        const id = mediaItemIdFor(kind, file.path)
        if (seenIds.has(id)) return
        seenIds.add(id)
        rawEntries.push({
          id,
          kind,
          folderId: folder.id,
          path: file.path,
          name: file.name,
          size: file.size,
          mtimeMs: file.mtime_ms,
        })
      },
    })
  }

  const metaMap = store.getMetaBatch(rawEntries)
  const items: MediaItem[] = rawEntries.map((entry) => {
    const meta = metaMap.get(entry.path)
    return buildMediaItem({
      id: entry.id,
      kind: entry.kind,
      folderId: entry.folderId,
      path: entry.path,
      name: entry.name,
      size: entry.size,
      mtimeMs: entry.mtimeMs,
      width: meta?.width ?? null,
      height: meta?.height ?? null,
      durationSec: meta?.durationSec ?? null,
      favorite: favoritePaths.has(entry.path),
    })
  })

  items.sort((a, b) =>
    b.mtimeMs !== a.mtimeMs
      ? b.mtimeMs - a.mtimeMs
      : a.name.localeCompare(b.name)
  )

  return { items, lastScannedAt: status.updated_at_ms }
}

/**
 * 通过 freewind-fs-index 读取系统废纸篓中的媒体文件（独立于已配置媒体目录）。
 * 注意：`.Trash` 本身是隐藏目录，检索时不得传 `noHidden: true` 或排除 `.Trash/`。
 */
export const listMediaTrashItems = async (
  store: MediaStore,
  options?: {
    fsIndex?: FreewindFsIndexClient
    signal?: AbortSignal
  }
): Promise<MediaTrashResponse> => {
  const trashDir = normalizeMediaPath(resolveTrashDir())
  const client = options?.fsIndex ?? getFsIndexClient()
  const status = await client.status(options?.signal)
  if (!status.ready) {
    return {
      trashDir,
      items: [],
      lastScannedAt: null,
      readable: false,
      error: "文件索引尚未就绪，请先在「文件索引」中建立索引",
    }
  }

  const skippedTrash = status.skipped_paths.find(
    (entry) => normalizeMediaPath(entry.path) === trashDir
  )
  if (skippedTrash) {
    return {
      trashDir,
      items: [],
      lastScannedAt: status.updated_at_ms,
      readable: false,
      error:
        "文件索引无权读取系统废纸篓，请在系统设置「隐私与安全性 → 完全磁盘访问权限」中为 freewind-fs-index 授权后刷新",
    }
  }

  const rawEntries: {
    id: string
    kind: MediaKind
    path: string
    name: string
    size: number
    mtimeMs: number
  }[] = []
  const seenIds = new Set<string>()
  const extensions = [...ALL_MEDIA_EXTENSIONS]
  const excludeRules = TRASH_SKIP_DIR_NAMES.map((name) => `${name}/`)

  await client.searchStream({
    roots: [trashDir],
    kind: "file",
    noHidden: false,
    ext: extensions,
    exclude: excludeRules,
    maxDepth: MAX_SCAN_DEPTH,
    limit: 0,
    signal: options?.signal,
    onItem: (file) => {
      const kind = detectMediaKind(file.name)
      if (!kind) return
      const id = mediaItemIdFor(kind, file.path)
      if (seenIds.has(id)) return
      seenIds.add(id)
      rawEntries.push({
        id,
        kind,
        path: file.path,
        name: file.name,
        size: file.size,
        mtimeMs: file.mtime_ms,
      })
    },
  })

  const metaMap = store.getMetaBatch(rawEntries)
  const items: MediaItem[] = rawEntries.map((entry) => {
    const meta = metaMap.get(entry.path)
    return buildMediaItem({
      id: entry.id,
      kind: entry.kind,
      folderId: MEDIA_TRASH_FOLDER_ID,
      path: entry.path,
      name: entry.name,
      size: entry.size,
      mtimeMs: entry.mtimeMs,
      width: meta?.width ?? null,
      height: meta?.height ?? null,
      durationSec: meta?.durationSec ?? null,
    })
  })

  items.sort((a, b) =>
    b.mtimeMs !== a.mtimeMs
      ? b.mtimeMs - a.mtimeMs
      : a.name.localeCompare(b.name)
  )

  return {
    trashDir,
    items,
    lastScannedAt: status.updated_at_ms,
    readable: true,
    error: null,
  }
}

/**
 * 扫描所有已配置媒体目录：
 * - 通过 `freewind-fs-index search --with-attrs --jsonl` 检索并复用 attrs.db 中已有的新鲜属性；
 * - 仅对缺失新鲜属性的视频/音频执行 ffprobe，并把探测结果直接回写到 `freewind-fs-index attrs.db`。
 */
const normalizeMediaPath = (value: string): string => {
  const resolved = path.resolve(value)
  return resolved.length > 1 ? resolved.replace(/\/+$/, "") : resolved
}

const isPathInsideRoot = (target: string, root: string): boolean => {
  const normalizedTarget = normalizeMediaPath(target)
  const normalizedRoot = normalizeMediaPath(root)
  if (normalizedTarget === normalizedRoot) return true
  if (normalizedRoot === "/") return normalizedTarget.startsWith("/")
  return normalizedTarget.startsWith(`${normalizedRoot}/`)
}

export const scanMediaLibrary = async (
  store: MediaStore,
  options?: {
    fsIndex?: FreewindFsIndexClient
    dirPath?: string
    forceProbe?: boolean
    signal?: AbortSignal
    onBatch?: (items: MediaItem[], progress: MediaScanProgress) => void
    onProbeBatch?: (items: MediaItem[], progress: MediaScanProgress) => void
    onProgress?: (progress: MediaScanProgress) => void
  }
): Promise<ScanLibraryResult> => {
  const folders = store.listFolders()
  const rawDirPath = options?.dirPath?.trim()
  let searchTargets: { folderId: string; rootPath: string }[]
  if (rawDirPath) {
    const normalizedDir = normalizeMediaPath(rawDirPath)
    const matchedFolder = folders.find((folder) =>
      isPathInsideRoot(normalizedDir, folder.path)
    )
    if (!matchedFolder) {
      throw new PublicOperationError(400, "指定目录不在已配置的媒体库目录内")
    }
    searchTargets = [{ folderId: matchedFolder.id, rootPath: normalizedDir }]
  } else {
    searchTargets = folders.map((folder) => ({
      folderId: folder.id,
      rootPath: folder.path,
    }))
  }
  const client = options?.fsIndex ?? getFsIndexClient()
  const status = await client.status(options?.signal)
  if (!status.ready) {
    throw new PublicOperationError(
      400,
      "尚未建立文件索引，请先在「文件索引」页执行全量重建"
    )
  }

  const discovered: MediaItem[] = []
  const seenIds = new Set<string>()
  const needProbe: { item: MediaItem; rawMtimeMs: number }[] = []
  const counts: Record<MediaKind, number> = {
    photos: 0,
    videos: 0,
    music: 0,
  }
  const streamEnabled = Boolean(
    options?.onBatch || options?.onProbeBatch || options?.onProgress
  )
  let pendingBatch: MediaItem[] = []
  let lastBatchFlushAt = 0
  let probedCount = 0

  const snapshotProgress = (
    stage: MediaScanProgress["stage"],
    currentPath: string | null = null
  ): MediaScanProgress => ({
    stage,
    scannedCount: discovered.length,
    probedCount,
    probeTotal: needProbe.length,
    ...(currentPath !== null ? { currentPath } : {}),
    counts: { ...counts },
  })

  const flushScanBatch = (force = false): void => {
    if (!streamEnabled || pendingBatch.length === 0) return
    const now = Date.now()
    if (
      !force &&
      pendingBatch.length < STREAM_BATCH_SIZE &&
      now - lastBatchFlushAt < STREAM_FLUSH_MS
    ) {
      return
    }
    const batch = pendingBatch
    pendingBatch = []
    lastBatchFlushAt = now
    options?.onBatch?.(batch, snapshotProgress("scanning"))
  }

  const existingFolderPaths = Array.from(
    new Set(
      searchTargets
        .map((target) => target.rootPath)
        .filter((p) => existsSync(p))
    )
  )
  if (existingFolderPaths.length > 0) {
    options?.onProgress?.(
      snapshotProgress("indexing", existingFolderPaths[0] ?? null)
    )
    await client.update({
      paths: existingFolderPaths,
      signal: options?.signal,
      onProgress: (progress) => {
        options?.onProgress?.(
          snapshotProgress(
            "indexing",
            progress.current_path ?? existingFolderPaths[0] ?? null
          )
        )
      },
    })
  }

  options?.onProgress?.(snapshotProgress("scanning"))

  const favoritePaths = store.listFavoritePaths()

  const pushCandidate = (
    folderId: string,
    filePath: string,
    entryName: string,
    size: number,
    mtimeMs: number
  ): void => {
    const kind = detectMediaKind(entryName)
    if (!kind) return

    const id = mediaItemIdFor(kind, filePath)
    if (seenIds.has(id)) return
    seenIds.add(id)

    const meta = store.getMeta(filePath, size, mtimeMs)

    const item = buildMediaItem({
      id,
      kind,
      folderId,
      path: filePath,
      name: entryName,
      size,
      mtimeMs,
      width: meta?.width ?? null,
      height: meta?.height ?? null,
      durationSec: meta?.durationSec ?? null,
      favorite: favoritePaths.has(filePath),
    })
    discovered.push(item)
    counts[kind] += 1
    if (
      (options?.forceProbe || !meta) &&
      (kind === "videos" || kind === "music")
    ) {
      needProbe.push({ item, rawMtimeMs: mtimeMs })
    }
    if (streamEnabled) {
      pendingBatch.push(item)
      flushScanBatch(false)
    }
  }

  const extensions = [...ALL_MEDIA_EXTENSIONS]
  const excludeRules = SKIP_DIR_NAMES.map((name) => `${name}/`)

  for (const target of searchTargets) {
    if (options?.signal?.aborted) break
    await client.searchStream({
      roots: [target.rootPath],
      kind: "file",
      noHidden: true,
      ext: extensions,
      exclude: excludeRules,
      maxDepth: MAX_SCAN_DEPTH,
      limit: 0,
      signal: options?.signal,
      onItem: (file) => {
        pushCandidate(
          target.folderId,
          file.path,
          file.name,
          file.size,
          file.mtime_ms
        )
      },
    })
    flushScanBatch(true)
  }

  flushScanBatch(true)

  // 有界并发元信息探测，并将结果批量写回 media_meta 缓存表
  if (needProbe.length > 0 && !options?.signal?.aborted) {
    options?.onProgress?.(snapshotProgress("probing"))
    let cursor = 0
    let pendingProbeBatch: MediaItem[] = []
    let pendingMetaWrites: MediaMetaUpsertInput[] = []
    let lastProbeFlushAt = 0

    const flushProbeBatch = async (force = false): Promise<void> => {
      if (pendingMetaWrites.length === 0 && pendingProbeBatch.length === 0) {
        return
      }
      const now = Date.now()
      if (
        !force &&
        pendingMetaWrites.length < PROBE_BATCH_SIZE &&
        now - lastProbeFlushAt < PROBE_FLUSH_MS
      ) {
        return
      }
      const metaBatch = pendingMetaWrites
      pendingMetaWrites = []
      const uiBatch = pendingProbeBatch
      pendingProbeBatch = []
      lastProbeFlushAt = now

      if (metaBatch.length > 0) {
        store.upsertMetaBatch(metaBatch)
      }
      if (streamEnabled && uiBatch.length > 0) {
        options?.onProbeBatch?.(uiBatch, snapshotProgress("probing"))
      }
    }

    const probeLimit = Math.min(4, needProbe.length)
    await Promise.all(
      Array.from({ length: probeLimit }, async () => {
        while (cursor < needProbe.length && !options?.signal?.aborted) {
          const entry = needProbe[cursor++]
          if (!entry) break
          const { item, rawMtimeMs } = entry
          const meta = await probeVideoOrAudio(item.path)
          item.width = meta.width
          item.height = meta.height
          item.durationSec = meta.durationSec
          probedCount += 1

          pendingMetaWrites.push({
            path: item.path,
            size: item.size,
            mtimeMs: rawMtimeMs,
            width: meta.width,
            height: meta.height,
            durationSec: meta.durationSec,
          })
          if (streamEnabled) {
            pendingProbeBatch.push({ ...item })
          }
          await flushProbeBatch(false)
        }
      })
    )
    await flushProbeBatch(true)
  }

  discovered.sort((a, b) =>
    b.mtimeMs !== a.mtimeMs
      ? b.mtimeMs - a.mtimeMs
      : a.name.localeCompare(b.name)
  )
  return {
    items: discovered,
    folderCount: searchTargets.length,
    counts,
    scannedAt: Date.now(),
  }
}

export type MediaDiscoverProgress = {
  stage: "scanning" | "aggregating"
  scannedNodes: number
  totalNodes: number
  matchedFiles: number
  percent: number
}

/**
 * 通过 `freewind-fs-index search --jsonl` 流式筛选全盘匹配图片、视频或音乐的目录并聚合成目录树。
 */
export const discoverMediaDirectoriesAsync = async (
  store: MediaStore,
  options?: {
    fsIndex?: FreewindFsIndexClient
    signal?: AbortSignal
    onProgress?: (progress: MediaDiscoverProgress) => void
  }
): Promise<MediaDiscoverResponse> => {
  const client = options?.fsIndex ?? getFsIndexClient()
  const status = await client.status(options?.signal)
  if (!status.ready) {
    throw new PublicOperationError(
      400,
      "尚未建立文件索引，请先在「文件索引」页执行全量重建"
    )
  }

  const totalNodes = status.dir_count + status.file_count
  const existingFolderPaths = new Set(
    store.listFolders().map((folder) => folder.path)
  )

  const dirMap = new Map<string, MediaDiscoverDir>()
  const ensureDirNode = (dirPath: string): MediaDiscoverDir => {
    const existing = dirMap.get(dirPath)
    if (existing) return existing
    const parent =
      dirPath === "/"
        ? null
        : path.posix.dirname(dirPath) === "."
          ? "/"
          : path.posix.dirname(dirPath)
    const node: MediaDiscoverDir = {
      path: dirPath,
      parentPath: parent,
      name: dirPath === "/" ? "/" : path.posix.basename(dirPath),
      directCount: 0,
      totalCount: 0,
      directSize: 0,
      totalSize: 0,
      alreadyAdded: existingFolderPaths.has(dirPath),
    }
    dirMap.set(dirPath, node)
    if (parent !== null) ensureDirNode(parent)
    return node
  }

  let matchedFiles = 0
  let lastProgressAt = 0

  options?.onProgress?.({
    stage: "scanning",
    scannedNodes: 0,
    totalNodes,
    matchedFiles: 0,
    percent: 5,
  })

  await client.searchStream({
    kind: "file",
    noHidden: true,
    ext: [...ALL_MEDIA_EXTENSIONS],
    exclude: SKIP_DIR_NAMES.map((name) => `${name}/`),
    maxDepth: 64,
    limit: 0,
    signal: options?.signal,
    onItem: (file) => {
      matchedFiles += 1
      const dirPath = path.posix.dirname(file.path) || "/"
      const leaf = ensureDirNode(dirPath)
      leaf.directCount += 1
      leaf.directSize += file.size

      let cursor: string | null = dirPath
      while (cursor !== null) {
        const node = ensureDirNode(cursor)
        node.totalCount += 1
        node.totalSize += file.size
        cursor = node.parentPath
      }

      const now = Date.now()
      if (now - lastProgressAt >= 150) {
        lastProgressAt = now
        options?.onProgress?.({
          stage: "scanning",
          scannedNodes: Math.min(totalNodes, matchedFiles),
          totalNodes,
          matchedFiles,
          percent: Math.min(
            90,
            10 + Math.round((matchedFiles / Math.max(totalNodes, 1)) * 80)
          ),
        })
      }
    },
  })

  options?.onProgress?.({
    stage: "aggregating",
    scannedNodes: totalNodes,
    totalNodes,
    matchedFiles,
    percent: 98,
  })

  const dirs = [...dirMap.values()].sort((a, b) => a.path.localeCompare(b.path))
  return {
    rootPath: "/",
    totalFiles: matchedFiles,
    totalDirs: dirs.length,
    truncated: false,
    indexedAt:
      status.updated_at_ms !== null
        ? Math.floor(status.updated_at_ms / 1000)
        : null,
    dirs,
  }
}

const extensionsForKinds = (kinds?: readonly MediaKind[]): string[] => {
  if (!kinds || kinds.length === 0) return [...ALL_MEDIA_EXTENSIONS]
  return Array.from(new Set(kinds.flatMap((kind) => MEDIA_EXTENSIONS[kind])))
}

/** 确定性 32 位哈希，保证 sortBy === "random" 在同一 randomSeed 下分页顺序稳定。 */
const deterministicHash = (seed: number, input: string): number => {
  let hash = (2166136261 ^ seed) >>> 0
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 16777619) >>> 0
  }
  return hash
}

/** 获取媒体服务能力与索引状态（供外部客户端连接测试与能力协商）。 */
export const getMediaCapabilities = async (
  store: MediaStore,
  options?: {
    fsIndex?: FreewindFsIndexClient
    signal?: AbortSignal
  }
): Promise<MediaCapabilitiesResponse> => {
  const folders = store.listFolders()
  const client = options?.fsIndex ?? getFsIndexClient()
  let fsIndexReady = false
  let lastScannedAt: number | null = null
  try {
    const status = await client.status(options?.signal)
    fsIndexReady = status.ready
    lastScannedAt = status.updated_at_ms
  } catch {
    fsIndexReady = false
    lastScannedAt = null
  }
  return {
    apiVersion: MEDIA_API_VERSION,
    hostName: os.hostname(),
    fsIndexReady,
    lastScannedAt,
    folderCount: folders.length,
    capabilities: {
      rangeStream: true,
      thumbResize: true,
      ffprobe: findCliBin("ffprobe") !== null,
    },
  }
}

/** 获取已授权媒体根目录列表及各目录的分类计数与总大小。 */
export const listMediaFoldersWithStats = async (
  store: MediaStore,
  options?: {
    fsIndex?: FreewindFsIndexClient
    signal?: AbortSignal
  }
): Promise<{
  folders: MediaFolderSummary[]
  lastScannedAt: number | null
}> => {
  const configured = store.listFolders()
  if (configured.length === 0) {
    return { folders: [], lastScannedAt: null }
  }
  const client = options?.fsIndex ?? getFsIndexClient()
  let status: { ready: boolean; updated_at_ms: number | null }
  try {
    status = await client.status(options?.signal)
  } catch {
    status = { ready: false, updated_at_ms: null }
  }

  const summaries: MediaFolderSummary[] = configured.map((folder) => ({
    ...folder,
    counts: { videos: 0, photos: 0, audio: 0 },
    totalSize: 0,
  }))

  if (!status.ready) {
    return { folders: summaries, lastScannedAt: status.updated_at_ms }
  }

  const extensions = [...ALL_MEDIA_EXTENSIONS]
  const excludeRules = SKIP_DIR_NAMES.map((name) => `${name}/`)

  for (const summary of summaries) {
    if (options?.signal?.aborted) break
    const seenIds = new Set<string>()
    await client.searchStream({
      roots: [summary.path],
      kind: "file",
      noHidden: true,
      ext: extensions,
      exclude: excludeRules,
      maxDepth: MAX_SCAN_DEPTH,
      limit: 0,
      signal: options?.signal,
      onItem: (file) => {
        const kind = detectMediaKind(file.name)
        if (!kind) return
        const id = mediaItemIdFor(kind, file.path)
        if (seenIds.has(id)) return
        seenIds.add(id)
        if (kind === "videos") summary.counts.videos += 1
        else if (kind === "photos") summary.counts.photos += 1
        else summary.counts.audio += 1
        summary.totalSize += file.size
      },
    })
  }

  return { folders: summaries, lastScannedAt: status.updated_at_ms }
}

/** 列出已授权媒体目录下的子目录统计（支持目录树与扁平列表）。 */
export const listMediaDirectories = async (
  store: MediaStore,
  query: MediaDirectoriesQuery,
  options?: {
    fsIndex?: FreewindFsIndexClient
    signal?: AbortSignal
  }
): Promise<MediaDirectoriesResponse> => {
  const allFolders = store.listFolders()
  const activeFolders = query.folderId
    ? allFolders.filter((folder) => folder.id === query.folderId)
    : allFolders

  if (query.folderId && activeFolders.length === 0) {
    throw new PublicOperationError(404, "媒体目录不存在")
  }

  const normalizedParentPath = query.parentPath
    ? normalizeMediaPath(query.parentPath)
    : null
  if (
    normalizedParentPath &&
    !activeFolders.some((folder) =>
      isPathInsideRoot(normalizedParentPath, folder.path)
    )
  ) {
    throw new PublicOperationError(400, "指定目录不在已配置的媒体库目录内")
  }

  if (activeFolders.length === 0) {
    return { indexedAt: null, directories: [] }
  }

  const client = options?.fsIndex ?? getFsIndexClient()
  const status = await client.status(options?.signal)
  if (!status.ready) {
    return { indexedAt: null, directories: [] }
  }

  const targetKinds: readonly MediaKind[] | undefined =
    query.kind === "all" ? undefined : [query.kind]
  const extensions = extensionsForKinds(targetKinds)
  const excludeRules = SKIP_DIR_NAMES.map((name) => `${name}/`)

  type DirAccumulator = MediaDirectoryItem & { coverMtimeMs: number }
  const dirMap = new Map<string, DirAccumulator>()

  const ensureDir = (
    dirPath: string,
    folderRoot: string,
    folderId: string
  ): DirAccumulator => {
    const normalized = normalizeMediaPath(dirPath)
    const existing = dirMap.get(normalized)
    if (existing) return existing
    const normalizedRoot = normalizeMediaPath(folderRoot)
    const isRoot = normalized === normalizedRoot
    const parent = isRoot ? null : normalizeMediaPath(path.dirname(normalized))
    const node: DirAccumulator = {
      path: normalized,
      parentPath: parent,
      folderId,
      name: path.basename(normalized) || normalized,
      directCount: 0,
      totalCount: 0,
      totalSize: 0,
      coverItemId: null,
      coverMtimeMs: -1,
    }
    dirMap.set(normalized, node)
    if (parent !== null && isPathInsideRoot(parent, normalizedRoot)) {
      ensureDir(parent, normalizedRoot, folderId)
    }
    return node
  }

  const searchTargets = normalizedParentPath
    ? activeFolders
        .filter((folder) => isPathInsideRoot(normalizedParentPath, folder.path))
        .map((folder) => ({
          folderId: folder.id,
          folderRoot: normalizeMediaPath(folder.path),
          searchRoot: normalizedParentPath,
        }))
    : activeFolders.map((folder) => ({
        folderId: folder.id,
        folderRoot: normalizeMediaPath(folder.path),
        searchRoot: normalizeMediaPath(folder.path),
      }))

  const seenIds = new Set<string>()
  for (const target of searchTargets) {
    if (options?.signal?.aborted) break
    await client.searchStream({
      roots: [target.searchRoot],
      kind: "file",
      noHidden: true,
      ext: extensions,
      exclude: excludeRules,
      maxDepth: MAX_SCAN_DEPTH,
      limit: 0,
      signal: options?.signal,
      onItem: (file) => {
        const kind = detectMediaKind(file.name)
        if (!kind) return
        if (targetKinds && !targetKinds.includes(kind)) return
        const id = mediaItemIdFor(kind, file.path)
        if (seenIds.has(id)) return
        seenIds.add(id)

        const itemDir = normalizeMediaPath(path.dirname(file.path))
        if (!isPathInsideRoot(itemDir, target.folderRoot)) return
        const leaf = ensureDir(itemDir, target.folderRoot, target.folderId)
        leaf.directCount += 1

        let cursor: string | null = itemDir
        while (cursor !== null) {
          const node = ensureDir(cursor, target.folderRoot, target.folderId)
          node.totalCount += 1
          node.totalSize += file.size
          if (file.mtime_ms > node.coverMtimeMs) {
            node.coverMtimeMs = file.mtime_ms
            node.coverItemId = id
          }
          cursor = node.parentPath
        }
      },
    })
  }

  let nodes = Array.from(dirMap.values())
  if (query.flat) {
    nodes = nodes.filter(
      (node) =>
        node.directCount > 0 &&
        (!normalizedParentPath ||
          isPathInsideRoot(node.path, normalizedParentPath))
    )
  } else if (normalizedParentPath) {
    nodes = nodes.filter((node) => node.parentPath === normalizedParentPath)
  }

  nodes.sort((a, b) => a.path.localeCompare(b.path))
  const directories: MediaDirectoryItem[] = nodes.map(
    ({ coverMtimeMs: _ignored, ...rest }) => rest
  )

  return {
    indexedAt: status.updated_at_ms,
    directories,
  }
}

/** 分页、筛选、排序与搜索媒体条目（供外部客户端与 Web 媒体库共用）。 */
export const queryMediaItems = async (
  store: MediaStore,
  body: MediaItemsQueryBody,
  options?: {
    fsIndex?: FreewindFsIndexClient
    signal?: AbortSignal
  }
): Promise<MediaItemsQueryResponse> => {
  const allFolders = store.listFolders()
  const activeFolders =
    body.folderIds && body.folderIds.length > 0
      ? allFolders.filter((folder) => body.folderIds?.includes(folder.id))
      : allFolders

  const normalizedDirs = (body.dirs ?? []).map((dir) => normalizeMediaPath(dir))
  for (const dir of normalizedDirs) {
    const insideAnyConfigured = allFolders.some((folder) =>
      isPathInsideRoot(dir, folder.path)
    )
    if (!insideAnyConfigured) {
      throw new PublicOperationError(400, "指定目录不在已配置的媒体库目录内")
    }
  }

  if (activeFolders.length === 0) {
    return {
      items: [],
      total: 0,
      offset: body.offset,
      limit: body.limit ?? 0,
      hasMore: false,
      lastScannedAt: null,
    }
  }

  const client = options?.fsIndex ?? getFsIndexClient()
  const status = await client.status(options?.signal)
  if (!status.ready) {
    return {
      items: [],
      total: 0,
      offset: body.offset,
      limit: body.limit ?? 0,
      hasMore: false,
      lastScannedAt: null,
    }
  }

  type SearchTarget = {
    folderId: string
    folderRoot: string
    searchRoot: string
  }
  const searchTargets: SearchTarget[] = []
  if (normalizedDirs.length > 0) {
    const seenRoots = new Set<string>()
    for (const dir of normalizedDirs) {
      if (seenRoots.has(dir)) continue
      const matchedFolder = activeFolders.find((folder) =>
        isPathInsideRoot(dir, folder.path)
      )
      if (!matchedFolder) continue
      seenRoots.add(dir)
      searchTargets.push({
        folderId: matchedFolder.id,
        folderRoot: normalizeMediaPath(matchedFolder.path),
        searchRoot: dir,
      })
    }
  } else {
    for (const folder of activeFolders) {
      const normalizedRoot = normalizeMediaPath(folder.path)
      searchTargets.push({
        folderId: folder.id,
        folderRoot: normalizedRoot,
        searchRoot: normalizedRoot,
      })
    }
  }

  if (searchTargets.length === 0) {
    return {
      items: [],
      total: 0,
      offset: body.offset,
      limit: body.limit ?? 0,
      hasMore: false,
      lastScannedAt: status.updated_at_ms,
    }
  }

  const kindFilter = body.kinds ? new Set<MediaKind>(body.kinds) : null
  const extensions = extensionsForKinds(body.kinds)
  const excludeRules = SKIP_DIR_NAMES.map((name) => `${name}/`)
  const keywordLower = body.keyword?.trim().toLowerCase() ?? ""
  const favoritePaths = store.listFavoritePaths()
  const effectiveLimit =
    typeof body.limit === "number" && body.limit > 0 ? body.limit : null

  const buildItemWithMeta = (
    entry: {
      id: string
      kind: MediaKind
      folderId: string
      path: string
      name: string
      size: number
      mtimeMs: number
      favorite: boolean
    },
    meta: ReturnType<MediaStore["getMeta"]>
  ): MediaItem => {
    const mergedAttrs: Record<string, unknown> | undefined = body.withAttrs
      ? {
          ...(meta?.probe ?? {}),
          ...(meta?.width !== null && meta?.width !== undefined
            ? { width: meta.width }
            : {}),
          ...(meta?.height !== null && meta?.height !== undefined
            ? { height: meta.height }
            : {}),
          ...(meta?.durationSec !== null && meta?.durationSec !== undefined
            ? { durationSec: meta.durationSec }
            : {}),
        }
      : undefined
    return buildMediaItem({
      id: entry.id,
      kind: entry.kind,
      folderId: entry.folderId,
      path: entry.path,
      name: entry.name,
      size: entry.size,
      mtimeMs: entry.mtimeMs,
      width: meta?.width ?? null,
      height: meta?.height ?? null,
      durationSec: meta?.durationSec ?? null,
      favorite: entry.favorite,
      attrs: mergedAttrs,
    })
  }

  // 快路径：无关键词、无收藏过滤、按 mtime/name/size 排序且搜索根互不重叠时，
  // 直接将排序 + offset/limit 分页下推给 freewind-fs-index，仅对当前页执行 1 次 SQLite 批量查询。
  const hasOverlappingTargets = searchTargets.some((a, i) =>
    searchTargets.some(
      (b, j) => i !== j && isPathInsideRoot(a.searchRoot, b.searchRoot)
    )
  )
  const pushdownSort: "mtime" | "name" | "size" | null =
    body.sortBy === "mtime" || body.sortBy === "name" || body.sortBy === "size"
      ? body.sortBy
      : null
  const canPushdownToFsIndex =
    !keywordLower &&
    !body.favoriteOnly &&
    !body.excludeFavorites &&
    !hasOverlappingTargets &&
    pushdownSort !== null

  if (canPushdownToFsIndex && pushdownSort !== null) {
    const res = await client.search({
      roots: searchTargets.map((t) => t.searchRoot),
      kind: "file",
      noHidden: true,
      ext: extensions,
      exclude: excludeRules,
      maxDepth: body.recursive ? MAX_SCAN_DEPTH : 1,
      sort: pushdownSort,
      order: body.sortOrder,
      offset: body.offset,
      limit: effectiveLimit ?? 0,
      signal: options?.signal,
    })

    const pageEntries: {
      id: string
      kind: MediaKind
      folderId: string
      path: string
      name: string
      size: number
      mtimeMs: number
      favorite: boolean
    }[] = []
    for (const file of res.items) {
      const kind = detectMediaKind(file.name)
      if (!kind) continue
      if (kindFilter && !kindFilter.has(kind)) continue
      const normalizedFilePath = normalizeMediaPath(file.path)
      const matchedTarget =
        searchTargets.find((t) =>
          isPathInsideRoot(normalizedFilePath, t.searchRoot)
        ) ?? searchTargets[0]
      if (!matchedTarget) continue
      pageEntries.push({
        id: mediaItemIdFor(kind, file.path),
        kind,
        folderId: matchedTarget.folderId,
        path: file.path,
        name: file.name,
        size: file.size,
        mtimeMs: file.mtime_ms,
        favorite: favoritePaths.has(normalizedFilePath),
      })
    }

    const metaMap = store.getMetaBatch(pageEntries)
    const paged = pageEntries.map((entry) =>
      buildItemWithMeta(entry, metaMap.get(entry.path) ?? null)
    )
    return {
      items: paged,
      total: res.total_matches,
      offset: body.offset,
      limit: effectiveLimit ?? res.total_matches,
      hasMore: res.truncated,
      lastScannedAt: status.updated_at_ms,
    }
  }

  type RawCandidate = {
    id: string
    kind: MediaKind
    folderId: string
    path: string
    name: string
    size: number
    mtimeMs: number
    favorite: boolean
  }
  const candidates: RawCandidate[] = []
  const seenIds = new Set<string>()

  for (const target of searchTargets) {
    if (options?.signal?.aborted) break
    await client.searchStream({
      roots: [target.searchRoot],
      kind: "file",
      noHidden: true,
      ext: extensions,
      exclude: excludeRules,
      maxDepth: body.recursive ? MAX_SCAN_DEPTH : 1,
      limit: 0,
      signal: options?.signal,
      onItem: (file) => {
        const kind = detectMediaKind(file.name)
        if (!kind) return
        if (kindFilter && !kindFilter.has(kind)) return

        const itemDir = normalizeMediaPath(path.dirname(file.path))
        if (!body.recursive && itemDir !== target.searchRoot) return

        if (keywordLower) {
          const relPath = path
            .relative(target.folderRoot, file.path)
            .toLowerCase()
          if (
            !file.name.toLowerCase().includes(keywordLower) &&
            !relPath.includes(keywordLower)
          ) {
            return
          }
        }

        const isFavorite = favoritePaths.has(normalizeMediaPath(file.path))
        if (body.favoriteOnly && !isFavorite) return
        if (body.excludeFavorites && isFavorite) return

        const id = mediaItemIdFor(kind, file.path)
        if (seenIds.has(id)) return
        seenIds.add(id)
        candidates.push({
          id,
          kind,
          folderId: target.folderId,
          path: file.path,
          name: file.name,
          size: file.size,
          mtimeMs: file.mtime_ms,
          favorite: isFavorite,
        })
      },
    })
  }

  // 仅当按 duration 排序时才需要排序前批量读 media_meta；其余排序先分页，再只对当前页执行 1 次批量查询。
  const preloadedMeta =
    body.sortBy === "duration" ? store.getMetaBatch(candidates) : null

  const dirFactor = body.sortOrder === "asc" ? 1 : -1
  if (body.sortBy === "random") {
    const seed = body.randomSeed ?? 0
    candidates.sort((a, b) => {
      const ha = deterministicHash(seed, a.id)
      const hb = deterministicHash(seed, b.id)
      return ha !== hb ? (ha - hb) * dirFactor : a.id.localeCompare(b.id)
    })
  } else {
    candidates.sort((a, b) => {
      let cmp = 0
      switch (body.sortBy) {
        case "mtime":
          cmp = (a.mtimeMs - b.mtimeMs) * dirFactor
          break
        case "name":
          cmp =
            a.name.localeCompare(b.name, undefined, {
              numeric: true,
              sensitivity: "base",
            }) * dirFactor
          break
        case "size":
          cmp = (a.size - b.size) * dirFactor
          break
        case "duration": {
          const da = preloadedMeta?.get(a.path)?.durationSec ?? null
          const db = preloadedMeta?.get(b.path)?.durationSec ?? null
          if (da === null && db === null) cmp = 0
          else if (da === null) cmp = 1
          else if (db === null) cmp = -1
          else cmp = (da - db) * dirFactor
          break
        }
      }
      if (cmp !== 0) return cmp
      return a.name.localeCompare(b.name)
    })
  }

  const total = candidates.length
  const pagedCandidates =
    effectiveLimit === null
      ? candidates.slice(body.offset)
      : candidates.slice(body.offset, body.offset + effectiveLimit)
  const pageMeta = preloadedMeta ?? store.getMetaBatch(pagedCandidates)
  const paged = pagedCandidates.map((entry) =>
    buildItemWithMeta(entry, pageMeta.get(entry.path) ?? null)
  )
  return {
    items: paged,
    total,
    offset: body.offset,
    limit: effectiveLimit ?? total,
    hasMore: effectiveLimit !== null && body.offset + paged.length < total,
    lastScannedAt: status.updated_at_ms,
  }
}

/**
 * 设置收藏状态：只接受落在已配置媒体目录内的条目，
 * 越界或不存在的编码路径直接跳过，不因单条脏数据整体失败。
 */
export const setMediaFavorites = (
  store: MediaStore,
  ids: readonly string[],
  favorite: boolean
): { updatedIds: string[]; favorite: boolean } => {
  const folders = store.listFolders()
  const paths: string[] = []
  const updatedIds: string[] = []
  for (const rawId of ids) {
    const id = rawId.trim()
    if (!id) continue
    const decoded = decodeMediaItemPath(id)
    if (!decoded) continue
    const normalized = normalizeMediaPath(decoded)
    const inside = folders.some((folder) =>
      isPathInsideRoot(normalized, folder.path)
    )
    if (!inside) continue
    paths.push(normalized)
    updatedIds.push(id)
  }
  store.setFavorites(paths, favorite)
  return { updatedIds, favorite }
}

/** 获取单条媒体详情，优先复用 fs-index 扩展属性，必要时按需执行 ffprobe 并回写缓存。 */
export const getMediaItemDetail = async (
  store: MediaStore,
  itemId: string,
  options?: {
    fsIndex?: FreewindFsIndexClient
    probe?: boolean
    signal?: AbortSignal
  }
): Promise<MediaItemDetailResponse> => {
  const decoded = decodeMediaItemPath(itemId)
  if (!decoded) {
    throw new PublicOperationError(404, "媒体文件不存在")
  }
  const normalizedPath = normalizeMediaPath(decoded)
  const folders = store.listFolders()
  const matchedFolder = folders.find((folder) =>
    isPathInsideRoot(normalizedPath, folder.path)
  )
  const trashDir = normalizeMediaPath(resolveTrashDir())
  const insideTrash = isPathInsideRoot(normalizedPath, trashDir)
  const effectiveFolderId =
    matchedFolder?.id ?? (insideTrash ? MEDIA_TRASH_FOLDER_ID : null)
  if (!effectiveFolderId || !existsSync(normalizedPath)) {
    throw new PublicOperationError(404, "媒体文件不存在")
  }

  let stat: ReturnType<typeof statSync>
  try {
    stat = statSync(normalizedPath)
  } catch {
    throw new PublicOperationError(404, "媒体文件不存在")
  }
  if (!stat.isFile()) {
    throw new PublicOperationError(404, "媒体文件不存在")
  }

  const name = path.basename(normalizedPath)
  const kind = detectMediaKind(name)
  if (!kind) {
    throw new PublicOperationError(404, "媒体文件不存在")
  }

  const flooredMtimeMs = Math.floor(stat.mtimeMs)
  const cachedMeta = store.getMeta(normalizedPath, stat.size, flooredMtimeMs)
  let width = cachedMeta?.width ?? null
  let height = cachedMeta?.height ?? null
  let durationSec = cachedMeta?.durationSec ?? null
  let probeInfo: MediaProbeInfo | null = cachedMeta?.probe ?? null

  if (options?.probe && !probeInfo && (kind === "videos" || kind === "music")) {
    const probed = await probeDetailedMedia(normalizedPath)
    if (probed) {
      width = probed.width ?? width
      height = probed.height ?? height
      durationSec = probed.durationSec ?? durationSec
      probeInfo = probed.probe

      store.upsertMetaBatch([
        {
          path: normalizedPath,
          size: stat.size,
          mtimeMs: flooredMtimeMs,
          width,
          height,
          durationSec,
          detailProbed: true,
          probe: probed.probe,
        },
      ])
    }
  }

  const item = buildMediaItem({
    id: mediaItemIdFor(kind, normalizedPath),
    kind,
    folderId: effectiveFolderId,
    path: normalizedPath,
    name,
    size: stat.size,
    mtimeMs: Math.floor(stat.mtimeMs),
    width,
    height,
    durationSec,
    favorite: store.isFavorite(normalizedPath),
  })

  return { item, probe: probeInfo }
}
