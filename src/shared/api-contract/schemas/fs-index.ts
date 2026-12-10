import { z } from "@hono/zod-openapi"

export const FsIndexPatchSummarySchema = z.object({
  id: z.string(),
  rootPath: z.string(),
  builtAt: z.number(),
  dirCount: z.number(),
  fileCount: z.number(),
  totalSize: z.number(),
  indexSizeBytes: z.number(),
  incomplete: z.boolean(),
  changedDirs: z.number().optional(),
})

export const FsIndexStatusSchema = z.object({
  /** 是否已有可用的全盘快照或子树索引。 */
  ready: z.boolean(),
  baseSnapshotId: z.number().nullable(),
  /** 最近一次全盘快照生成时间（秒级时间戳）。 */
  baseBuiltAt: z.number().nullable(),
  /** 最近一次索引更新时间（含全盘、子树重建与增量变更，秒级时间戳）。 */
  updatedAt: z.number().nullable(),
  dirCount: z.number(),
  fileCount: z.number(),
  foldedCount: z.number(),
  totalSize: z.number(),
  /** 磁盘上当前活跃 .fsidx 文件占用的总字节数。 */
  indexSizeBytes: z.number(),
  incomplete: z.boolean(),
  patchCount: z.number(),
  patches: z.array(FsIndexPatchSummarySchema),
  mutationCount: z.number(),
  /** 应用内操作涉及、但因体量过大未能即时刷新的目录：需要手动重建才准确。 */
  staleDirs: z.array(z.string()),
  incrementalCapable: z.boolean().optional(),
})

export const FsIndexRebuildScopeSchema = z.enum([
  "full",
  "directory",
  "incremental",
])

export const FsIndexRebuildBodySchema = z.object({
  scope: FsIndexRebuildScopeSchema.default("full"),
  /** scope 为 directory 时指定要重建的目录路径。 */
  path: z.string().optional(),
})

export const FsIndexRebuildResultSchema = z.object({
  scope: FsIndexRebuildScopeSchema,
  rootPath: z.string(),
  snapshotId: z.number().nullable(),
  dirCount: z.number(),
  fileCount: z.number(),
  foldedCount: z.number(),
  totalSize: z.number(),
  indexSizeBytes: z.number(),
  incomplete: z.boolean(),
  changedDirs: z.number().optional(),
})

export const FsIndexSnapshotSummarySchema = z.object({
  id: z.number(),
  fileName: z.string(),
  rootPath: z.string(),
  startedAt: z.number(),
  finishedAt: z.number().nullable(),
  dirCount: z.number(),
  fileCount: z.number(),
  foldedCount: z.number(),
  totalSize: z.number(),
  indexSizeBytes: z.number(),
  incomplete: z.boolean(),
  isCurrent: z.boolean(),
})

export const FsIndexPatchDetailSchema = FsIndexPatchSummarySchema.extend({
  fileName: z.string(),
})

export const FsIndexMutationEntrySchema = z.object({
  path: z.string(),
  parent: z.string(),
  name: z.string(),
  kind: z.enum(["dir", "file"]),
  size: z.number(),
  mtime: z.number(),
  folded: z.boolean(),
})

export const FsIndexMutationsDetailSchema = z.object({
  baseSnapshotId: z.number().nullable(),
  updatedAt: z.number(),
  upsertCount: z.number(),
  deletedPrefixCount: z.number(),
  dirSizeDeltaCount: z.number(),
  touchedCount: z.number(),
  staleDirs: z.array(z.string()),
  upsertsPreview: z.array(FsIndexMutationEntrySchema),
  deletedPrefixes: z.array(z.string()),
})

export const FsIndexDetailsSchema = z.object({
  status: FsIndexStatusSchema,
  indexDir: z.string(),
  fdAvailable: z.boolean(),
  fdPath: z.string().nullable(),
  snapshots: z.array(FsIndexSnapshotSummarySchema),
  patches: z.array(FsIndexPatchDetailSchema),
  mutations: FsIndexMutationsDetailSchema,
})

export const FsIndexBrowseModeSchema = z.enum([
  "fuzzy",
  "substring",
  "wildcard",
  "exact",
])
export const FsIndexBrowseKindSchema = z.enum(["all", "file", "dir"])

