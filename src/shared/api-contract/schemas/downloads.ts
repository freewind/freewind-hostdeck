import { z } from "zod"

export const DOWNLOAD_PLATFORMS = [
  "douyin",
  "bilibili",
  "youtube",
  "torrent",
  "magnet",
  "direct",
  "other",
] as const

export const DOWNLOAD_GROUP_KINDS = [
  "profile",
  "playlist",
  "channel",
  "collection",
  "album",
  "folder",
] as const

export const DOWNLOAD_RESOURCE_KINDS = [
  "video",
  "audio",
  "image",
  "gallery",
  "torrent",
  "magnet",
  "file",
] as const

export const DOWNLOAD_RESOURCE_STATUSES = [
  "indexed",
  "queued",
  "downloading",
  "downloaded",
  "failed",
  "paused",
] as const

export const DOWNLOAD_TASK_STATUSES = [
  "queued",
  "running",
  "completed",
  "failed",
  "cancelled",
] as const

export const DOWNLOAD_TASK_KINDS = [
  "index_group",
  "download_resource",
  "import_douyin_manifest",
  "sync_douyin_group",
] as const

export const DownloadPlatformSchema = z.enum(DOWNLOAD_PLATFORMS)
export const DownloadGroupKindSchema = z.enum(DOWNLOAD_GROUP_KINDS)
export const DownloadResourceKindSchema = z.enum(DOWNLOAD_RESOURCE_KINDS)
export const DownloadResourceStatusSchema = z.enum(DOWNLOAD_RESOURCE_STATUSES)
export const DownloadTaskStatusSchema = z.enum(DOWNLOAD_TASK_STATUSES)
export const DownloadTaskKindSchema = z.enum(DOWNLOAD_TASK_KINDS)

export const TorrentFileEntrySchema = z.object({
  path: z.string(),
  size: z.number(),
})

