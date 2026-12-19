import { z } from "zod"

export const SelfInspectDatabaseTableSchema = z.object({
  name: z.string(),
  rowCount: z.number().int().nonnegative(),
})

export const SelfInspectDatabaseSchema = z.object({
  key: z.enum(["settings", "cache"]),
  label: z.string(),
  fileName: z.string(),
  exists: z.boolean(),
  sizeBytes: z.number().int().nonnegative(),
  walBytes: z.number().int().nonnegative(),
  shmBytes: z.number().int().nonnegative(),
  tableCount: z.number().int().nonnegative(),
  tables: z.array(SelfInspectDatabaseTableSchema),
})

export const SelfInspectDirectorySchema = z.object({
  key: z.string(),
  label: z.string(),
  exists: z.boolean(),
  fileCount: z.number().int().nonnegative(),
  totalBytes: z.number().int().nonnegative(),
})

export const SelfInspectRuntimeSchema = z.object({
  appVersion: z.string(),
  pid: z.number().int().positive(),
  nodeVersion: z.string(),
  platform: z.string(),
  arch: z.string(),
  hostname: z.string(),
  osUptimeSeconds: z.number().nonnegative(),
  processUptimeSeconds: z.number().nonnegative(),
  isRouterBundle: z.boolean(),
  nodeEnv: z.string(),
  rssBytes: z.number().int().nonnegative(),
  heapUsedBytes: z.number().int().nonnegative(),
  heapTotalBytes: z.number().int().nonnegative(),
  externalBytes: z.number().int().nonnegative(),
  arrayBuffersBytes: z.number().int().nonnegative(),
  activeHandles: z.number().int().nonnegative(),
  activeSockets: z.number().int().nonnegative(),
  logduckConfigured: z.boolean(),
  logduckPendingCount: z.number().int().nonnegative(),
})

export const SelfInspectOverviewSchema = z.object({
  collectedAt: z.number().int(),
  runtime: SelfInspectRuntimeSchema,
  databases: z.array(SelfInspectDatabaseSchema),
  directories: z.array(SelfInspectDirectorySchema),
  routes: z.object({
    total: z.number().int().nonnegative(),
    byMethod: z.array(
      z.object({
        method: z.string(),
        count: z.number().int().nonnegative(),
      })
    ),
    byDomain: z.array(
      z.object({
        domain: z.string(),
        count: z.number().int().nonnegative(),
      })
    ),
  }),
  features: z.object({
    total: z.number().int().nonnegative(),
    items: z.array(
      z.object({
        key: z.string(),
        label: z.string(),
      })
    ),
  }),
})

export const SelfInspectLogduckQuerySchema = z.object({
  hours: z.coerce
    .number()
    .int()
    .refine((value) => [1, 6, 24, 72, 168].includes(value))
    .default(24),
  level: z.enum(["all", "warn", "error"]).default("warn"),
})

export const SelfInspectLogduckInstanceSchema = z.object({
  instanceId: z.string(),
  state: z.string(),
  status: z.string(),
  version: z.string(),
  uptimeSec: z.number().nullable(),
  silentMs: z.number().nullable(),
  memMb: z.number().nullable(),
  activeHandles: z.number().nullable(),
  pendingLogs: z.number().nullable(),
  activeConns: z.number().nullable(),
})

export const SelfInspectLogduckEntrySchema = z.object({
  id: z.number().int(),
  timestamp: z.number().int(),
  version: z.string(),
  platform: z.string(),
  level: z.string(),
  tag: z.string(),
  durationMs: z.number().nullable(),
  message: z.string(),
})

export const SelfInspectLogduckStatSchema = z.object({
  tag: z.string(),
  message: z.string(),
  version: z.string(),
  count: z.number().int().nonnegative(),
  errorCount: z.number().int().nonnegative(),
  warnCount: z.number().int().nonnegative(),
  avgMs: z.number().nullable(),
  maxMs: z.number().nullable(),
})

export const SelfInspectLogduckSchema = z.object({
  configured: z.boolean(),
  reachable: z.boolean(),
  error: z.string().nullable(),
  fetchedAt: z.number().int(),
  hours: z.number().int(),
  overview: z
    .object({
      latestVersion: z.string(),
      instancesOnline: z.number().int().nonnegative(),
      errors1h: z.number().int().nonnegative(),
      errors24h: z.number().int().nonnegative(),
      latestVersionError24h: z.number().int().nonnegative(),
      warns24h: z.number().int().nonnegative(),
    })
    .nullable(),
  instances: z.array(SelfInspectLogduckInstanceSchema),
  slowOps: z.array(SelfInspectLogduckEntrySchema),
  hotOps: z.array(SelfInspectLogduckStatSchema),
  recentIssues: z.array(SelfInspectLogduckEntrySchema),
})
