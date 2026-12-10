import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import path from "node:path"
import { promisify } from "node:util"
import { PublicOperationError } from "@server/common/public-error"
import { type FsIndexStore, getFsIndexStore } from "@server/fs-index/store"
import type {
  MediaDiscoverDir,
  MediaDiscoverResponse,
  MediaItem,
} from "@shared/api-contract"
import { MEDIA_EXTENSIONS, type MediaKind } from "@shared/media"
import type { MediaStore } from "./store"

const execFileAsync = promisify(execFile)

const MAX_SCAN_DEPTH = 12
const MAX_MEDIA_ITEMS = 20_000
const SKIP_DIR_NAMES = new Set([
  ".git",
  "node_modules",
  ".Trash",
  "$RECYCLE.BIN",
])

export const mediaItemIdFor = (kind: MediaKind, realFilePath: string): string =>
  createHash("sha256")
    .update(`${kind}:${realFilePath}`)
    .digest("hex")
    .slice(0, 24)

const probeVideoOrAudio = async (
  filePath: string
): Promise<{
  width: number | null
  height: number | null
  durationSec: number | null
}> => {
  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        filePath,
      ],
      { timeout: 2_500, maxBuffer: 512 * 1024 }
    )
    const parsed = JSON.parse(stdout) as {
      format?: { duration?: string }
      streams?: { width?: number; height?: number; codec_type?: string }[]
    }
    const rawDuration = Number(parsed.format?.duration)
    const durationSec =
      Number.isFinite(rawDuration) && rawDuration >= 0 ? rawDuration : null
    const videoStream = parsed.streams?.find(
      (s) => s.codec_type === "video" && typeof s.width === "number"
    )
    return {
      width: videoStream?.width ?? null,
      height: videoStream?.height ?? null,
      durationSec,
    }
  } catch {
    return { width: null, height: null, durationSec: null }
  }
}

export const scanKindLibrary = async (
  store: MediaStore,
  kind: MediaKind,
  options?: { indexStore?: FsIndexStore }
): Promise<{
  items: MediaItem[]
  folderCount: number
  scannedAt: number
}> => {
  const folders = store.listFolders(kind)
  const indexStore = options?.indexStore ?? getFsIndexStore()
  if (!indexStore.getStatus().ready) {
    throw new PublicOperationError(
      400,
      "尚未建立文件索引，请先在「文件索引」页执行全盘重建"
    )
  }
  const existingMap = new Map(
    store.listItems(kind).items.map((item) => [item.id, item])
  )
  const seenIds = new Set<string>()
  const discovered: MediaItem[] = []
  const needProbe: MediaItem[] = []

  const pushCandidate = (
    folderId: string,
    filePath: string,
    entryName: string,
    size: number,
    mtimeSec: number
  ): void => {
    if (discovered.length >= MAX_MEDIA_ITEMS) return
    const realPath = filePath
    const id = mediaItemIdFor(kind, realPath)
    if (seenIds.has(id)) return
    seenIds.add(id)

    const ext = path.extname(entryName).slice(1).toLowerCase()
    const cached = existingMap.get(id)
    // 统一索引以秒级 mtime 存储，媒体缓存按秒级对齐对比即可
    const unchanged =
      cached &&
      cached.size === size &&
      Math.floor(cached.mtimeMs / 1000) === mtimeSec

    const item: MediaItem = {
      id,
      kind,
      folderId,
      path: realPath,
      name: entryName,
      ext,
      size,
      mtimeMs: mtimeSec * 1000,
      width: unchanged ? cached.width : null,
      height: unchanged ? cached.height : null,
      durationSec: unchanged ? cached.durationSec : null,
    }
    discovered.push(item)
    if (!unchanged && (kind === "videos" || kind === "music")) {
      needProbe.push(item)
    }
  }

  for (const folder of folders) {
    if (discovered.length >= MAX_MEDIA_ITEMS) break
    const indexedFiles = indexStore.collectFilesUnder(folder.path, {
      maxDepth: MAX_SCAN_DEPTH,
      limit: MAX_MEDIA_ITEMS - discovered.length,
      skipHidden: true,
      skipDirNames: SKIP_DIR_NAMES,
      extensions: MEDIA_EXTENSIONS[kind],
    })
    for (const file of indexedFiles ?? []) {
      pushCandidate(folder.id, file.path, file.name, file.size, file.mtime)
    }
  }

  // 有界的并发元信息探测（ffprobe 缺失时自动回落 null）
  let cursor = 0
  const probeLimit = Math.min(4, needProbe.length)
  await Promise.all(
    Array.from({ length: probeLimit }, async () => {
      while (cursor < needProbe.length) {
        const target = needProbe[cursor++]
        if (!target) break
        const meta = await probeVideoOrAudio(target.path)
        target.width = meta.width
        target.height = meta.height
        target.durationSec = meta.durationSec
      }
    })
  )

  discovered.sort((a, b) =>
    b.mtimeMs !== a.mtimeMs
      ? b.mtimeMs - a.mtimeMs
      : a.name.localeCompare(b.name)
  )
  const scannedAt = Date.now()
  store.replaceItemsForKind(kind, discovered, scannedAt)
  return {
    items: discovered,
    folderCount: folders.length,
    scannedAt,
  }
}

