import { z } from "zod"

export const FILE_SYNC_TRASH_DIR_NAME = ".hostdeck-deleted"

export const FILE_SYNC_INTERVAL_PRESETS = [
  { minutes: 15, label: "每 15 分钟" },
  { minutes: 30, label: "每 30 分钟" },
  { minutes: 60, label: "每小时" },
  { minutes: 360, label: "每 6 小时" },
  { minutes: 720, label: "每 12 小时" },
  { minutes: 1440, label: "每天" },
] as const

export const FileSyncRunStatusSchema = z.enum([
  "running",
  "done",
  "partial",
  "failed",
  "cancelled",
  "unknown",
])

export type FileSyncRunStatus = z.infer<typeof FileSyncRunStatusSchema>

export const FileSyncTriggerSourceSchema = z.enum(["manual", "auto"])

export type FileSyncTriggerSource = z.infer<typeof FileSyncTriggerSourceSchema>

export const FileSyncSourceDirSchema = z.object({
  id: z.string().trim().min(1),
  name: z
    .string()
    .trim()
    .min(1, "目录名称不能为空")
    .max(80, "目录名称过长")
    .refine(
      (val) =>
        val !== "." &&
        val !== ".." &&
        !val.includes("/") &&
        !val.includes("\\") &&
        val !== FILE_SYNC_TRASH_DIR_NAME,
      "目录名称不能包含路径分隔符或保留名"
    ),
  path: z.string().trim().min(1, "请填写源目录路径"),
})

export type FileSyncSourceDir = z.infer<typeof FileSyncSourceDirSchema>

export const FileSyncTargetSchema = z.object({
  id: z.string().trim().min(1),
  hostId: z.string().trim().min(1, "请选择目标电脑"),
  path: z.string().trim().min(1, "请填写目标目录路径"),
  /** 接收哪些源目录 ID；为空表示接收该空间下的全部源目录。 */
  sourceDirIds: z.array(z.string().trim().min(1)).default([]),
  /** 仅绑定单个源目录时生效：true 表示直接平铺写入 path，false 表示写入 path/<源目录名>。 */
  flat: z.boolean().default(false),
  /** 默认 false（只增改不删）；true 时将多余文件移入目标目录的回收区，不永久删除。 */
  deleteExtra: z.boolean().default(false),
})

export type FileSyncTarget = z.infer<typeof FileSyncTargetSchema>

export const FileSyncSpaceSchema = z.object({
  id: z.string(),
  name: z.string(),
  note: z.string(),
  sourceHostId: z.string(),
  sourceDirs: z.array(FileSyncSourceDirSchema),
  targets: z.array(FileSyncTargetSchema),
  autoEnabled: z.boolean(),
  intervalMinutes: z.number().int().min(5),
  lastRunAt: z.number().int().nullable(),
  nextRunAt: z.number().int().nullable(),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
})

export type FileSyncSpace = z.infer<typeof FileSyncSpaceSchema>

export const UpsertFileSyncSpaceBodySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "请输入空间名称")
    .max(60, "空间名称最多 60 个字"),
  note: z.string().trim().max(240, "备注最多 240 个字").default(""),
  sourceHostId: z.string().trim().min(1, "请选择主电脑"),
  sourceDirs: z
    .array(FileSyncSourceDirSchema)
    .min(1, "至少添加一个主电脑源目录"),
  targets: z.array(FileSyncTargetSchema).min(1, "至少添加一个备份目标目录"),
  autoEnabled: z.boolean().default(false),
  intervalMinutes: z.number().int().min(5).max(10080).default(60),
})

export type UpsertFileSyncSpaceBody = z.infer<
  typeof UpsertFileSyncSpaceBodySchema
>

export const FileSyncSpaceIdParamsSchema = z.object({
  spaceId: z.string().trim().min(1),
})

export const FileSyncActionBodySchema = z.object({
  targetId: z.string().trim().min(1).optional(),
})

export type FileSyncActionBody = z.infer<typeof FileSyncActionBodySchema>

export const FileSyncCountsSchema = z.object({
  added: z.number().int().min(0),
  updated: z.number().int().min(0),
  skipped: z.number().int().min(0),
  archived: z.number().int().min(0),
  failed: z.number().int().min(0),
  bytesTransferred: z.number().min(0),
  bytesPlanned: z.number().min(0),
})

export type FileSyncCounts = z.infer<typeof FileSyncCountsSchema>

