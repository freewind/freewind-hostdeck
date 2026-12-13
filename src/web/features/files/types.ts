import type { FsIndexBrowseKind, FsIndexBrowseMode } from "@shared/api-contract"

export type FinderViewMode = "list" | "icons" | "tree"
export type ResultTreeSortBy = "size" | "count" | "name" | "modified"

export type FinderSortBy = "name" | "size" | "allocated" | "modified" | "kind"
export type FinderSortOrder = "asc" | "desc"

export type FinderTagColor =
  | "red"
  | "orange"
  | "yellow"
  | "green"
  | "blue"
  | "purple"
  | "gray"

export type SmartFolderId =
  | "videos"
  | "images"
  | "audio"
  | "large-files"
  | "recents"
  | "documents"
  | "code"
  | "archives"

export type FinderLocation =
  | { type: "directory"; path: string }
  | { type: "smart"; smartId: SmartFolderId }
  | { type: "tag"; color: FinderTagColor }

export type FinderPreviewKind =
  | "image"
  | "video"
  | "audio"
  | "pdf"
  | "text"
  | "dir"
  | "other"

export type FinderFileCategory =
  | "folder"
  | "image"
  | "video"
  | "audio"
  | "pdf"
  | "document"
  | "spreadsheet"
  | "presentation"
  | "code"
  | "archive"
  | "app"
  | "other"

/** 统一文件条目模型：融合实时目录条目与 freewind-fs-index 聚合元数据。 */
export type FinderItem = {
  path: string
  name: string
  kind: "dir" | "file"
  /** 逻辑字节数；目录在 fs-index 可用时为递归聚合总大小。 */
  size: number
  /** 磁盘实际占用字节数（来自 fs-index，不可用时为 null）。 */
  allocatedSize: number | null
  /** 修改时间（秒级时间戳）。 */
  modified: number
  hidden: boolean
  /** 是否来自 fs-index 折叠目录（如 node_modules / .git）。 */
  folded: boolean
  /** 目录递归文件数（来自 fs-index）。 */
  fileCount: number | null
  /** 目录递归子目录数（来自 fs-index）。 */
  dirCount: number | null
  /** 是否已由 fs-index 补全目录体积等聚合信息。 */
  indexed: boolean
  /** 搜索匹配得分（仅检索结果有值）。 */
  score?: number
  /** 来自 freewind-fs-index 的自定义属性（如 tags、width、height、duration_sec）。 */
  attrs?: Record<string, unknown>
  /** 从 attrs.tags 解析出的彩色标签列表。 */
  tags?: FinderTagColor[]
}

export type FinderTab = {
  id: string
  location: FinderLocation
  history: FinderLocation[]
  historyIndex: number
}

export type FinderFavorite = {
  path: string
  label: string
}

export type FinderClipboard = {
  mode: "copy" | "cut"
  /** 来源主机 ID（缺省视为当前主机，兼容旧本地存储）。 */
  hostId?: string
  /** 来源主机可读名称，便于粘贴提示。 */
  hostName?: string
  paths: string[]
}

export type FinderDragPayload = {
  sourceHostId: string
  sourceHostName: string
  paths: string[]
}

export type FinderExtraPane = {
  id: string
  hostId: string
  path: string
  history: string[]
  historyIndex: number
  initialized: boolean
}

export type FinderSplitDirection = "horizontal" | "vertical"

export type FinderSearchScope = "current" | "global"

export type FinderSearchFilters = {
  query: string
  scope: FinderSearchScope
  mode: FsIndexBrowseMode
  kind: FsIndexBrowseKind
  ext: string
  minSizeMb: number
}