const DISCOVER_MAX_FILES = 100_000

/**
 * 直接从统一文件索引（fs-index）中查找全盘匹配的媒体文件并聚合成目录树，
 * 不修改媒体库列表，供前端展示目录树供用户勾选添加。
 */
export type MediaDiscoverProgress = {
  stage: "scanning" | "aggregating"
  scannedNodes: number
  totalNodes: number
  matchedFiles: number
  percent: number
}

export const discoverMediaDirectoriesAsync = async (
  store: MediaStore,
  kind: MediaKind,
  options?: {
    indexStore?: FsIndexStore
    signal?: AbortSignal
    onProgress?: (progress: MediaDiscoverProgress) => void
  }
): Promise<MediaDiscoverResponse> => {
  const indexStore = options?.indexStore ?? getFsIndexStore()
  const status = indexStore.getStatus()
  if (!status.ready) {
    throw new PublicOperationError(
      400,
      "尚未建立文件索引，请先在「文件索引」页执行全盘重建"
    )
  }

  let lastTotalNodes = 0
  const files = await indexStore.collectFilesUnderAsync("/", {
    maxDepth: 64,
    limit: DISCOVER_MAX_FILES,
    skipHidden: true,
    skipDirNames: SKIP_DIR_NAMES,
    extensions: MEDIA_EXTENSIONS[kind],
    signal: options?.signal,
    onProgress: (p) => {
      lastTotalNodes = p.totalNodes
      const percent =
        p.totalNodes > 0
          ? Math.min(95, Math.round((p.scannedNodes / p.totalNodes) * 95))
          : 0
      options?.onProgress?.({
        stage: "scanning",
        scannedNodes: p.scannedNodes,
        totalNodes: p.totalNodes,
        matchedFiles: p.matchedFiles,
        percent,
      })
    },
  })
  const list = files ?? []

  options?.onProgress?.({
    stage: "aggregating",
    scannedNodes: lastTotalNodes,
    totalNodes: lastTotalNodes,
    matchedFiles: list.length,
    percent: 98,
  })

  const existingFolderPaths = new Set(
    store.listFolders(kind).map((folder) => folder.path)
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

  for (const file of list) {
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
  }

  const dirs = [...dirMap.values()].sort((a, b) => a.path.localeCompare(b.path))
  return {
    kind,
    rootPath: "/",
    totalFiles: list.length,
    totalDirs: dirs.length,
    truncated: list.length >= DISCOVER_MAX_FILES,
    indexedAt: status.updatedAt,
    dirs,
  }
}

export const discoverMediaDirectories = (
  store: MediaStore,
  kind: MediaKind,
  options?: { indexStore?: FsIndexStore }
): MediaDiscoverResponse => {
  const indexStore = options?.indexStore ?? getFsIndexStore()
  const status = indexStore.getStatus()
  if (!status.ready) {
    throw new PublicOperationError(
      400,
      "尚未建立文件索引，请先在「文件索引」页执行全盘重建"
    )
  }

  const files = indexStore.collectFilesUnder("/", {
    maxDepth: 64,
    limit: DISCOVER_MAX_FILES,
    skipHidden: true,
    skipDirNames: SKIP_DIR_NAMES,
    extensions: MEDIA_EXTENSIONS[kind],
  })
  const list = files ?? []

  const existingFolderPaths = new Set(
    store.listFolders(kind).map((folder) => folder.path)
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

  for (const file of list) {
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
  }

  const dirs = [...dirMap.values()].sort((a, b) => a.path.localeCompare(b.path))
  return {
    kind,
    rootPath: "/",
    totalFiles: list.length,
    totalDirs: dirs.length,
    truncated: list.length >= DISCOVER_MAX_FILES,
    indexedAt: status.updatedAt,
    dirs,
  }
}
