import { z } from "@hono/zod-openapi"

export const SODA_QUALITIES = [
  "medium",
  "higher",
  "highest",
  "lossless",
] as const
export type SodaQuality = (typeof SODA_QUALITIES)[number]

export const SODA_QUALITY_LABELS: Record<SodaQuality, string> = {
  medium: "标准音质",
  higher: "较高音质",
  highest: "极高音质",
  lossless: "无损 FLAC",
}

export const MEDIA_EXPORT_JOB_KINDS = [
  "soda_scan",
  "soda_export",
  "douyin_scan",
  "douyin_export",
] as const
export type MediaExportJobKind = (typeof MEDIA_EXPORT_JOB_KINDS)[number]

export const MEDIA_EXPORT_JOB_STATUSES = [
  "running",
  "completed",
  "failed",
  "cancelled",
] as const
export type MediaExportJobStatus = (typeof MEDIA_EXPORT_JOB_STATUSES)[number]

export const MEDIA_EXPORT_ITEM_STATUSES = [
  "pending",
  "exported",
  "failed",
] as const
export type MediaExportItemStatus = (typeof MEDIA_EXPORT_ITEM_STATUSES)[number]

export const MediaExportSettingsSchema = z.object({
  deviceSerial: z.string(),
  sodaOutputDir: z.string().min(1),
  douyinOutputDir: z.string().min(1),
  douyinEgoProfileId: z.string().min(1),
  sodaQuality: z.enum(SODA_QUALITIES),
  autoMute: z.boolean(),
  restoreVolume: z.boolean(),
})

export const UpdateMediaExportSettingsBodySchema = z.object({
  deviceSerial: z.string().optional(),
  sodaOutputDir: z.string().trim().min(1).optional(),
  douyinOutputDir: z.string().trim().min(1).optional(),
  douyinEgoProfileId: z.string().trim().min(1).optional(),
  sodaQuality: z.enum(SODA_QUALITIES).optional(),
  autoMute: z.boolean().optional(),
  restoreVolume: z.boolean().optional(),
})

export const MediaExportDeviceSchema = z.object({
  serial: z.string(),
  state: z.string(),
  model: z.string(),
  product: z.string(),
  transport: z.enum(["usb", "tcp", "emulator", "unknown"]),
  rooted: z.boolean(),
  hasSoda: z.boolean(),
  hasDouyin: z.boolean(),
  mediaVolume: z.number().int().nullable(),
})

export const MediaExportMdnsDeviceSchema = z.object({
  serviceName: z.string(),
  serviceType: z.string(),
  address: z.string(),
})

export const MediaExportJobSchema = z.object({
  id: z.string(),
  kind: z.enum(MEDIA_EXPORT_JOB_KINDS),
  status: z.enum(MEDIA_EXPORT_JOB_STATUSES),
  deviceSerial: z.string().nullable(),
  progressCurrent: z.number().int(),
  progressTotal: z.number().int(),
  message: z.string(),
  logs: z.array(z.string()),
  hasScreenshot: z.boolean().default(false),
  startedAt: z.number(),
  finishedAt: z.number().nullable(),
})

export const MediaExportStatusSchema = z.object({
  adbAvailable: z.boolean(),
  ffmpegAvailable: z.boolean(),
  devices: z.array(MediaExportDeviceSchema),
  mdnsDevices: z.array(MediaExportMdnsDeviceSchema),
  settings: MediaExportSettingsSchema,
  activeJob: MediaExportJobSchema.nullable(),
  summary: z.object({
    sodaPlaylists: z.number().int(),
    sodaTracks: z.number().int(),
    sodaExported: z.number().int(),
    douyinItems: z.number().int(),
    douyinExported: z.number().int(),
  }),
})

export const MediaExportConnectBodySchema = z.object({
  address: z.string().trim().min(1),
})

export const MediaExportConnectResponseSchema = z.object({
  serial: z.string(),
  message: z.string(),
})

export const MediaExportSyncLocalResponseSchema = z.object({
  sodaMatched: z.number().int(),
  douyinMatched: z.number().int(),
  message: z.string(),
})

export const MediaExportSodaPlaylistSchema = z.object({
  name: z.string(),
  section: z.enum(["created", "collected"]),
  expectedCount: z.number().int(),
  scannedCount: z.number().int(),
  exportedCount: z.number().int(),
  updatedAt: z.number(),
})

export const MediaExportSodaPlaylistsResponseSchema = z.object({
  items: z.array(MediaExportSodaPlaylistSchema),
})

