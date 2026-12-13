import type {
  FileEntry,
  FsIndexBrowseNode,
  FsIndexSearchBody,
} from "@shared/api-contract"
import type {
  FinderFileCategory,
  FinderItem,
  FinderLocation,
  FinderPreviewKind,
  FinderSortBy,
  FinderSortOrder,
  FinderTagColor,
  SmartFolderId,
} from "./types"

const SEP = "/"

export const FINDER_TAGS: readonly {
  color: FinderTagColor
  label: string
  dotClass: string
  ringClass: string
  bgClass: string
}[] = [
  {
    color: "red",
    label: "红色",
    dotClass: "bg-red-500",
    ringClass: "ring-red-500/40",
    bgClass: "bg-red-500/12 text-red-700 dark:text-red-300",
  },
  {
    color: "orange",
    label: "橙色",
    dotClass: "bg-orange-500",
    ringClass: "ring-orange-500/40",
    bgClass: "bg-orange-500/12 text-orange-700 dark:text-orange-300",
  },
  {
    color: "yellow",
    label: "黄色",
    dotClass: "bg-amber-400",
    ringClass: "ring-amber-400/40",
    bgClass: "bg-amber-400/15 text-amber-800 dark:text-amber-300",
  },
  {
    color: "green",
    label: "绿色",
    dotClass: "bg-emerald-500",
    ringClass: "ring-emerald-500/40",
    bgClass: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  },
  {
    color: "blue",
    label: "蓝色",
    dotClass: "bg-blue-500",
    ringClass: "ring-blue-500/40",
    bgClass: "bg-blue-500/12 text-blue-700 dark:text-blue-300",
  },
  {
    color: "purple",
    label: "紫色",
    dotClass: "bg-purple-500",
    ringClass: "ring-purple-500/40",
    bgClass: "bg-purple-500/12 text-purple-700 dark:text-purple-300",
  },
  {
    color: "gray",
    label: "灰色",
    dotClass: "bg-zinc-400",
    ringClass: "ring-zinc-400/40",
    bgClass: "bg-zinc-500/12 text-zinc-700 dark:text-zinc-300",
  },
]

export type SmartFolderQueryOptions = {
  rootPath?: string
  showHidden?: boolean
}

export type SmartFolderMeta = {
  id: SmartFolderId
  label: string
  description: string
  buildQuery: (options?: SmartFolderQueryOptions) => Partial<FsIndexSearchBody>
}

export const VIDEO_EXTENSIONS = [
  "mp4",
  "mov",
  "mkv",
  "webm",
  "m4v",
  "avi",
  "flv",
  "wmv",
  "rmvb",
  "mpg",
  "mpeg",
  "3gp",
  "f4v",
  "mts",
  "m2ts",
  "vob",
  "ogv",
] as const

