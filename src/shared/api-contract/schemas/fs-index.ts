import { z } from "@hono/zod-openapi"

export const FsIndexSkippedPathSchema = z.object({
  path: z.string(),
  reason: z.string(),
})

export const FsIndexSyncProgressSchema = z.object({
  phase: z.string(),
  mode: z.string(),
  dirs: z.number(),
  files: z.number(),
  skipped: z.number(),
  totalSize: z.number(),
  changedDirsDone: z.number().nullable(),
  changedDirsTotal: z.number().nullable(),
  currentPath: z.string().nullable(),
  elapsedMs: z.number(),
})

export const FsIndexStatusSchema = z.object({
  ready: z.boolean(),
  dataDir: z.string(),
  indexPath: z.string(),
  configPath: z.string(),
  platform: z.string(),
  /** 首次构建时间（秒级时间戳）。 */
  builtAt: z.number().nullable(),
  /** 最近一次更新时间（秒级时间戳）。 */
  updatedAt: z.number().nullable(),
  roots: z.array(z.string()),
  dirCount: z.number(),
  fileCount: z.number(),
  totalSize: z.number(),
  totalAllocatedSize: z.number(),
  indexSizeBytes: z.number(),
  incrementalCapable: z.boolean(),
  incrementalReason: z.string().nullable(),
  skippedCount: z.number(),
  skippedPaths: z.array(FsIndexSkippedPathSchema),
  /** 索引新鲜度状态：fresh 最新、syncing 正在同步、stale 已过期、not_ready 未建立。 */
  freshness: z.enum(["fresh", "syncing", "stale", "not_ready"]),
  /** 当前索引是否判定为过期或需要关注。 */
  stale: z.boolean(),
  /** 过期或异常原因说明。 */
  staleReason: z.string().nullable(),
  /** 是否正有进程持有写锁（索引正在更新/重建中）。 */
  updating: z.boolean(),
  /** 距上次更新已过去的时间（毫秒）。 */
  ageMs: z.number().nullable(),
  /** 当前 config.toml 配置的扫描根目录。 */
  configRoots: z.array(z.string()),
  /** 当前配置的根目录是否与已有索引不一致。 */
  configRootsChanged: z.boolean(),
  /** 索引中保存的 OS 事件游标 ID（macOS 为 FSEvents event id）。 */
  cursorEventId: z.number().nullable(),
  /** 查询时刻的当前 OS 事件 ID。 */
  currentEventId: z.number().nullable(),
  /** 事件游标滞后量（currentEventId - cursorEventId）。 */
  eventLag: z.number().nullable(),
  /** 后台自动监听（watch）LaunchAgent 是否已安装。 */
  watchInstalled: z.boolean(),
  /** 后台自动监听（watch）进程当前是否在运行。 */
  watchRunning: z.boolean(),
  /** 后台自动监听进程 PID。 */
  watchPid: z.number().nullable(),
  /** 后台同步/重建进行中的实时进度快照。 */
  syncProgress: FsIndexSyncProgressSchema.nullable(),
})

export const FsIndexRebuildScopeSchema = z.enum([
  "incremental",
  "full",
  "directory",
])

export const FsIndexRebuildBodySchema = z.object({
  scope: FsIndexRebuildScopeSchema.default("incremental"),
  /** scope 为 directory 时指定要更新的单个目录路径。 */
  path: z.string().optional(),
  /** scope 为 directory 时指定要批量更新的多个目录路径。 */
  paths: z.array(z.string().min(1)).optional(),
})

export const FsIndexRebuildResultSchema = z.object({
  scope: FsIndexRebuildScopeSchema,
  mode: z.string(),
  roots: z.array(z.string()),
  changedDirs: z.number().nullable(),
  fallbackReason: z.string().nullable(),
  dirCount: z.number(),
  fileCount: z.number(),
  totalSize: z.number(),
  totalAllocatedSize: z.number(),
  indexSizeBytes: z.number(),
  skippedCount: z.number(),
  updatedAt: z.number(),
  elapsedMs: z.number(),
})

export const FsIndexCleanResultSchema = z.object({
  removed: z.boolean(),
})

export const FsIndexBrowseModeSchema = z.enum([
  "fuzzy",
  "substring",
  "wildcard",
  "exact",
])

export const FsIndexBrowseKindSchema = z.enum(["all", "file", "dir"])

export const FsIndexSortBySchema = z.enum([
  "score",
  "name",
  "size",
  "allocated",
  "mtime",
  "path",
  "path-length",
])

