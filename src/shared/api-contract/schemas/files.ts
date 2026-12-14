import { z } from "zod"
import { booleanQuery, stringArrayQuery } from "../openapi"
import { ActionResponseSchema } from "./common"

export const FileEntrySchema = z.object({
  name: z.string(),
  path: z.string(),
  kind: z.enum(["dir", "file"]),
  /** 目录为 0，避免为每个子目录多打一次 stat */
  size: z.number(),
  /** 修改时间，秒级时间戳 */
  modified: z.number(),
})

export const DirectoryResponseSchema = z.object({
  path: z.string(),
  entries: z.array(FileEntrySchema),
  /** 当前主机的系统废纸篓目录路径（供侧边栏回收站入口使用）。 */
  trashPath: z.string().optional(),
})

export const FileContentResponseSchema = z.object({
  path: z.string(),
  content: z.string(),
  size: z.number(),
  modified: z.number(),
})

export const PathQuerySchema = z.object({
  path: z.string().default(""),
})

/**
 * 删除文件数组 query：Hono 默认用重复键（`?paths=a&paths=b`），
 * 也兼容单个字符串（`?paths=a`）归一化为数组。
 */
export const PathsQuerySchema = z.object({
  paths: stringArrayQuery(z.array(z.string().min(1)).min(1).max(64)),
  /** 默认 false（回收至系统废纸篓）；仅显式传 true 时执行真实永久删除。 */
  permanent: booleanQuery(false),
})

export const CreateEntryBodySchema = z.object({
  parentPath: z.string(),
  name: z.string().min(1),
})

export const RenameEntryBodySchema = z.object({
  path: z.string().min(1),
  name: z.string().min(1),
})

export const FileConflictPolicySchema = z.enum([
  "fail",
  "overwrite",
  "skip",
  "rename",
])

export type FileConflictPolicy = z.infer<typeof FileConflictPolicySchema>

export const TransferEntriesBodySchema = z.object({
  paths: z.array(z.string().min(1)).min(1).max(64),
  destPath: z.string().min(1),
  conflictPolicy: FileConflictPolicySchema.default("fail"),
})

export const CrossHostTransferBodySchema = z.object({
  mode: z.enum(["copy", "move"]),
  sourceHostId: z.string().min(1),
  destHostId: z.string().min(1),
  paths: z.array(z.string().min(1)).min(1).max(64),
  destPath: z.string().min(1),
  conflictPolicy: FileConflictPolicySchema.default("fail"),
})

export type CrossHostTransferBody = z.infer<typeof CrossHostTransferBodySchema>

export const TransferManifestBodySchema = z.object({
  paths: z.array(z.string().min(1)).min(1).max(64),
})

export const TransferManifestFileSchema = z.object({
  /** 源主机上的完整绝对路径 */
  sourcePath: z.string().min(1),
  /** 相对于对应顶层源条目的相对路径（文件本身为空字符串） */
  relativePath: z.string(),
  size: z.number().min(0),
  modified: z.number(),
})

export const TransferManifestRootSchema = z.object({
  sourcePath: z.string().min(1),
  name: z.string().min(1),
  kind: z.enum(["dir", "file"]),
  /** 需要创建的相对子目录列表（按深度升序，不含顶层目录自身） */
  dirs: z.array(z.string()),
  /** 需逐个传输的文件列表 */
  files: z.array(TransferManifestFileSchema),
})

export const TransferManifestResponseSchema = z.object({
  roots: z.array(TransferManifestRootSchema),
  totalFiles: z.number().int().min(0),
  totalBytes: z.number().min(0),
})

export type TransferManifestResponse = z.infer<
  typeof TransferManifestResponseSchema
>

export const SaveFileContentBodySchema = z.object({
  path: z.string().min(1),
  content: z.string().max(2 * 1024 * 1024),
})

export const UploadResponseSchema = ActionResponseSchema.extend({
  file: FileEntrySchema,
})

/**
 * 搜索模式：支持子序列模糊（fuzzy）、子串、通配与精确匹配。
 * 仅搜文件名时优先走统一紧凑索引（无索引时自动回退到实时扫描）；
 * 搜文件内容时仍做有界读取。
 */
export const FileSearchModeSchema = z.enum([
  "fuzzy",
  "substring",
  "wildcard",
  "exact",
])

export const FileSearchScopeSchema = z.enum(["current", "subtree", "global"])

export const FileSearchQuerySchema = z.object({
  root: z.string().default(""),
  query: z.string().min(1).max(256),
  mode: FileSearchModeSchema.default("substring"),
  caseSensitive: booleanQuery(false),
  searchContent: booleanQuery(false),
  /** 搜索范围：不传时按 maxDepth 推导（兼容旧调用方）。 */
  scope: FileSearchScopeSchema.optional(),
  maxDepth: z.coerce.number().int().min(1).max(32).default(3),
  limit: z.coerce.number().int().min(1).max(500).default(200),
})

export const FileSearchMatchSchema = z.object({
  path: z.string(),
  name: z.string(),
  kind: z.enum(["dir", "file"]),
  size: z.number(),
  modified: z.number(),
  /** 命中来源：文件名或文件内容；两种模式的结果可据此区分。 */
  source: z.enum(["name", "content"]),
  /** 内容命中的那一行（截断后）；文件名命中时为 null。 */
  snippet: z.string().nullable(),
  lineNumber: z.number().nullable(),
})

export const FileSearchResponseSchema = z.object({
  root: z.string(),
  query: z.string(),
  matches: z.array(FileSearchMatchSchema),
  /** 实际扫描过的候选节点/文件数，供上限说明与排查。 */
  scannedFiles: z.number(),
  /** 因为条数或扫描上限而截断时为 true，不谎报完整结果。 */
  truncated: z.boolean(),
  /** 本次搜索使用的底座：固定由统一文件索引提供候选集与文件名检索。 */
  engine: z.enum(["index"]).optional(),
  /** 索引的最近更新时间（秒级时间戳）。 */
  indexedAt: z.number().nullable().optional(),
  /** CLI 检索性能调试信息（可选）。 */
  debug: z.record(z.string(), z.unknown()).optional(),
})

/**
 * 复制、删除、移动这类批量操作的结果：逐项可核实，允许部分完成。
 * 不把整棵目录树的明细写进任务记录，只留已处理的条目与失败原因。
 */
export const FileBatchFailureSchema = z.object({
  path: z.string(),
  message: z.string(),
})

export const FileBatchPartialSchema = FileBatchFailureSchema.extend({
  destination: z.string().optional(),
})

export const TrashedEntrySchema = z.object({
  sourcePath: z.string(),
  trashPath: z.string(),
})

export const RestoreEntriesBodySchema = z.object({
  entries: z.array(TrashedEntrySchema).min(1),
})

export const FileBatchResultSchema = z.object({
  completed: z.array(z.string()),
  failed: z.array(FileBatchFailureSchema),
  /** 已产生部分副作用、但不能宣称整项完成的目标。旧任务记录可省略此字段。 */
  partial: z.array(FileBatchPartialSchema).optional(),
  /** 因为冲突或状态变化而没有执行的条目。 */
  skipped: z.array(z.string()),
  /** 复制/移动实际写入的字节数；删除等不适用时为 null。 */
  bytes: z.number().min(0).nullable(),
  /** 回收至废纸篓的源路径与废纸篓路径映射，供前端撤销恢复使用。 */
  trashed: z.array(TrashedEntrySchema).optional(),
})