export const SMART_FOLDERS: readonly SmartFolderMeta[] = [
  {
    id: "videos",
    label: "视频",
    description:
      "基于本机索引查找全部视频文件（MP4 / MOV / MKV / AVI / WMV 等）",
    buildQuery: (opts) => ({
      roots: opts?.rootPath ? [opts.rootPath] : undefined,
      kind: "file",
      noHidden: !(opts?.showHidden ?? false),
      ext: [...VIDEO_EXTENSIONS],
      sortBy: "size",
      sortOrder: "desc",
      limit: 10000,
    }),
  },
  {
    id: "images",
    label: "图片",
    description: "JPG / PNG / WebP / HEIC / SVG / RAW 等图像文件",
    buildQuery: (opts) => ({
      roots: opts?.rootPath ? [opts.rootPath] : undefined,
      kind: "file",
      noHidden: !(opts?.showHidden ?? false),
      ext: [
        "png",
        "jpg",
        "jpeg",
        "webp",
        "gif",
        "heic",
        "heif",
        "svg",
        "avif",
        "bmp",
        "tiff",
        "tif",
        "psd",
        "raw",
        "dng",
      ],
      sortBy: "size",
      sortOrder: "desc",
      limit: 10000,
    }),
  },
  {
    id: "audio",
    label: "音频",
    description: "MP3 / FLAC / WAV / M4A / AAC / OGG 等音频文件",
    buildQuery: (opts) => ({
      roots: opts?.rootPath ? [opts.rootPath] : undefined,
      kind: "file",
      noHidden: !(opts?.showHidden ?? false),
      ext: ["mp3", "flac", "wav", "m4a", "aac", "ogg", "opus", "aiff", "wma"],
      sortBy: "size",
      sortOrder: "desc",
      limit: 10000,
    }),
  },
  {
    id: "large-files",
    label: "超大文件",
    description: "体积 ≥ 100 MB 的文件，快速定位空间占用大户",
    buildQuery: (opts) => ({
      roots: opts?.rootPath ? [opts.rootPath] : undefined,
      kind: "file",
      noHidden: !(opts?.showHidden ?? false),
      minSize: 100 * 1024 * 1024,
      sortBy: "size",
      sortOrder: "desc",
      limit: 5000,
    }),
  },
  {
    id: "recents",
    label: "最近修改",
    description: "按修改时间倒序显示最近变动的文件",
    buildQuery: (opts) => ({
      roots: opts?.rootPath ? [opts.rootPath] : undefined,
      kind: "file",
      noHidden: !(opts?.showHidden ?? false),
      sortBy: "mtime",
      sortOrder: "desc",
      limit: 1000,
    }),
  },
  {
    id: "documents",
    label: "文稿",
    description: "PDF / Markdown / Word / Excel / PPT / 文本文件",
    buildQuery: (opts) => ({
      roots: opts?.rootPath ? [opts.rootPath] : undefined,
      kind: "file",
      noHidden: !(opts?.showHidden ?? false),
      ext: [
        "pdf",
        "md",
        "markdown",
        "txt",
        "doc",
        "docx",
        "xls",
        "xlsx",
        "csv",
        "ppt",
        "pptx",
        "pages",
        "numbers",
        "key",
        "rtf",
      ],
      sortBy: "mtime",
      sortOrder: "desc",
      limit: 10000,
    }),
  },
  {
    id: "code",
    label: "代码",
    description: "TS / JS / Rust / Go / Python / Swift / JSON / YAML 等源码",
    buildQuery: (opts) => ({
      roots: opts?.rootPath ? [opts.rootPath] : undefined,
      kind: "file",
      noHidden: !(opts?.showHidden ?? false),
      ext: [
        "ts",
        "tsx",
        "js",
        "jsx",
        "rs",
        "go",
        "py",
        "swift",
        "java",
        "kt",
        "c",
        "cpp",
        "h",
        "css",
        "html",
        "json",
        "toml",
        "yaml",
        "yml",
        "sh",
        "sql",
      ],
      sortBy: "mtime",
      sortOrder: "desc",
      limit: 10000,
    }),
  },
  {
    id: "archives",
    label: "压缩包与镜像",
    description: "ZIP / TAR / GZ / 7Z / RAR / DMG / ISO 等归档文件",
    buildQuery: (opts) => ({
      roots: opts?.rootPath ? [opts.rootPath] : undefined,
      kind: "file",
      noHidden: !(opts?.showHidden ?? false),
      ext: [
        "zip",
        "tar",
        "gz",
        "tgz",
        "bz2",
        "xz",
        "7z",
        "rar",
        "dmg",
        "iso",
        "pkg",
      ],
      sortBy: "size",
      sortOrder: "desc",
      limit: 10000,
    }),
  },
]

export const getSmartFolderMeta = (id: SmartFolderId): SmartFolderMeta =>
  SMART_FOLDERS.find((item) => item.id === id) ?? SMART_FOLDERS[0]

export const normalizePath = (input: string): string => {
  const trimmed = input.trim()
  if (!trimmed || trimmed === SEP) return SEP
  const collapsed = trimmed.replace(/\/+/g, SEP)
  return collapsed.length > 1 && collapsed.endsWith(SEP)
    ? collapsed.slice(0, -1)
    : collapsed
}

export const basenameOf = (target: string): string => {
  const normalized = normalizePath(target)
  if (normalized === SEP) return SEP
  const idx = normalized.lastIndexOf(SEP)
  return idx < 0 ? normalized : normalized.slice(idx + 1)
}

export const dirnameOf = (target: string): string => {
  const normalized = normalizePath(target)
  if (normalized === SEP) return SEP
  const idx = normalized.lastIndexOf(SEP)
  return idx <= 0 ? SEP : normalized.slice(0, idx)
}

export const joinPath = (dir: string, name: string): string => {
  const base = normalizePath(dir)
  return base === SEP ? `${SEP}${name}` : `${base}${SEP}${name}`
}

export const isDescendantPath = (ancestor: string, target: string): boolean => {
  const a = normalizePath(ancestor)
  const t = normalizePath(target)
  if (a === t) return true
  if (a === SEP) return t.startsWith(SEP)
  return t.startsWith(`${a}${SEP}`)
}

export type PathSegment = {
  name: string
  path: string
}