export const DownloadGroupSchema = z.object({
  id: z.string(),
  name: z.string(),
  platform: DownloadPlatformSchema,
  kind: DownloadGroupKindSchema,
  url: z.string().nullable(),
  description: z.string(),
  saveSubdir: z.string(),
  tags: z.array(z.string()),
  lastSyncedAt: z.string().nullable(),
  syncStatus: z.enum(["idle", "syncing", "ok", "error"]),
  syncError: z.string().nullable(),
  itemCount: z.number(),
  downloadedCount: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const DownloadGroupListResponseSchema = z.object({
  groups: z.array(DownloadGroupSchema),
})

export const CreateDownloadGroupBodySchema = z.object({
  name: z.string().min(1),
  platform: DownloadPlatformSchema.optional(),
  kind: DownloadGroupKindSchema.optional(),
  url: z.string().nullable().optional(),
  description: z.string().optional(),
  saveSubdir: z.string().optional(),
  tags: z.array(z.string()).optional(),
})

export const UpdateDownloadGroupBodySchema = z.object({
  name: z.string().min(1).optional(),
  platform: DownloadPlatformSchema.optional(),
  kind: DownloadGroupKindSchema.optional(),
  url: z.string().nullable().optional(),
  description: z.string().optional(),
  saveSubdir: z.string().optional(),
  tags: z.array(z.string()).optional(),
})

export const DownloadResourceSchema = z.object({
  id: z.string(),
  groupId: z.string().nullable(),
  groupName: z.string().nullable(),
  platform: DownloadPlatformSchema,
  kind: DownloadResourceKindSchema,
  externalId: z.string().nullable(),
  title: z.string(),
  author: z.string(),
  url: z.string(),
  thumbnailUrl: z.string().nullable(),
  description: z.string(),
  durationSec: z.number().nullable(),
  sizeBytes: z.number().nullable(),
  publishedAt: z.string().nullable(),
  status: DownloadResourceStatusSchema,
  localPath: z.string().nullable(),
  infoHash: z.string().nullable(),
  magnetUri: z.string().nullable(),
  hasTorrentFile: z.boolean(),
  torrentFiles: z.array(TorrentFileEntrySchema),
  trackers: z.array(z.string()),
  tags: z.array(z.string()),
  notes: z.string(),
  downloadedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const DownloadResourceListQuerySchema = z.object({
  q: z.string().optional(),
  platform: z.enum([...DOWNLOAD_PLATFORMS, "all"]).optional(),
  status: z.enum([...DOWNLOAD_RESOURCE_STATUSES, "all"]).optional(),
  groupId: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
  offset: z.coerce.number().int().min(0).optional(),
})

export const DownloadResourceListResponseSchema = z.object({
  items: z.array(DownloadResourceSchema),
  total: z.number(),
})

export const AddDownloadResourcesBodySchema = z.object({
  urls: z.array(z.string().min(1)).min(1),
  groupId: z.string().nullable().optional(),
  tags: z.array(z.string()).optional(),
  notes: z.string().optional(),
  autoDownload: z.boolean().optional(),
  probeMetadata: z.boolean().optional(),
})

export const UpdateDownloadResourceBodySchema = z.object({
  title: z.string().min(1).optional(),
  author: z.string().optional(),
  groupId: z.string().nullable().optional(),
  tags: z.array(z.string()).optional(),
  notes: z.string().optional(),
  status: DownloadResourceStatusSchema.optional(),
})

export const DeleteDownloadResourceQuerySchema = z.object({
  deleteFile: z.string().optional(),
})

export const DeleteDownloadResourceResponseSchema = z.object({
  message: z.string(),
  deletedFile: z.boolean(),
})

export const DownloadTaskSchema = z.object({
  id: z.string(),
  kind: DownloadTaskKindSchema,
  targetType: z.enum(["group", "resource"]),
  targetId: z.string(),
  title: z.string(),
  platform: DownloadPlatformSchema,
  engine: z.string(),
  status: DownloadTaskStatusSchema,
  progress: z.number().nullable(),
  speedText: z.string(),
  etaText: z.string(),
  downloadedBytes: z.number().nullable(),
  totalBytes: z.number().nullable(),
  outputPath: z.string().nullable(),
  error: z.string().nullable(),
  logTail: z.string(),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  updatedAt: z.string(),
})

export const AddDownloadResourcesResponseSchema = z.object({
  created: z.array(DownloadResourceSchema),
  skipped: z.array(z.object({ url: z.string(), reason: z.string() })),
  tasks: z.array(DownloadTaskSchema),
})

export const UploadTorrentsResponseSchema = z.object({
  created: z.array(DownloadResourceSchema),
  duplicates: z.array(DownloadResourceSchema),
  failed: z.array(z.object({ name: z.string(), reason: z.string() })),
})

export const DownloadTaskListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(500).optional(),
})

export const DownloadTaskListResponseSchema = z.object({
  tasks: z.array(DownloadTaskSchema),
})

export const ClearFinishedDownloadTasksResponseSchema = z.object({
  message: z.string(),
  count: z.number(),
})

export const DownloadEngineInfoSchema = z.object({
  id: z.string(),
  name: z.string(),
  available: z.boolean(),
  path: z.string().nullable(),
  version: z.string().nullable(),
  note: z.string(),
  installHint: z.string().nullable(),
})

export const DownloadEngineListResponseSchema = z.object({
  engines: z.array(DownloadEngineInfoSchema),
})

export const DownloadSettingsSchema = z.object({
  downloadDir: z.string(),
  ytdlpExtraArgs: z.string(),
  douyinDownloaderDir: z.string(),
  douyinManifestPath: z.string(),
  maxConcurrentDownloads: z.number().int().min(1).max(8),
  autoProbeDirectLinks: z.boolean(),
})

export const UpdateDownloadSettingsBodySchema = DownloadSettingsSchema.partial()

export const DownloadOverviewResponseSchema = z.object({
  totalGroups: z.number(),
  totalResources: z.number(),
  indexedOnlyResources: z.number(),
  downloadedResources: z.number(),
  btMagnetResources: z.number(),
  activeTasks: z.number(),
  failedTasks: z.number(),
  totalIndexedBytes: z.number(),
  downloadedBytesOnRecord: z.number(),
  byPlatform: z.array(
    z.object({
      platform: DownloadPlatformSchema,
      count: z.number(),
      downloaded: z.number(),
    })
  ),
  recentTasks: z.array(DownloadTaskSchema),
  recentResources: z.array(DownloadResourceSchema),
  engines: z.array(DownloadEngineInfoSchema),
})

export const ImportDouyinManifestBodySchema = z.object({
  groupId: z.string().nullable().optional(),
})

export const ImportDouyinManifestResponseSchema = z.object({
  manifestPath: z.string(),
  inserted: z.number(),
  updated: z.number(),
  skipped: z.number(),
})

export const DownloadIdParamsSchema = z.object({
  id: z.string().min(1),
})

export const DownloadsSyncGroupSchema = z.object({
  id: z.string(),
  name: z.string(),
  platform: DownloadPlatformSchema,
  kind: DownloadGroupKindSchema,
  url: z.string().nullable(),
  description: z.string(),
  saveSubdir: z.string(),
  tags: z.array(z.string()),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const DownloadsSyncResourceSchema = z.object({
  id: z.string(),
  groupId: z.string().nullable(),
  platform: DownloadPlatformSchema,
  kind: DownloadResourceKindSchema,
  externalId: z.string().nullable(),
  title: z.string(),
  author: z.string(),
  url: z.string(),
  thumbnailUrl: z.string().nullable(),
  description: z.string(),
  durationSec: z.number().nullable(),
  sizeBytes: z.number().nullable(),
  publishedAt: z.string().nullable(),
  infoHash: z.string().nullable(),
  magnetUri: z.string().nullable(),
  torrentBase64: z.string().nullable(),
  torrentFiles: z.array(TorrentFileEntrySchema),
  trackers: z.array(z.string()),
  tags: z.array(z.string()),
  notes: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const DownloadsSyncSnapshotSchema = z.object({
  digest: z.string(),
  updatedAt: z.number().int().nonnegative(),
  groups: z.array(DownloadsSyncGroupSchema),
  resources: z.array(DownloadsSyncResourceSchema),
})

export const PutDownloadsSyncBodySchema = z.object({
  snapshot: DownloadsSyncSnapshotSchema,
  expectedDigest: z.string(),
})

export const PutDownloadsSyncResponseSchema = z.object({
  applied: z.boolean(),
  previousDigest: z.string(),
  digest: z.string(),
  groupCount: z.number().int().nonnegative(),
  resourceCount: z.number().int().nonnegative(),
})

export type DownloadsSyncGroup = z.infer<typeof DownloadsSyncGroupSchema>
export type DownloadsSyncResource = z.infer<typeof DownloadsSyncResourceSchema>
export type DownloadsSyncSnapshot = z.infer<typeof DownloadsSyncSnapshotSchema>
export type PutDownloadsSyncResponse = z.infer<
  typeof PutDownloadsSyncResponseSchema
>

export type DownloadPlatform = z.infer<typeof DownloadPlatformSchema>
export type DownloadGroupKind = z.infer<typeof DownloadGroupKindSchema>
export type DownloadResourceKind = z.infer<typeof DownloadResourceKindSchema>
export type DownloadResourceStatus = z.infer<
  typeof DownloadResourceStatusSchema
>
export type DownloadTaskStatus = z.infer<typeof DownloadTaskStatusSchema>
export type DownloadTaskKind = z.infer<typeof DownloadTaskKindSchema>
export type TorrentFileEntry = z.infer<typeof TorrentFileEntrySchema>
export type DownloadGroup = z.infer<typeof DownloadGroupSchema>
export type CreateDownloadGroupBody = z.input<
  typeof CreateDownloadGroupBodySchema
>
export type UpdateDownloadGroupBody = z.input<
  typeof UpdateDownloadGroupBodySchema
>
export type DownloadResource = z.infer<typeof DownloadResourceSchema>
export type DownloadResourceListQuery = z.input<
  typeof DownloadResourceListQuerySchema
>
export type AddDownloadResourcesBody = z.input<
  typeof AddDownloadResourcesBodySchema
>
export type AddDownloadResourcesResponse = z.infer<
  typeof AddDownloadResourcesResponseSchema
>
export type UploadTorrentsResponse = z.infer<
  typeof UploadTorrentsResponseSchema
>
export type UpdateDownloadResourceBody = z.input<
  typeof UpdateDownloadResourceBodySchema
>
export type DownloadTask = z.infer<typeof DownloadTaskSchema>
export type DownloadEngineInfo = z.infer<typeof DownloadEngineInfoSchema>
export type DownloadSettings = z.infer<typeof DownloadSettingsSchema>
export type UpdateDownloadSettingsBody = z.input<
  typeof UpdateDownloadSettingsBodySchema
>
export type DownloadOverviewResponse = z.infer<
  typeof DownloadOverviewResponseSchema
>
export type ImportDouyinManifestResponse = z.infer<
  typeof ImportDouyinManifestResponseSchema
>