export const FsIndexBrowseQuerySchema = z.object({
  path: z.string().optional(),
  query: z.string().optional(),
  mode: FsIndexBrowseModeSchema.optional(),
  kind: FsIndexBrowseKindSchema.optional(),
  snapshotId: z.coerce.number().int().positive().optional(),
  patchId: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(1000).optional(),
})

export const FsIndexBrowseNodeSchema = z.object({
  path: z.string(),
  name: z.string(),
  kind: z.enum(["dir", "file"]),
  size: z.number(),
  mtime: z.number(),
  folded: z.boolean(),
  source: z.enum(["base", "patch", "delta"]),
})

export const FsIndexBrowseResponseSchema = z.object({
  rootPath: z.string(),
  query: z.string().nullable(),
  sourceLabel: z.string(),
  nodes: z.array(FsIndexBrowseNodeSchema),
  totalCount: z.number(),
  truncated: z.boolean(),
  indexedAt: z.number().nullable(),
})

export const FsIndexSettingsSchema = z.object({
  prunePaths: z.array(z.string()),
  foldedNames: z.array(z.string()),
  statWorkers: z.number().int().min(1).max(32),
  inlineMutationLimit: z.number().int().min(100).max(50000),
  mutationWalkBudget: z.number().int().min(1000).max(500000),
  keepSnapshots: z.number().int().min(1).max(100),
  defaultSearchLimit: z.number().int().min(1).max(10000).default(50),
})

export const FsIndexRefreshBodySchema = z.object({
  paths: z.array(z.string()).optional(),
  refreshStale: z.boolean().optional(),
})

export const FsIndexRefreshResultSchema = z.object({
  processedPaths: z.array(z.string()),
  mutationCount: z.number(),
  staleDirs: z.array(z.string()),
  updatedAt: z.number(),
})

export const FsIndexDeleteTargetSchema = z.enum([
  "patch",
  "snapshot",
  "mutations",
  "all",
])

export const FsIndexDeleteBodySchema = z.object({
  target: FsIndexDeleteTargetSchema,
  patchId: z.string().optional(),
  snapshotId: z.number().int().positive().optional(),
})

export const FsIndexDeleteResultSchema = z.object({
  deletedCount: z.number(),
  message: z.string(),
})

export const FsIndexMergeResultSchema = z.object({
  snapshotId: z.number(),
  mergedPatches: z.number(),
  clearedMutations: z.number(),
  dirCount: z.number(),
  fileCount: z.number(),
  foldedCount: z.number(),
  totalSize: z.number(),
  indexSizeBytes: z.number(),
  message: z.string(),
})

export const FsIndexIncrementalCheckResponseSchema = z.object({
  canIncremental: z.boolean(),
  reason: z.string().nullable(),
  changedDirCount: z.number(),
})

export const FsIndexSearchSortBySchema = z.enum([
  "score",
  "name",
  "size",
  "mtime",
  "path",
  "pathLength",
])

export const FsIndexSearchSortOrderSchema = z.enum(["asc", "desc"])

export const FsIndexSearchBodySchema = z.object({
  roots: z.array(z.string()).optional(),
  keyword: z.string().optional(),
  caseSensitive: z.boolean().optional(),
  kind: z.enum(["all", "file", "dir"]).optional(),
  pathGlob: z.string().optional(),
  exclude: z.array(z.string()).optional(),
  maxDepth: z.number().int().min(1).max(128).optional(),
  sortBy: FsIndexSearchSortBySchema.optional(),
  sortOrder: FsIndexSearchSortOrderSchema.optional(),
  limit: z.number().int().min(1).max(10000).optional(),
})

export const FsIndexSearchItemSchema = z.object({
  path: z.string(),
  name: z.string(),
  kind: z.enum(["dir", "file"]),
  size: z.number(),
  mtime: z.number(),
  folded: z.boolean(),
  score: z.number(),
})

export const FsIndexSearchResultSchema = z.object({
  roots: z.array(z.string()),
  keyword: z.string().nullable(),
  items: z.array(FsIndexSearchItemSchema),
  totalMatches: z.number(),
  limit: z.number(),
  truncated: z.boolean(),
  indexedAt: z.number().nullable(),
})