export const buildBreadcrumbs = (target: string): PathSegment[] => {
  const normalized = normalizePath(target)
  const segments: PathSegment[] = [{ name: "Macintosh HD", path: SEP }]
  if (normalized === SEP) return segments
  let cursor = ""
  for (const part of normalized.split(SEP).filter(Boolean)) {
    cursor = `${cursor}${SEP}${part}`
    segments.push({ name: part, path: cursor })
  }
  return segments
}

export const getExtension = (name: string): string => {
  const lower = name.toLowerCase()
  const idx = lower.lastIndexOf(".")
  if (idx <= 0 || idx === lower.length - 1) return ""
  return lower.slice(idx + 1)
}

const IMAGE_EXTS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "avif",
  "bmp",
  "ico",
  "svg",
])
const VIDEO_PREVIEW_EXTS = new Set(["mp4", "m4v", "webm", "mov", "mkv", "ogv"])
const ALL_VIDEO_EXTS = new Set<string>(VIDEO_EXTENSIONS)
const AUDIO_EXTS = new Set(["mp3", "m4a", "aac", "wav", "ogg", "flac"])
const CODE_EXTS = new Set([
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "rs",
  "go",
  "py",
  "rb",
  "swift",
  "java",
  "kt",
  "c",
  "cc",
  "cpp",
  "h",
  "hpp",
  "cs",
  "php",
  "css",
  "scss",
  "less",
  "html",
  "htm",
  "xml",
  "json",
  "jsonc",
  "toml",
  "yaml",
  "yml",
  "sh",
  "bash",
  "zsh",
  "sql",
  "graphql",
  "dockerfile",
  "env",
  "ini",
  "conf",
  "cfg",
])
const TEXT_EXTS = new Set([
  ...CODE_EXTS,
  "txt",
  "md",
  "markdown",
  "mdx",
  "csv",
  "tsv",
  "log",
  "gitignore",
  "editorconfig",
  "license",
  "readme",
])
const DOC_EXTS = new Set(["doc", "docx", "rtf", "pages", "odt", "md", "txt"])
const SHEET_EXTS = new Set(["xls", "xlsx", "csv", "tsv", "numbers", "ods"])
const SLIDE_EXTS = new Set(["ppt", "pptx", "key", "odp"])
const ARCHIVE_EXTS = new Set([
  "zip",
  "tar",
  "gz",
  "tgz",
  "bz2",
  "xz",
  "7z",
  "rar",
  "dmg",
  "iso",
  "pkg",
])
const APP_EXTS = new Set(["app", "exe", "msi", "deb", "rpm", "apk", "ipa"])

const TEXT_BASENAMES = new Set([
  "makefile",
  "dockerfile",
  "procfile",
  "gemfile",
  "rakefile",
  "justfile",
  "license",
  "readme",
  "changelog",
  ".gitignore",
  ".env",
  ".npmrc",
  ".zshrc",
  ".bashrc",
])

export const getFileCategory = (
  item: Pick<FinderItem, "name" | "kind">
): FinderFileCategory => {
  if (item.kind === "dir") {
    if (item.name.toLowerCase().endsWith(".app")) return "app"
    return "folder"
  }
  const ext = getExtension(item.name)
  if (
    IMAGE_EXTS.has(ext) ||
    ext === "heic" ||
    ext === "heif" ||
    ext === "psd" ||
    ext === "tiff" ||
    ext === "tif"
  )
    return "image"
  if (ALL_VIDEO_EXTS.has(ext)) return "video"
  if (AUDIO_EXTS.has(ext) || ext === "opus" || ext === "aiff" || ext === "wma")
    return "audio"
  if (ext === "pdf") return "pdf"
  if (SHEET_EXTS.has(ext)) return "spreadsheet"
  if (SLIDE_EXTS.has(ext)) return "presentation"
  if (ARCHIVE_EXTS.has(ext)) return "archive"
  if (APP_EXTS.has(ext)) return "app"
  if (CODE_EXTS.has(ext) || TEXT_BASENAMES.has(item.name.toLowerCase()))
    return "code"
  if (DOC_EXTS.has(ext)) return "document"
  return "other"
}

export const getPreviewKind = (
  item: Pick<FinderItem, "name" | "kind">
): FinderPreviewKind => {
  if (item.kind === "dir") return "dir"
  const ext = getExtension(item.name)
  if (IMAGE_EXTS.has(ext)) return "image"
  if (VIDEO_PREVIEW_EXTS.has(ext)) return "video"
  if (AUDIO_EXTS.has(ext)) return "audio"
  if (ext === "pdf") return "pdf"
  if (TEXT_EXTS.has(ext) || TEXT_BASENAMES.has(item.name.toLowerCase()))
    return "text"
  return "other"
}

