import { z } from "@hono/zod-openapi"

export const URLCAP_CERT_FORMATS = ["cer", "pem", "p12"] as const
export type UrlcapCertFormat = (typeof URLCAP_CERT_FORMATS)[number]

export const URLCAP_EXPORT_FORMATS = ["txt", "csv", "json"] as const
export type UrlcapExportFormat = (typeof URLCAP_EXPORT_FORMATS)[number]

export const URLCAP_MEDIA_KINDS = [
  "html",
  "video",
  "hls",
  "audio",
  "image",
  "json",
  "document",
  "other",
] as const
export type UrlcapMediaKind = (typeof URLCAP_MEDIA_KINDS)[number]

export const UrlcapMetaSchema = z.record(z.string(), z.unknown())

export const UrlcapAutoDownloadRuleSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().max(80),
  enabled: z.boolean(),
  urlRegex: z.string().max(500),
  contentTypeRegex: z.string().max(200),
})

export const UrlcapConfigSchema = z.object({
  clients: z.array(z.string()),
  ports: z.array(z.number().int().min(1).max(65535)),
  ignoreHosts: z.array(z.string()),
  excludeExtensions: z.array(z.string()),
  retentionDays: z.number().int().min(1).max(365),
  autoDownloadRules: z.array(UrlcapAutoDownloadRuleSchema),
  blockQuic: z.boolean(),
  downloadDir: z.string(),
  maxDownloadMb: z.number().int().min(1).max(2048),
})

export const UpdateUrlcapConfigBodySchema = z.object({
  clients: z.array(z.string()).optional(),
  ports: z.array(z.number().int().min(1).max(65535)).optional(),
  ignoreHosts: z.array(z.string()).optional(),
  excludeExtensions: z.array(z.string()).optional(),
  retentionDays: z.number().int().min(1).max(365).optional(),
  autoDownloadRules: z.array(UrlcapAutoDownloadRuleSchema).optional(),
  blockQuic: z.boolean().optional(),
  maxDownloadMb: z.number().int().min(1).max(2048).optional(),
})

export const UrlcapUpdateConfigResponseSchema = z.object({
  config: UrlcapConfigSchema,
  nftResult: z.string(),
})

export const UrlcapNeighborSchema = z.object({
  ip: z.string(),
  name: z.string(),
  online: z.boolean(),
  routingViaRouter: z.boolean(),
  activeConnections: z.number().int(),
  topHosts: z.array(z.string()),
  capturedCount: z.number().int(),
  enabled: z.boolean(),
  fromHosts: z.boolean(),
})

export const UrlcapStatusSchema = z.object({
  mitmService: z.string(),
  nftTable: z.string(),
  certExists: z.boolean(),
  certDetails: z.string().nullable(),
  dbSize: z.number().int(),
  downloadCount: z.number().int(),
  downloadSize: z.number().int(),
  neighbors: z.array(UrlcapNeighborSchema),
})

export const UrlcapUrlItemSchema = z.object({
  id: z.number().int(),
  ts: z.number(),
  clientIp: z.string(),
  method: z.string(),
  scheme: z.string(),
  host: z.string(),
  port: z.number().int(),
  path: z.string(),
  url: z.string(),
  status: z.number().int().nullable(),
  contentType: z.string(),
  contentLength: z.number().int(),
  durationMs: z.number().int(),
  hits: z.number().int(),
  ruleId: z.string().nullable(),
  downloadedFile: z.string().nullable(),
  title: z.string().nullable(),
  mediaKind: z.string().nullable(),
  meta: UrlcapMetaSchema.nullable(),
  hasAuth: z.boolean(),
  hasCookie: z.boolean(),
  httpVersion: z.string().nullable(),
  pageUrl: z.string().nullable(),
  pageTitle: z.string().nullable(),
})

export const UrlcapUrlDetailSchema = UrlcapUrlItemSchema.extend({
  referer: z.string(),
  userAgent: z.string(),
  reqHeaders: z.record(z.string(), z.string()),
  respHeaders: z.record(z.string(), z.string()),
})

export const UrlcapUrlIdParamsSchema = z.object({
  id: z.string().regex(/^\d+$/, "无效的记录 ID"),
})

