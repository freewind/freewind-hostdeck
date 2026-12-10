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
})

export const FsIndexRebuildScopeSchema = z.enum(["full", "directory"])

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
})