export const FsIndexSortOrderSchema = z.enum(["asc", "desc"])

export const FsIndexBrowseQuerySchema = z.object({
  /** 浏览的目标目录或检索的根目录，默认 `/` */
  path: z.string().default("/"),
  /** 关键词为空时浏览目录直接子项，非空时在目录内检索 */
  query: z.string().default(""),
  mode: FsIndexBrowseModeSchema.default("fuzzy"),
  kind: FsIndexBrowseKindSchema.default("all"),
  sort: FsIndexSortBySchema.optional(),
  order: FsIndexSortOrderSchema.optional(),
  limit: z.coerce.number().int().min(1).max(2000).default(200),
  withAttrs: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
})

export const FsIndexBrowseNodeSchema = z.object({
  path: z.string(),
  name: z.string(),
  kind: z.enum(["dir", "file"]),
  size: z.number(),
  allocatedSize: z.number(),
  mtime: z.number(),
  hidden: z.boolean(),
  fileCount: z.number().optional(),
  dirCount: z.number().optional(),
  score: z.number().optional(),
  attrs: z.record(z.string(), z.unknown()).optional(),
})

export const FsIndexBrowseResponseSchema = z.object({
  path: z.string(),
  query: z.string(),
  mode: z.enum(["browse", "search"]),
  indexedAt: z.number().nullable(),
  totalCount: z.number(),
  truncated: z.boolean(),
  items: z.array(FsIndexBrowseNodeSchema),
})

export const FsIndexSettingsSchema = z.object({
  /** 索引根路径列表；留空时由 CLI 自动选择默认根。 */
  roots: z.array(z.string()),
  /** .gitignore 风格的排除规则（多行文本）。 */
  exclude: z.string(),
  /** 是否自动遵守全局 gitignore、.git/info/exclude 及各级项目 .gitignore。 */
  respectGitignore: z.boolean(),
  /** 扫描并发线程数（0 表示自动）。 */
  workers: z.number().int().min(0).max(256),
  /** 默认搜索结果条数上限。 */
  defaultSearchLimit: z.number().int().min(1).max(10000),
})

export const FsIndexSearchBodySchema = z.object({
  roots: z.array(z.string()).optional(),
  keyword: z.string().optional(),
  mode: FsIndexBrowseModeSchema.optional(),
  caseSensitive: z.boolean().optional(),
  kind: FsIndexBrowseKindSchema.optional(),
  ext: z.array(z.string()).optional(),
  pathGlob: z.string().optional(),
  exclude: z.array(z.string()).optional(),
  maxDepth: z.number().int().min(1).max(128).optional(),
  noHidden: z.boolean().optional(),
  minSize: z.number().int().min(0).optional(),
  sortBy: FsIndexSortBySchema.optional(),
  sortOrder: FsIndexSortOrderSchema.optional(),
  limit: z.number().int().min(0).max(10000).optional(),
  withAttrs: z.boolean().optional(),
  hasAttr: z.array(z.string()).optional(),
  missingAttr: z.array(z.string()).optional(),
  whereAttr: z.array(z.string()).optional(),
  sortAttr: z.string().optional(),
})

export const FsIndexSearchItemSchema = z.object({
  path: z.string(),
  name: z.string(),
  kind: z.enum(["dir", "file"]),
  size: z.number(),
  allocatedSize: z.number(),
  mtime: z.number(),
  hidden: z.boolean(),
  score: z.number(),
  attrs: z.record(z.string(), z.unknown()).optional(),
})

export const FsIndexAttrSetItemSchema = z.object({
  path: z.string().min(1),
  attrs: z.record(z.string(), z.unknown()),
  size: z.number().int().min(0).optional(),
  mtimeMs: z.number().int().optional(),
})

export const FsIndexAttrSetBodySchema = z.object({
  items: z.array(FsIndexAttrSetItemSchema).min(1).max(500),
  replace: z.boolean().optional(),
})

export const FsIndexAttrSetResultSchema = z.object({
  written: z.number(),
  deleted: z.number(),
  skipped: z.number(),
  totalEntries: z.number(),
  elapsedMs: z.number(),
})

export const FsIndexSearchResultSchema = z.object({
  roots: z.array(z.string()),
  keyword: z.string().nullable(),
  items: z.array(FsIndexSearchItemSchema),
  totalMatches: z.number(),
  limit: z.number(),
  truncated: z.boolean(),
  indexedAt: z.number().nullable(),
  elapsedMs: z.number(),
  debug: z.record(z.string(), z.unknown()).optional(),
})
