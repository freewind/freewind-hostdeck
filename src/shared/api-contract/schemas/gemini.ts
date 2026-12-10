import { z } from "zod"

export const GeminiSessionSourceSchema = z.enum([
  "antigravity",
  "antigravity-cli",
])

export const GeminiExportFormatSchema = z.enum(["json", "markdown"])

export const GeminiConfigFileEntrySchema = z.object({
  relativePath: z.string(),
  name: z.string(),
  size: z.number().int().nonnegative(),
  mtimeMs: z.number().nonnegative(),
  editable: z.boolean(),
  sensitive: z.boolean(),
})

export const GeminiSessionSourceSummarySchema = z.object({
  id: GeminiSessionSourceSchema,
  title: z.string(),
  dbPath: z.string(),
  exists: z.boolean(),
  sessionCount: z.number().int().nonnegative(),
})

export const GeminiOverviewResponseSchema = z.object({
  configDir: z.string(),
  exists: z.boolean(),
  files: z.array(GeminiConfigFileEntrySchema),
  sources: z.array(GeminiSessionSourceSummarySchema),
})

export const GeminiFileQuerySchema = z.object({
  path: z.string().trim().min(1).max(512),
})

export const GeminiFileContentResponseSchema = z.object({
  relativePath: z.string(),
  fullPath: z.string(),
  content: z.string(),
  size: z.number().int().nonnegative(),
  mtimeMs: z.number().nonnegative(),
  editable: z.boolean(),
  sensitive: z.boolean(),
  truncated: z.boolean(),
})

export const GeminiSaveFileBodySchema = z.object({
  relativePath: z.string().trim().min(1).max(512),
  content: z.string().max(2_000_000),
})

export const GeminiSessionsQuerySchema = z.object({
  source: GeminiSessionSourceSchema,
  q: z.string().trim().max(200).optional(),
})

export const GeminiSessionSummarySchema = z.object({
  conversationId: z.string(),
  title: z.string(),
  preview: z.string(),
  stepCount: z.number().int().nonnegative(),
  lastModifiedTime: z.string(),
  lastUserInputTime: z.string(),
  workspaceUris: z.array(z.string()),
  status: z.string(),
  hasDetailDb: z.boolean(),
})

export const GeminiSessionsResponseSchema = z.object({
  source: GeminiSessionSourceSchema,
  title: z.string(),
  dbPath: z.string(),
  exists: z.boolean(),
  sessions: z.array(GeminiSessionSummarySchema),
})

export const GeminiSessionExportParamsSchema = z.object({
  source: GeminiSessionSourceSchema,
  id: z.string().trim().min(1).max(128),
})

export const GeminiSessionExportQuerySchema = z.object({
  format: GeminiExportFormatSchema,
})

export const GeminiSessionExportResponseSchema = z.object({
  filename: z.string(),
  mimeType: z.string(),
  content: z.string(),
  note: z.string().nullable(),
})