export const MediaExportSodaTrackSchema = z.object({
  id: z.string(),
  playlistName: z.string(),
  vid: z.string(),
  name: z.string(),
  artists: z.array(z.string()),
  album: z.string(),
  duration: z.number().nullable(),
  ptype: z.enum(["track", "video"]),
  hasUrl: z.boolean(),
  exportedPath: z.string().nullable(),
  exportedSize: z.number().int().nullable(),
  exportedQuality: z.string().nullable(),
  status: z.enum(MEDIA_EXPORT_ITEM_STATUSES),
  error: z.string().nullable(),
  updatedAt: z.number(),
})

export const MediaExportSodaTracksQuerySchema = z.object({
  playlistName: z.string().optional(),
  q: z.string().optional(),
})

export const MediaExportSodaTracksResponseSchema = z.object({
  items: z.array(MediaExportSodaTrackSchema),
})

export const MediaExportSodaScanBodySchema = z.object({
  deviceSerial: z.string().optional(),
})

export const MediaExportSodaExportBodySchema = z.object({
  deviceSerial: z.string().optional(),
  playlistNames: z.array(z.string().trim().min(1)).default([]),
  trackIds: z.array(z.string().trim().min(1)).default([]),
  quality: z.enum(SODA_QUALITIES).optional(),
  skipHarvestIfCached: z.boolean().optional(),
})

export const MediaExportDeleteSodaPlaylistsBodySchema = z.object({
  names: z.array(z.string().trim().min(1)).min(1),
  deleteFiles: z.boolean().optional(),
})

export const MediaExportDeleteSodaPlaylistsResponseSchema = z.object({
  deletedPlaylists: z.number().int(),
  deletedTracks: z.number().int(),
  deletedDirs: z.number().int(),
  message: z.string(),
})

export const MediaExportDouyinItemSchema = z.object({
  awemeId: z.string(),
  shareUrl: z.string(),
  author: z.string(),
  desc: z.string(),
  duration: z.number().nullable(),
  coverUrl: z.string().nullable(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  exportedPath: z.string().nullable(),
  exportedSize: z.number().int().nullable(),
  status: z.enum(MEDIA_EXPORT_ITEM_STATUSES),
  error: z.string().nullable(),
  position: z.number().int(),
  discoveredAt: z.number(),
  exportedAt: z.number().nullable(),
})

export const MediaExportDouyinItemsQuerySchema = z.object({
  status: z.enum(["all", ...MEDIA_EXPORT_ITEM_STATUSES]).optional(),
  q: z.string().optional(),
})

export const MediaExportDouyinItemsResponseSchema = z.object({
  items: z.array(MediaExportDouyinItemSchema),
})

export const MediaExportEgoProfileSchema = z.object({
  id: z.string(),
  name: z.string(),
  isDefault: z.boolean(),
})

export const MediaExportEgoSpaceSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  ownership: z.string(),
  profileId: z.string(),
  state: z.string(),
  tabTitles: z.array(z.string()),
})

export const MediaExportDouyinBrowserStatusSchema = z.object({
  available: z.boolean(),
  configuredProfileId: z.string(),
  spaceName: z.string(),
  profiles: z.array(MediaExportEgoProfileSchema),
  activeSpace: MediaExportEgoSpaceSchema.nullable(),
  error: z.string().nullable(),
})

export const MediaExportDouyinBrowserOpenResponseSchema = z.object({
  spaceName: z.string(),
  profileId: z.string(),
  url: z.string(),
  message: z.string(),
})

export const MediaExportDouyinBrowserCheckResponseSchema = z.object({
  loggedIn: z.boolean(),
  url: z.string(),
  nickname: z.string().nullable(),
  message: z.string(),
})

export const MediaExportCreateEgoProfileBodySchema = z.object({
  name: z.string().trim().min(1).max(40).default("Douyin"),
})

export const MediaExportCreateEgoProfileResponseSchema = z.object({
  profileId: z.string(),
  name: z.string(),
  spaceName: z.string(),
  message: z.string(),
})

export const MediaExportDouyinScanBodySchema = z.object({
  limit: z.number().int().min(0).max(500).default(20),
})

export const MediaExportDouyinAddLinksBodySchema = z.object({
  text: z.string().trim().min(1).max(20000),
})

export const MediaExportDouyinAddLinksResponseSchema = z.object({
  added: z.array(MediaExportDouyinItemSchema),
  failed: z.array(
    z.object({
      input: z.string(),
      reason: z.string(),
    })
  ),
})