const CATEGORY_LABELS: Record<FinderFileCategory, string> = {
  folder: "文件夹",
  image: "图像",
  video: "影片",
  audio: "音频",
  pdf: "PDF 文稿",
  document: "文稿",
  spreadsheet: "电子表格",
  presentation: "演示文稿",
  code: "源代码",
  archive: "归档文件",
  app: "应用程序",
  other: "文件",
}

export const getKindLabel = (
  item: Pick<FinderItem, "name" | "kind">
): string => {
  const category = getFileCategory(item)
  if (category === "folder") return "文件夹"
  const ext = getExtension(item.name)
  if (ext) return `${ext.toUpperCase()} ${CATEGORY_LABELS[category]}`
  return CATEGORY_LABELS[category]
}

const VALID_TAG_COLORS = new Set<string>(FINDER_TAGS.map((t) => t.color))

export const parseItemTags = (
  attrs?: Record<string, unknown>
): FinderTagColor[] => {
  const raw = attrs?.tags
  if (!Array.isArray(raw)) return []
  return raw.filter(
    (v): v is FinderTagColor => typeof v === "string" && VALID_TAG_COLORS.has(v)
  )
}

export const fromIndexNode = (node: FsIndexBrowseNode): FinderItem => ({
  path: normalizePath(node.path),
  name: node.name,
  kind: node.kind,
  size: node.size,
  allocatedSize: node.allocatedSize,
  modified: node.mtime,
  hidden: node.hidden || node.name.startsWith("."),
  folded: node.folded,
  fileCount: node.fileCount ?? null,
  dirCount: node.dirCount ?? null,
  indexed: true,
  score: node.score,
  attrs: node.attrs,
  tags: parseItemTags(node.attrs),
})

export const fromFileEntry = (entry: FileEntry): FinderItem => ({
  path: normalizePath(entry.path),
  name: entry.name,
  kind: entry.kind,
  size: entry.size,
  allocatedSize: null,
  modified: entry.modified,
  hidden: entry.name.startsWith("."),
  folded: false,
  fileCount: null,
  dirCount: null,
  indexed: false,
})

/**
 * 合并实时目录条目与 fs-index 索引条目：
 * - 实时目录保证刚创建/删除/重命名的条目立即准确可见；
 * - fs-index 补全目录递归总体积、磁盘占用、文件数与子目录数。
 */
export const mergeDirectoryItems = (
  liveEntries: readonly FileEntry[] | null,
  indexNodes: readonly FsIndexBrowseNode[] | null
): FinderItem[] => {
  const indexMap = new Map<string, FsIndexBrowseNode>()
  if (indexNodes) {
    for (const node of indexNodes) {
      indexMap.set(normalizePath(node.path), node)
    }
  }

  if (liveEntries) {
    return liveEntries.map((entry) => {
      const normalized = normalizePath(entry.path)
      const indexed = indexMap.get(normalized)
      if (!indexed) return fromFileEntry(entry)
      return {
        path: normalized,
        name: entry.name,
        kind: entry.kind,
        size: entry.kind === "dir" ? indexed.size : entry.size,
        allocatedSize: indexed.allocatedSize,
        modified: entry.modified || indexed.mtime,
        hidden: entry.name.startsWith(".") || indexed.hidden,
        folded: indexed.folded,
        fileCount: indexed.fileCount ?? null,
        dirCount: indexed.dirCount ?? null,
        indexed: true,
        attrs: indexed.attrs,
        tags: parseItemTags(indexed.attrs),
      }
    })
  }

  return (indexNodes ?? []).map(fromIndexNode)
}

export const sortFinderItems = (
  items: readonly FinderItem[],
  sortBy: FinderSortBy,
  sortOrder: FinderSortOrder,
  foldersFirst: boolean
): FinderItem[] => {
  const factor = sortOrder === "asc" ? 1 : -1
  return [...items].sort((a, b) => {
    if (foldersFirst && a.kind !== b.kind) {
      return a.kind === "dir" ? -1 : 1
    }
    let diff = 0
    if (sortBy === "name") {
      diff = a.name.localeCompare(b.name, undefined, {
        numeric: true,
        sensitivity: "base",
      })
    } else if (sortBy === "size") {
      diff = a.size - b.size
    } else if (sortBy === "allocated") {
      diff = (a.allocatedSize ?? a.size) - (b.allocatedSize ?? b.size)
    } else if (sortBy === "modified") {
      diff = a.modified - b.modified
    } else if (sortBy === "kind") {
      diff = getKindLabel(a).localeCompare(getKindLabel(b), "zh-CN")
    }
    if (diff !== 0) return diff * factor
    return a.name.localeCompare(b.name, undefined, {
      numeric: true,
      sensitivity: "base",
    })
  })
}

