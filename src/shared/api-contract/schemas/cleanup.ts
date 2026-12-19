import { z } from "zod"

/** 清理分类：按开发生态与系统缓存划分，便于批量筛选与理解风险。 */
export const CLEANUP_CATEGORIES = [
  "rust",
  "node",
  "jvm",
  "apple",
  "python",
  "package-caches",
  "updaters",
  "app-caches",
  "logs-temp",
] as const

export type CleanupCategory = (typeof CLEANUP_CATEGORIES)[number]

export const CleanupCategorySchema = z.enum(CLEANUP_CATEGORIES)

export const CLEANUP_RISK_LEVELS = ["low", "medium"] as const
export type CleanupRiskLevel = (typeof CLEANUP_RISK_LEVELS)[number]
export const CleanupRiskLevelSchema = z.enum(CLEANUP_RISK_LEVELS)

export const CLEANUP_SOURCES = ["fs-index", "cache-root"] as const
export type CleanupSource = (typeof CLEANUP_SOURCES)[number]
export const CleanupSourceSchema = z.enum(CLEANUP_SOURCES)

export const CLEANUP_SCAN_MODES = ["index", "full"] as const
export type CleanupScanMode = (typeof CLEANUP_SCAN_MODES)[number]
export const CleanupScanModeSchema = z.enum(CLEANUP_SCAN_MODES)

export const CleanupScanQuerySchema = z.object({
  mode: CleanupScanModeSchema.default("index"),
})

export type CleanupScanQuery = z.infer<typeof CleanupScanQuerySchema>

export const CLEANUP_DELETE_MODES = ["permanent", "trash"] as const
export type CleanupDeleteMode = (typeof CLEANUP_DELETE_MODES)[number]
export const CleanupDeleteModeSchema = z.enum(CLEANUP_DELETE_MODES)

export const CleanupCategoryMetaSchema = z.object({
  id: CleanupCategorySchema,
  label: z.string(),
  description: z.string(),
  riskLevel: CleanupRiskLevelSchema,
  itemCount: z.number().int().min(0),
  /** 是否依赖额外扫描已知缓存目录（这些目录默认被 fs-index 排除）。 */
  includesCacheRoots: z.boolean(),
  /** 当前扫描模式下是否已列出该分类的全部候选（false 表示需主动点击扫描该类）。 */
  discovered: z.boolean(),
})

export type CleanupCategoryMeta = z.infer<typeof CleanupCategoryMetaSchema>

export const CleanupItemSchema = z.object({
  /** 规范化绝对路径，也是条目的唯一标识。 */
  path: z.string().min(1),
  name: z.string(),
  category: CleanupCategorySchema,
  kind: z.enum(["dir", "file"]),
  /** 所属项目名或应用名（便于在列表中快速辨认）。 */
  groupLabel: z.string().nullable(),
  /** 触发匹配的同级特征文件或规则说明。 */
  reason: z.string(),
  /** 清理后的影响说明（如「可重新 cargo build 生成」）。 */
  hint: z.string(),
  riskLevel: CleanupRiskLevelSchema,
  source: CleanupSourceSchema,
  /** 已知大小（来自 fs-index 或服务端缓存）；为 null 时由前端分批调用 sizes 接口测定。 */
  sizeBytes: z.number().min(0).nullable(),
  /** 目录/文件最近修改时间戳（Unix 毫秒）；无法读取时为 null。 */
  mtimeMs: z.number().nullable(),
  /** 是否默认属于「安全可再生」项，支持一键全选低风险。 */
  recommended: z.boolean(),
})

export type CleanupItem = z.infer<typeof CleanupItemSchema>

export const CleanupDiskSpaceSchema = z.object({
  mountPoint: z.string(),
  totalBytes: z.number().min(0),
  usedBytes: z.number().min(0),
  availableBytes: z.number().min(0),
  capacityPercent: z.number().min(0).max(100),
})

export type CleanupDiskSpace = z.infer<typeof CleanupDiskSpaceSchema>

export const CleanupScanResponseSchema = z.object({
  mode: CleanupScanModeSchema,
  scannedAt: z.number(),
  platform: z.string(),
  homeDir: z.string(),
  indexReady: z.boolean(),
  indexUpdatedAt: z.number().nullable(),
  indexWarning: z.string().nullable(),
  disk: CleanupDiskSpaceSchema.nullable(),
  categories: z.array(CleanupCategoryMetaSchema),
  items: z.array(CleanupItemSchema),
  notes: z.array(z.string()),
})

export type CleanupScanResponse = z.infer<typeof CleanupScanResponseSchema>

export const CleanupSizesBodySchema = z.object({
  paths: z.array(z.string().min(1)).min(1).max(64),
  force: z.boolean().optional(),
})

export type CleanupSizesBody = z.infer<typeof CleanupSizesBodySchema>

export const CleanupSizeStatusSchema = z.enum([
  "ok",
  "timeout",
  "permission_denied",
  "missing",
  "error",
])

export type CleanupSizeStatus = z.infer<typeof CleanupSizeStatusSchema>

export const CleanupSizeEntrySchema = z.object({
  path: z.string().min(1),
  sizeBytes: z.number().min(0).nullable(),
  status: CleanupSizeStatusSchema,
  error: z.string().nullable(),
})

export type CleanupSizeEntry = z.infer<typeof CleanupSizeEntrySchema>

export const CleanupSizesResponseSchema = z.object({
  entries: z.array(CleanupSizeEntrySchema),
})

export type CleanupSizesResponse = z.infer<typeof CleanupSizesResponseSchema>

export const CleanupExecuteBodySchema = z.object({
  paths: z.array(z.string().min(1)).min(1).max(500),
  mode: CleanupDeleteModeSchema.default("permanent"),
})

export type CleanupExecuteBody = z.infer<typeof CleanupExecuteBodySchema>

export const CleanupFailedItemSchema = z.object({
  path: z.string(),
  message: z.string(),
})

export const CleanupExecuteResultSchema = z.object({
  mode: CleanupDeleteModeSchema,
  completed: z.array(z.string()),
  failed: z.array(CleanupFailedItemSchema),
  skipped: z.array(z.string()),
  reclaimedBytes: z.number().min(0),
})

export type CleanupExecuteResult = z.infer<typeof CleanupExecuteResultSchema>

export const CleanupRevealBodySchema = z.object({
  path: z.string().min(1),
})

export type CleanupRevealBody = z.infer<typeof CleanupRevealBodySchema>
