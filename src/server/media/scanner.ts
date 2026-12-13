import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import path from "node:path"
import { promisify } from "node:util"
import { resolveCliBin } from "@server/common/cli"
import { PublicOperationError } from "@server/common/public-error"
import {
  type FreewindFsIndexClient,
  type FsIndexAttrSetItem,
  getFsIndexClient,
} from "@server/fs-index/client"
import type {
  MediaDiscoverDir,
  MediaDiscoverResponse,
  MediaItem,
} from "@shared/api-contract"
import {
  ALL_MEDIA_EXTENSIONS,
  detectMediaKind,
  type MediaKind,
} from "@shared/media"
import type { MediaStore } from "./store"

const execFileAsync = promisify(execFile)

const MAX_SCAN_DEPTH = 12
const MAX_MEDIA_ITEMS = 30_000
const SKIP_DIR_NAMES = [".git", "node_modules", ".Trash", "$RECYCLE.BIN"]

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

const asPositiveInt = (val: unknown): number | null =>
  typeof val === "number" && Number.isFinite(val) && val > 0
    ? Math.round(val)
    : null

const extractMediaAttrs = (
  attrs?: Record<string, unknown>
): {
  width: number | null
  height: number | null
  durationSec: number | null
  probed: boolean
} => {
  if (!attrs) {
    return { width: null, height: null, durationSec: null, probed: false }
  }
  const width = asPositiveInt(attrs.width)
  const height = asPositiveInt(attrs.height)
  const durationSec = asPositiveInt(attrs.duration_sec)
  const probed =
    durationSec !== null ||
    width !== null ||
    height !== null ||
    attrs.media_probed === true
  return { width, height, durationSec, probed }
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

  const items: MediaItem[] = []
  const seenIds = new Set<string>()
  const extensions = [...ALL_MEDIA_EXTENSIONS]
  const excludeRules = SKIP_DIR_NAMES.map((name) => `${name}/`)

  for (const folder of folders) {
    if (options?.signal?.aborted || items.length >= MAX_MEDIA_ITEMS) break
    await client.searchStream({
      roots: [folder.path],
      kind: "file",
      noHidden: true,
      ext: extensions,
      exclude: excludeRules,
      maxDepth: MAX_SCAN_DEPTH,
      limit: MAX_MEDIA_ITEMS - items.length,
      withAttrs: true,
      signal: options?.signal,
      onItem: (file) => {
        if (items.length >= MAX_MEDIA_ITEMS) return
        const kind = detectMediaKind(file.name)
        if (!kind) return
        const id = mediaItemIdFor(kind, file.path)
        if (seenIds.has(id)) return
        seenIds.add(id)
        const meta = extractMediaAttrs(file.attrs)
        items.push({
          id,
          kind,
          folderId: folder.id,
          path: file.path,
          name: file.name,
          ext: path.extname(file.name).slice(1).toLowerCase(),
          size: file.size,
          mtimeMs: file.mtime_ms,
          width: meta.width,
          height: meta.height,
          durationSec: meta.durationSec,
        })
      },
    })
  }

  items.sort((a, b) =>
    b.mtimeMs !== a.mtimeMs
      ? b.mtimeMs - a.mtimeMs
      : a.name.localeCompare(b.name)
  )

  return { items, lastScannedAt: status.updated_at_ms }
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

  const pushCandidate = (
    folderId: string,
    filePath: string,
    entryName: string,
    size: number,
    mtimeMs: number,
    attrs?: Record<string, unknown>
  ): void => {
    if (discovered.length >= MAX_MEDIA_ITEMS) return
    const kind = detectMediaKind(entryName)
    if (!kind) return

    const id = mediaItemIdFor(kind, filePath)
    if (seenIds.has(id)) return
    seenIds.add(id)

    const ext = path.extname(entryName).slice(1).toLowerCase()
    const meta = extractMediaAttrs(attrs)

    const item: MediaItem = {
      id,
      kind,
      folderId,
      path: filePath,
      name: entryName,
      ext,
      size,
      mtimeMs,
      width: meta.width,
      height: meta.height,
      durationSec: meta.durationSec,
    }
    discovered.push(item)
    counts[kind] += 1
    if (
      (options?.forceProbe || !meta.probed) &&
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
    if (discovered.length >= MAX_MEDIA_ITEMS) break
    await client.searchStream({
      roots: [target.rootPath],
      kind: "file",
      noHidden: true,
      ext: extensions,
      exclude: excludeRules,
      maxDepth: MAX_SCAN_DEPTH,
      limit: MAX_MEDIA_ITEMS - discovered.length,
      withAttrs: true,
      signal: options?.signal,
      onItem: (file) => {
        pushCandidate(
          target.folderId,
          file.path,
          file.name,
          file.size,
          file.mtime_ms,
          file.attrs
        )
      },
    })
    flushScanBatch(true)
  }

  flushScanBatch(true)

  // 有界并发元信息探测，并将结果直接回写到 freewind-fs-index attrs.db
  if (needProbe.length > 0 && !options?.signal?.aborted) {
    options?.onProgress?.(snapshotProgress("probing"))
    let cursor = 0
    let pendingProbeBatch: MediaItem[] = []
    let pendingAttrWrites: FsIndexAttrSetItem[] = []
    let lastProbeFlushAt = 0

    const flushProbeBatch = async (force = false): Promise<void> => {
      if (pendingAttrWrites.length === 0 && pendingProbeBatch.length === 0) {
        return
      }
      const now = Date.now()
      if (
        !force &&
        pendingAttrWrites.length < PROBE_BATCH_SIZE &&
        now - lastProbeFlushAt < PROBE_FLUSH_MS
      ) {
        return
      }
      const attrBatch = pendingAttrWrites
      pendingAttrWrites = []
      const uiBatch = pendingProbeBatch
      pendingProbeBatch = []
      lastProbeFlushAt = now

      if (attrBatch.length > 0) {
        await client
          .attrsSet(attrBatch, { signal: options?.signal })
          .catch(() => undefined)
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

          const attrs: Record<string, unknown> = { media_probed: true }
          if (meta.width !== null) attrs.width = meta.width
          if (meta.height !== null) attrs.height = meta.height
          if (meta.durationSec !== null) attrs.duration_sec = meta.durationSec
          pendingAttrWrites.push({
            path: item.path,
            attrs,
            size: item.size,
            mtime_ms: rawMtimeMs,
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

const DISCOVER_MAX_FILES = 100_000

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
    limit: DISCOVER_MAX_FILES,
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
            10 + Math.round((matchedFiles / DISCOVER_MAX_FILES) * 80)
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
    truncated: matchedFiles >= DISCOVER_MAX_FILES,
    indexedAt:
      status.updated_at_ms !== null
        ? Math.floor(status.updated_at_ms / 1000)
        : null,
    dirs,
  }
}
