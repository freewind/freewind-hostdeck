import { z } from "zod"
import { stringArrayQuery } from "../openapi"

export const MihomoTrafficHealthSchema = z.object({
  version: z.string(),
  mihomoUrl: z.string(),
  collecting: z.boolean(),
  paused: z.boolean(),
  mihomoReachable: z.boolean(),
  mihomoVersion: z.string(),
  activeConnections: z.number().int().min(0),
  lastPollAt: z.number().int().min(0),
  lastFlushAt: z.number().int().min(0),
  lastError: z.string(),
  uptimeSeconds: z.number().int().min(0),
  pollIntervalMs: z.number().int().min(0),
  retentionDays: z.number().int().min(0),
  dbSizeBytes: z.number().int().min(0),
})

export const MihomoTrafficStatusSchema = z.object({
  serviceUrl: z.string(),
  configured: z.boolean(),
  reachable: z.boolean(),
  error: z.string().nullable(),
  health: MihomoTrafficHealthSchema.nullable(),
})

export const UpdateMihomoTrafficServiceUrlBodySchema = z.object({
  serviceUrl: z.string().trim().max(512),
})

export const MihomoTrafficSeriesPointSchema = z.object({
  ts: z.number().int(),
  uploadBytes: z.number().int().min(0),
  downloadBytes: z.number().int().min(0),
  totalBytes: z.number().int().min(0),
  connCount: z.number().int().min(0),
})

export const MihomoTrafficBreakdownItemSchema = z.object({
  name: z.string(),
  uploadBytes: z.number().int().min(0),
  downloadBytes: z.number().int().min(0),
  totalBytes: z.number().int().min(0),
  connCount: z.number().int().min(0),
  lastSeenAt: z.number().int().min(0),
  providers: z.array(z.string()).optional(),
  chains: z.array(z.string()).optional(),
})

export const MihomoTrafficQuerySchema = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  sourceIp: z.string().optional(),
  target: z.string().optional(),
  rule: z.string().optional(),
  provider: stringArrayQuery(z.array(z.string())).optional(),
  chain: stringArrayQuery(z.array(z.string())).optional(),
  q: z.string().optional(),
  sort: z.string().optional(),
  limit: z.string().optional(),
  offset: z.string().optional(),
})

export const MihomoTrafficOverviewSchema = z.object({
  from: z.number().int(),
  to: z.number().int(),
  bucketSeconds: z.number().int().positive(),
  uploadBytes: z.number().int().min(0),
  downloadBytes: z.number().int().min(0),
  totalBytes: z.number().int().min(0),
  connCount: z.number().int().min(0),
  uniqueTargets: z.number().int().min(0),
  uniqueSources: z.number().int().min(0),
  globalUploadBytes: z.number().int().min(0),
  globalDownloadBytes: z.number().int().min(0),
  capturedUploadBytes: z.number().int().min(0),
  capturedDownloadBytes: z.number().int().min(0),
  series: z.array(MihomoTrafficSeriesPointSchema),
  topTargets: z.array(MihomoTrafficBreakdownItemSchema),
  topSources: z.array(MihomoTrafficBreakdownItemSchema),
  topProviders: z.array(MihomoTrafficBreakdownItemSchema),
  topChains: z.array(MihomoTrafficBreakdownItemSchema),
  topRules: z.array(MihomoTrafficBreakdownItemSchema),
})

export const MihomoTrafficTargetSummarySchema = z.object({
  target: z.string(),
  uploadBytes: z.number().int().min(0),
  downloadBytes: z.number().int().min(0),
  totalBytes: z.number().int().min(0),
  connCount: z.number().int().min(0),
  sourceCount: z.number().int().min(0),
  lastSeenAt: z.number().int().min(0),
  providers: z.array(z.string()),
  chains: z.array(z.string()),
  rules: z.array(z.string()),
})

export const MihomoTrafficTargetsResponseSchema = z.object({
  from: z.number().int(),
  to: z.number().int(),
  total: z.number().int().min(0),
  targets: z.array(MihomoTrafficTargetSummarySchema),
})

export const MihomoTrafficTargetDetailQuerySchema = z.object({
  target: z.string().min(1),
  from: z.string().optional(),
  to: z.string().optional(),
})

