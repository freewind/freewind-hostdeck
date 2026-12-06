import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { lstatSync, readdirSync, realpathSync } from "node:fs"
import path from "node:path"
import { promisify } from "node:util"
import type { MediaItem } from "@shared/api-contract"
import { isMediaExtension, type MediaKind } from "@shared/media"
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
  kind: MediaKind
): Promise<{
  items: MediaItem[]
  folderCount: number
  scannedAt: number
}> => {
  const folders = store.listFolders(kind)
  const existingMap = new Map(
    store.listItems(kind).items.map((item) => [item.id, item])
  )
  const seenIds = new Set<string>()
  const discovered: MediaItem[] = []
  const needProbe: MediaItem[] = []

  const walk = (folderId: string, dirPath: string, depth: number): void => {
    if (depth > MAX_SCAN_DEPTH || discovered.length >= MAX_MEDIA_ITEMS) return
    let entries: string[]
    try {
      entries = readdirSync(dirPath)
    } catch {
      return
    }
    for (const entryName of entries) {
      if (discovered.length >= MAX_MEDIA_ITEMS) break
      if (entryName.startsWith(".") || SKIP_DIR_NAMES.has(entryName)) continue
      const fullPath = path.join(dirPath, entryName)
      let stat: ReturnType<typeof lstatSync>
      try {
        stat = lstatSync(fullPath)
      } catch {
        continue
      }
      if (stat.isSymbolicLink()) continue
      if (stat.isDirectory()) {
        walk(folderId, fullPath, depth + 1)
        continue
      }
      if (!stat.isFile() || !isMediaExtension(kind, entryName)) continue

      let realPath: string
      try {
        realPath = realpathSync(fullPath)
      } catch {
        continue
      }
      const id = mediaItemIdFor(kind, realPath)
      if (seenIds.has(id)) continue
      seenIds.add(id)

      const ext = path.extname(entryName).slice(1).toLowerCase()
      const cached = existingMap.get(id)
      const unchanged =
        cached &&
        cached.size === stat.size &&
        Math.floor(cached.mtimeMs) === Math.floor(stat.mtimeMs)

      const item: MediaItem = {
        id,
        kind,
        folderId,
        path: realPath,
        name: entryName,
        ext,
        size: stat.size,
        mtimeMs: Math.floor(stat.mtimeMs),
        width: unchanged ? cached.width : null,
        height: unchanged ? cached.height : null,
        durationSec: unchanged ? cached.durationSec : null,
      }
      discovered.push(item)
      if (!unchanged && (kind === "videos" || kind === "music")) {
        needProbe.push(item)
      }
    }
  }

  for (const folder of folders) {
    walk(folder.id, folder.path, 0)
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