export const MediaExportDouyinExportBodySchema = z.object({
  awemeIds: z.array(z.string().trim().min(1)).min(1),
  overwrite: z.boolean().optional(),
})

export const MediaExportDouyinItemParamsSchema = z.object({
  awemeId: z.string().regex(/^\d+$/, "无效的视频 ID"),
})

export const MediaExportDeleteDouyinQuerySchema = z.object({
  deleteFile: z.enum(["0", "1"]).optional(),
})

export const MediaExportJobIdParamsSchema = z.object({
  id: z.string().min(1).max(80),
})

export const MediaExportJobsResponseSchema = z.object({
  activeJob: MediaExportJobSchema.nullable(),
  items: z.array(MediaExportJobSchema),
})

export type MediaExportSettings = z.infer<typeof MediaExportSettingsSchema>
export type UpdateMediaExportSettingsBody = z.infer<
  typeof UpdateMediaExportSettingsBodySchema
>
export type MediaExportDevice = z.infer<typeof MediaExportDeviceSchema>
export type MediaExportMdnsDevice = z.infer<typeof MediaExportMdnsDeviceSchema>
export type MediaExportJob = z.infer<typeof MediaExportJobSchema>
export type MediaExportStatus = z.infer<typeof MediaExportStatusSchema>
export type MediaExportConnectBody = z.infer<
  typeof MediaExportConnectBodySchema
>
export type MediaExportConnectResponse = z.infer<
  typeof MediaExportConnectResponseSchema
>
export type MediaExportSyncLocalResponse = z.infer<
  typeof MediaExportSyncLocalResponseSchema
>
export type MediaExportSodaPlaylist = z.infer<
  typeof MediaExportSodaPlaylistSchema
>
export type MediaExportSodaPlaylistsResponse = z.infer<
  typeof MediaExportSodaPlaylistsResponseSchema
>
export type MediaExportSodaTrack = z.infer<typeof MediaExportSodaTrackSchema>
export type MediaExportSodaTracksQuery = z.infer<
  typeof MediaExportSodaTracksQuerySchema
>
export type MediaExportSodaTracksResponse = z.infer<
  typeof MediaExportSodaTracksResponseSchema
>
export type MediaExportSodaScanBody = z.infer<
  typeof MediaExportSodaScanBodySchema
>
export type MediaExportSodaExportBody = z.infer<
  typeof MediaExportSodaExportBodySchema
>
export type MediaExportDeleteSodaPlaylistsBody = z.infer<
  typeof MediaExportDeleteSodaPlaylistsBodySchema
>
export type MediaExportDeleteSodaPlaylistsResponse = z.infer<
  typeof MediaExportDeleteSodaPlaylistsResponseSchema
>
export type MediaExportDouyinItem = z.infer<typeof MediaExportDouyinItemSchema>
export type MediaExportDouyinItemsQuery = z.infer<
  typeof MediaExportDouyinItemsQuerySchema
>
export type MediaExportDouyinItemsResponse = z.infer<
  typeof MediaExportDouyinItemsResponseSchema
>
export type MediaExportEgoProfile = z.infer<typeof MediaExportEgoProfileSchema>
export type MediaExportEgoSpace = z.infer<typeof MediaExportEgoSpaceSchema>
export type MediaExportDouyinBrowserStatus = z.infer<
  typeof MediaExportDouyinBrowserStatusSchema
>
export type MediaExportDouyinBrowserOpenResponse = z.infer<
  typeof MediaExportDouyinBrowserOpenResponseSchema
>
export type MediaExportDouyinBrowserCheckResponse = z.infer<
  typeof MediaExportDouyinBrowserCheckResponseSchema
>
export type MediaExportCreateEgoProfileBody = z.infer<
  typeof MediaExportCreateEgoProfileBodySchema
>
export type MediaExportCreateEgoProfileResponse = z.infer<
  typeof MediaExportCreateEgoProfileResponseSchema
>
export type MediaExportDouyinScanBody = z.infer<
  typeof MediaExportDouyinScanBodySchema
>
export type MediaExportDouyinAddLinksBody = z.infer<
  typeof MediaExportDouyinAddLinksBodySchema
>
export type MediaExportDouyinAddLinksResponse = z.infer<
  typeof MediaExportDouyinAddLinksResponseSchema
>
export type MediaExportDouyinExportBody = z.infer<
  typeof MediaExportDouyinExportBodySchema
>
export type MediaExportJobsResponse = z.infer<
  typeof MediaExportJobsResponseSchema
>