export const MihomoTrafficTargetDetailResponseSchema = z.object({
  target: z.string(),
  from: z.number().int(),
  to: z.number().int(),
  bucketSeconds: z.number().int().positive(),
  uploadBytes: z.number().int().min(0),
  downloadBytes: z.number().int().min(0),
  totalBytes: z.number().int().min(0),
  connCount: z.number().int().min(0),
  lastSeenAt: z.number().int().min(0),
  series: z.array(MihomoTrafficSeriesPointSchema),
  sources: z.array(MihomoTrafficBreakdownItemSchema),
  providers: z.array(MihomoTrafficBreakdownItemSchema),
  chains: z.array(MihomoTrafficBreakdownItemSchema),
  rules: z.array(MihomoTrafficBreakdownItemSchema),
  ports: z.array(MihomoTrafficBreakdownItemSchema),
})

export const MihomoTrafficRecordSchema = z.object({
  hourTs: z.number().int(),
  sourceIp: z.string(),
  target: z.string(),
  destIp: z.string(),
  destPort: z.string(),
  network: z.string(),
  rule: z.string(),
  chain: z.string(),
  provider: z.string(),
  uploadBytes: z.number().int().min(0),
  downloadBytes: z.number().int().min(0),
  totalBytes: z.number().int().min(0),
  connCount: z.number().int().min(0),
  lastSeenAt: z.number().int().min(0),
})

export const MihomoTrafficRecordsResponseSchema = z.object({
  from: z.number().int(),
  to: z.number().int(),
  total: z.number().int().min(0),
  records: z.array(MihomoTrafficRecordSchema),
})

export const MihomoTrafficFiltersQuerySchema = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
})

export const MihomoTrafficFiltersResponseSchema = z.object({
  sources: z.array(z.string()),
  providers: z.array(z.string()),
  chains: z.array(z.string()),
  rules: z.array(z.string()),
})

export const MihomoTrafficSettingsSchema = z.object({
  paused: z.boolean(),
  retentionDays: z.number().int().min(0),
  updatedAt: z.number().int(),
})

export const UpdateMihomoTrafficSettingsBodySchema = z.object({
  paused: z.boolean().optional(),
  retentionDays: z.number().int().min(0).max(3650).optional(),
})

export const PurgeMihomoTrafficBodySchema = z.object({
  all: z.boolean().optional(),
  olderThanDays: z.number().int().min(0).max(3650).optional(),
  target: z.string().trim().max(512).optional(),
  vacuum: z.boolean().optional(),
})

export const PurgeMihomoTrafficResponseSchema = z.object({
  deletedRows: z.number().int().min(0),
  dbSizeBytes: z.number().int().min(0),
})

export const MihomoErrorQuerySchema = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  chain: z.string().optional(),
  target: z.string().optional(),
  kind: z.string().optional(),
  limit: z.string().optional(),
  offset: z.string().optional(),
})

export const MihomoErrorSeriesPointSchema = z.object({
  ts: z.number().int(),
  errorCount: z.number().int().min(0),
})

export const MihomoErrorBreakdownItemSchema = z.object({
  name: z.string(),
  errorCount: z.number().int().min(0),
  lastSeenAt: z.number().int().min(0),
})

export const MihomoErrorOverviewSchema = z.object({
  from: z.number().int(),
  to: z.number().int(),
  bucketSeconds: z.number().int().positive(),
  totalErrors: z.number().int().min(0),
  series: z.array(MihomoErrorSeriesPointSchema),
  topChains: z.array(MihomoErrorBreakdownItemSchema),
  topTargets: z.array(MihomoErrorBreakdownItemSchema),
  byKind: z.array(MihomoErrorBreakdownItemSchema),
})

export const MihomoErrorRecentRecordSchema = z.object({
  id: z.number().int(),
  ts: z.number().int(),
  level: z.string(),
  target: z.string(),
  chain: z.string(),
  errorKind: z.string(),
  message: z.string(),
})

export const MihomoErrorRecentResponseSchema = z.object({
  total: z.number().int().min(0),
  records: z.array(MihomoErrorRecentRecordSchema),
})
