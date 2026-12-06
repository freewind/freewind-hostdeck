/**
 * 媒体库（图片相册 / 视频库 / 音乐播放器）公共纯函数规范核心（SSOT）。
 * 全量使用 pure type，不含 Node / DOM 依赖。
 */

export type MediaKind = "photos" | "videos" | "music"

export const MEDIA_EXTENSIONS: Readonly<Record<MediaKind, readonly string[]>> =
  {
    photos: [
      "jpg",
      "jpeg",
      "png",
      "webp",
      "gif",
      "heic",
      "heif",
      "avif",
      "bmp",
      "tiff",
      "tif",
      "svg",
    ],
    videos: ["mp4", "mov", "m4v", "webm", "mkv", "avi", "flv", "ts"],
    music: ["mp3", "flac", "wav", "m4a", "aac", "ogg", "opus", "aiff", "alac"],
  } as const

export const MEDIA_GRID_LIMITS = {
  photos: { minCols: 2, maxCols: 10, defaultCols: 5 },
  videos: { minCols: 2, maxCols: 8, defaultCols: 4 },
  music: { minCols: 1, maxCols: 4, defaultCols: 1 },
} as const

export type MediaFolderSpec = {
  readonly id: string
  readonly kind: MediaKind
  readonly path: string
  readonly label: string
  readonly createdAt: number
}

export type MediaItemSpec = {
  readonly id: string
  readonly kind: MediaKind
  readonly folderId: string
  readonly path: string
  readonly name: string
  readonly ext: string
  readonly size: number
  readonly mtimeMs: number
  readonly width: number | null
  readonly height: number | null
  readonly durationSec: number | null
}

export type MediaPlayMode = "sequence" | "loop-one" | "shuffle"

export const isMediaExtension = (
  kind: MediaKind,
  filename: string
): boolean => {
  const dot = filename.lastIndexOf(".")
  if (dot <= 0) return false
  const ext = filename.slice(dot + 1).toLowerCase()
  return MEDIA_EXTENSIONS[kind].includes(ext)
}

export const clampGridColumns = (kind: MediaKind, cols: number): number => {
  const limits = MEDIA_GRID_LIMITS[kind]
  if (!Number.isInteger(cols)) return limits.defaultCols
  return Math.min(limits.maxCols, Math.max(limits.minCols, cols))
}

export const filterMediaItems = (
  items: readonly MediaItemSpec[],
  query: string,
  folderId: string | null
): readonly MediaItemSpec[] => {
  const trimmed = query.trim().toLowerCase()
  return items.filter((item) => {
    if (folderId && item.folderId !== folderId) return false
    if (!trimmed) return true
    return (
      item.name.toLowerCase().includes(trimmed) ||
      item.path.toLowerCase().includes(trimmed)
    )
  })
}

/**
 * 连续多选纯规则：
 * - toggle=false, shift=false：单选该项并设 anchor；
 * - toggle=true（Cmd/Ctrl）：增删该项并更新 anchor；
 * - shift=true 且存在 anchor：选中 [min(anchor, target), max(anchor, target)] 闭区间全部条目。
 */
export const applyRangeSelection = (input: {
  readonly orderedIds: readonly string[]
  readonly selectedIds: readonly string[]
  readonly anchorId: string | null
  readonly targetId: string
  readonly shiftKey: boolean
  readonly toggleKey: boolean
}): {
  readonly selectedIds: readonly string[]
  readonly anchorId: string
} => {
  const targetIdx = input.orderedIds.indexOf(input.targetId)
  if (targetIdx === -1) {
    return { selectedIds: input.selectedIds, anchorId: input.targetId }
  }

  if (input.shiftKey && input.anchorId) {
    const anchorIdx = input.orderedIds.indexOf(input.anchorId)
    if (anchorIdx !== -1) {
      const start = Math.min(anchorIdx, targetIdx)
      const end = Math.max(anchorIdx, targetIdx)
      const range = input.orderedIds.slice(start, end + 1)
      const merged = Array.from(new Set([...input.selectedIds, ...range]))
      return { selectedIds: merged, anchorId: input.anchorId }
    }
  }

  if (input.toggleKey) {
    const exists = input.selectedIds.includes(input.targetId)
    const next = exists
      ? input.selectedIds.filter((id) => id !== input.targetId)
      : [...input.selectedIds, input.targetId]
    return { selectedIds: next, anchorId: input.targetId }
  }

  return { selectedIds: [input.targetId], anchorId: input.targetId }
}

export const nextPlayIndex = (input: {
  readonly total: number
  readonly currentIndex: number
  readonly direction: "next" | "prev"
  readonly mode: MediaPlayMode
  readonly randomUnit?: number
}): number => {
  if (input.total <= 0) return -1
  if (input.mode === "loop-one") {
    return input.currentIndex >= 0 && input.currentIndex < input.total
      ? input.currentIndex
      : 0
  }
  if (input.mode === "shuffle" && input.total > 1) {
    const candidate =
      Math.floor((input.randomUnit ?? 0) * input.total) % input.total
    return candidate === input.currentIndex
      ? (candidate + 1) % input.total
      : candidate
  }
  if (input.direction === "next") {
    return (input.currentIndex + 1) % input.total
  }
  return (input.currentIndex - 1 + input.total) % input.total
}