export const getLocationTitle = (location: FinderLocation): string => {
  if (location.type === "smart")
    return getSmartFolderMeta(location.smartId).label
  if (location.type === "tag") {
    const meta = FINDER_TAGS.find((t) => t.color === location.color)
    return meta ? `${meta.label}标签` : "标签"
  }
  const base = basenameOf(location.path)
  return base === SEP ? "Macintosh HD" : base
}

export const isSameLocation = (
  a: FinderLocation,
  b: FinderLocation
): boolean => {
  if (a.type !== b.type) return false
  if (a.type === "directory" && b.type === "directory") {
    return normalizePath(a.path) === normalizePath(b.path)
  }
  if (a.type === "smart" && b.type === "smart") return a.smartId === b.smartId
  if (a.type === "tag" && b.type === "tag") return a.color === b.color
  return false
}

/** 根据默认 home 路径推导常见的 macOS 个人常用位置。 */
export const buildDefaultMacPlaces = (
  homePath: string
): {
  path: string
  label: string
  icon: "home" | "desktop" | "documents" | "downloads" | "workspace" | "disk"
}[] => {
  const normalized = normalizePath(homePath)
  const items: {
    path: string
    label: string
    icon: "home" | "desktop" | "documents" | "downloads" | "workspace" | "disk"
  }[] = []
  if (normalized && normalized !== SEP) {
    items.push(
      { path: normalized, label: basenameOf(normalized), icon: "home" },
      { path: joinPath(normalized, "Desktop"), label: "桌面", icon: "desktop" },
      {
        path: joinPath(normalized, "Documents"),
        label: "文稿",
        icon: "documents",
      },
      {
        path: joinPath(normalized, "Downloads"),
        label: "下载",
        icon: "downloads",
      },
      {
        path: joinPath(normalized, "workspace"),
        label: "Workspace",
        icon: "workspace",
      }
    )
  }
  items.push({ path: SEP, label: "Macintosh HD", icon: "disk" })
  return items
}

export type FinderDirectoryGroup = {
  dirPath: string
  title: string
  subtitle: string
  dirCount: number
  fileCount: number
  totalSize: number
  items: FinderItem[]
}

export type FinderItemStats = {
  totalCount: number
  dirCount: number
  fileCount: number
  /** 仅汇总文件大小，避免含子目录展开时目录聚合体积重复计算。 */
  fileTotalSize: number
}

/** 统计条目列表中的目录数、文件数与文件总大小。 */
export const summarizeFinderItems = (
  items: readonly FinderItem[]
): FinderItemStats => {
  let dirCount = 0
  let fileCount = 0
  let fileTotalSize = 0
  for (const item of items) {
    if (item.kind === "dir") {
      dirCount += 1
    } else {
      fileCount += 1
      fileTotalSize += item.size
    }
  }
  return {
    totalCount: items.length,
    dirCount,
    fileCount,
    fileTotalSize,
  }
}

const compareNaturalPath = (a: string, b: string): number =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })

/** 按所属目录聚合文件条目，参考媒体库分组语义（相对路径标题 + 自然排序 + 分组统计）。 */
export const groupFinderItemsByDirectory = (
  items: readonly FinderItem[],
  basePath?: string
): FinderDirectoryGroup[] => {
  const normalizedBase = basePath ? normalizePath(basePath) : ""
  const grouped = new Map<string, FinderItem[]>()
  for (const item of items) {
    const dirPath = dirnameOf(item.path)
    const bucket = grouped.get(dirPath)
    if (bucket) bucket.push(item)
    else grouped.set(dirPath, [item])
  }

  const groups: FinderDirectoryGroup[] = []
  for (const [dirPath, groupItems] of grouped.entries()) {
    let title = dirPath
    if (normalizedBase) {
      if (dirPath === normalizedBase) {
        title = "当前目录"
      } else if (
        normalizedBase === SEP &&
        dirPath.startsWith(SEP) &&
        dirPath.length > 1
      ) {
        title = dirPath.slice(1)
      } else if (dirPath.startsWith(`${normalizedBase}${SEP}`)) {
        title = dirPath.slice(normalizedBase.length + 1)
      }
    }
    const stats = summarizeFinderItems(groupItems)
    groups.push({
      dirPath,
      title,
      subtitle: dirPath,
      dirCount: stats.dirCount,
      fileCount: stats.fileCount,
      totalSize: stats.fileTotalSize,
      items: groupItems,
    })
  }

  groups.sort((a, b) => compareNaturalPath(a.dirPath, b.dirPath))
  return groups
}