export const FileSyncTargetResultSchema = z.object({
  targetId: z.string(),
  hostId: z.string(),
  hostName: z.string(),
  targetPath: z.string(),
  status: z.enum(["done", "partial", "failed", "cancelled", "unknown"]),
  counts: FileSyncCountsSchema,
  message: z.string(),
  errors: z.array(z.string()),
})

export type FileSyncTargetResult = z.infer<typeof FileSyncTargetResultSchema>

export const FileSyncProgressSchema = z.object({
  stage: z.string(),
  currentHostName: z.string().nullable(),
  currentTargetPath: z.string().nullable(),
  currentFile: z.string().nullable(),
  doneFiles: z.number().int().min(0),
  totalFiles: z.number().int().min(0).nullable(),
  bytesDone: z.number().min(0),
  bytesTotal: z.number().min(0).nullable(),
  bytesPerSecond: z.number().min(0).nullable(),
})

export type FileSyncProgress = z.infer<typeof FileSyncProgressSchema>

export const FileSyncRunRecordSchema = z.object({
  id: z.string(),
  spaceId: z.string(),
  spaceName: z.string(),
  trigger: FileSyncTriggerSourceSchema,
  targetId: z.string().nullable(),
  status: FileSyncRunStatusSchema,
  startedAt: z.number().int(),
  finishedAt: z.number().int().nullable(),
  counts: FileSyncCountsSchema,
  progress: FileSyncProgressSchema.nullable(),
  targetResults: z.array(FileSyncTargetResultSchema),
  message: z.string().nullable(),
  error: z.string().nullable(),
})

export type FileSyncRunRecord = z.infer<typeof FileSyncRunRecordSchema>

export const FileSyncSpaceWithStatusSchema = z.object({
  space: FileSyncSpaceSchema,
  activeRun: FileSyncRunRecordSchema.nullable(),
  latestRun: FileSyncRunRecordSchema.nullable(),
})

export type FileSyncSpaceWithStatus = z.infer<
  typeof FileSyncSpaceWithStatusSchema
>

export const FileSyncSpacesResponseSchema = z.object({
  spaces: z.array(FileSyncSpaceWithStatusSchema),
  checkedAt: z.number().int(),
})

export type FileSyncSpacesResponse = z.infer<
  typeof FileSyncSpacesResponseSchema
>

export const FileSyncRunsResponseSchema = z.object({
  runs: z.array(FileSyncRunRecordSchema),
})

export type FileSyncRunsResponse = z.infer<typeof FileSyncRunsResponseSchema>

export const FileSyncPreviewSampleSchema = z.object({
  action: z.enum(["add", "update", "archive"]),
  sourceName: z.string(),
  relativePath: z.string(),
  size: z.number().min(0),
})

export type FileSyncPreviewSample = z.infer<typeof FileSyncPreviewSampleSchema>

export const FileSyncTargetPreviewSchema = z.object({
  targetId: z.string(),
  hostId: z.string(),
  hostName: z.string(),
  targetPath: z.string(),
  deleteExtra: z.boolean(),
  flat: z.boolean(),
  status: z.enum(["ready", "partial", "error"]),
  counts: FileSyncCountsSchema,
  samples: z.array(FileSyncPreviewSampleSchema),
  errors: z.array(z.string()),
})

export type FileSyncTargetPreview = z.infer<typeof FileSyncTargetPreviewSchema>

export const FileSyncPreviewResponseSchema = z.object({
  spaceId: z.string(),
  spaceName: z.string(),
  sourceHostName: z.string(),
  checkedAt: z.number().int(),
  targets: z.array(FileSyncTargetPreviewSchema),
  totals: FileSyncCountsSchema,
})

export type FileSyncPreviewResponse = z.infer<
  typeof FileSyncPreviewResponseSchema
>

export const ArchiveExtrasBodySchema = z.object({
  targetPath: z.string().trim().min(1),
  relativePaths: z.array(z.string().min(1)).max(50_000),
  stamp: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .refine(
      (val) =>
        val !== "." &&
        val !== ".." &&
        !val.includes("/") &&
        !val.includes("\\"),
      "无效回收批次名称"
    ),
})

export type ArchiveExtrasBody = z.infer<typeof ArchiveExtrasBodySchema>

export const ArchiveExtrasResponseSchema = z.object({
  archived: z.number().int().min(0),
  skipped: z.number().int().min(0),
  failed: z.array(z.object({ path: z.string(), message: z.string() })),
  trashRoot: z.string(),
})

export type ArchiveExtrasResponse = z.infer<typeof ArchiveExtrasResponseSchema>