export const UrlcapUrlsQuerySchema = z.object({
  q: z.string().optional(),
  host: z.string().optional(),
  clientIp: z.string().optional(),
  method: z.string().optional(),
  status: z.string().optional(),
  contentType: z.string().optional(),
  mediaKind: z.string().optional(),
  hours: z.string().optional(),
  dedupe: z.enum(["0", "1"]).optional(),
  limit: z.string().optional(),
  offset: z.string().optional(),
})

export const UrlcapUrlsResponseSchema = z.object({
  total: z.number().int(),
  items: z.array(UrlcapUrlItemSchema),
  limit: z.number().int(),
  offset: z.number().int(),
})

export const UrlcapStatsQuerySchema = z.object({
  hours: z.string().optional(),
  clientIp: z.string().optional(),
})

export const UrlcapStatsResponseSchema = z.object({
  summary: z.object({
    total: z.number().int(),
    uniqueUrls: z.number().int(),
    uniqueHosts: z.number().int(),
    totalBytes: z.number().int(),
    autoDownloaded: z.number().int(),
  }),
  topHosts: z.array(
    z.object({
      host: z.string(),
      cnt: z.number().int(),
      bytes: z.number().int(),
    })
  ),
  topTypes: z.array(
    z.object({
      contentType: z.string(),
      cnt: z.number().int(),
      bytes: z.number().int(),
    })
  ),
  clients: z.array(
    z.object({
      clientIp: z.string(),
      cnt: z.number().int(),
      lastTs: z.number(),
    })
  ),
  hourly: z.array(
    z.object({
      hour: z.string(),
      cnt: z.number().int(),
    })
  ),
})

export const UrlcapDownloadUrlBodySchema = z.object({
  id: z.number().int().positive().optional(),
  url: z.string().trim().optional(),
  useAuthHeaders: z.boolean().optional(),
})

export const UrlcapDownloadUrlResponseSchema = z.object({
  file: z.string(),
  size: z.number().int(),
})

export const UrlcapClearUrlsBodySchema = z.object({
  beforeDays: z.number().positive().optional(),
})

export const UrlcapClearUrlsResponseSchema = z.object({
  deleted: z.number().int(),
})

export const UrlcapDownloadedFileSchema = z.object({
  path: z.string(),
  name: z.string(),
  size: z.number().int(),
  mtime: z.number(),
})

export const UrlcapDownloadsListResponseSchema = z.object({
  items: z.array(UrlcapDownloadedFileSchema),
})

export const UrlcapDeleteDownloadQuerySchema = z.object({
  path: z.string().min(1),
})

export type UrlcapAutoDownloadRule = z.infer<
  typeof UrlcapAutoDownloadRuleSchema
>
export type UrlcapConfig = z.infer<typeof UrlcapConfigSchema>
export type UpdateUrlcapConfigBody = z.infer<
  typeof UpdateUrlcapConfigBodySchema
>
export type UrlcapUpdateConfigResponse = z.infer<
  typeof UrlcapUpdateConfigResponseSchema
>
export type UrlcapNeighbor = z.infer<typeof UrlcapNeighborSchema>
export type UrlcapStatus = z.infer<typeof UrlcapStatusSchema>
export type UrlcapUrlItem = z.infer<typeof UrlcapUrlItemSchema>
export type UrlcapUrlDetail = z.infer<typeof UrlcapUrlDetailSchema>
export type UrlcapUrlsQuery = z.infer<typeof UrlcapUrlsQuerySchema>
export type UrlcapUrlsResponse = z.infer<typeof UrlcapUrlsResponseSchema>
export type UrlcapStatsQuery = z.infer<typeof UrlcapStatsQuerySchema>
export type UrlcapStatsResponse = z.infer<typeof UrlcapStatsResponseSchema>
export type UrlcapDownloadUrlBody = z.infer<typeof UrlcapDownloadUrlBodySchema>
export type UrlcapDownloadUrlResponse = z.infer<
  typeof UrlcapDownloadUrlResponseSchema
>
export type UrlcapClearUrlsBody = z.infer<typeof UrlcapClearUrlsBodySchema>
export type UrlcapClearUrlsResponse = z.infer<
  typeof UrlcapClearUrlsResponseSchema
>
export type UrlcapDownloadedFile = z.infer<typeof UrlcapDownloadedFileSchema>
export type UrlcapDownloadsListResponse = z.infer<
  typeof UrlcapDownloadsListResponseSchema
>
