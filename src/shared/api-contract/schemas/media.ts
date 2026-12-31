import { MEDIA_KINDS } from "@shared/media"
import { z } from "zod"
import { booleanQuery } from "../openapi"

export const DEFAULT_MEDIA_THUMB_SIZE = 320
export const MIN_MEDIA_THUMB_SIZE = 64
export const MAX_MEDIA_THUMB_SIZE = 1600

export const MediaThumbCacheStatsSchema = z.object({
  dir: z.string(),
  fileCount: z.number().int().min(0),
  totalBytes: z.number().int().min(0),
})

export const MediaSettingsResponseSchema = z.object({
  thumbSize: z
    .number()
    .int()
    .min(MIN_MEDIA_THUMB_SIZE)
    .max(MAX_MEDIA_THUMB_SIZE),
  thumbCacheEnabled: z.boolean(),
  sampleCacheEnabled: z.boolean(),
  thumbCache: MediaThumbCacheStatsSchema,
})

export const UpdateMediaSettingsBodySchema = z.object({
  thumbSize: z
    .number()
    .int()
    .min(MIN_MEDIA_THUMB_SIZE)
    .max(MAX_MEDIA_THUMB_SIZE)
    .optional(),
  thumbCacheEnabled: z.boolean().optional(),
  sampleCacheEnabled: z.boolean().optional(),
})

export const ClearMediaThumbsResponseSchema = z.object({
  deletedCount: z.number().int().min(0),
  freedBytes: z.number().int().min(0),
  message: z.string(),
})

export const MediaThumbFileNameParamsSchema = z.object({
  fileName: z.string().trim().min(1),
})

export const MediaThumbCacheItemSchema = z.object({
  name: z.string(),
  kind: z.enum(["photos", "videos", "other"]),
  edge: z.number().int().nullable(),
  size: z.number().int().min(0),
  mtimeMs: z.number(),
})

export const MediaThumbPrewarmStatusSchema = z.object({
  running: z.boolean(),
  thumbSize: z
    .number()
    .int()
    .min(MIN_MEDIA_THUMB_SIZE)
    .max(MAX_MEDIA_THUMB_SIZE),
  total: z.number().int().min(0),
  done: z.number().int().min(0),
  generated: z.number().int().min(0),
  skipped: z.number().int().min(0),
  failed: z.number().int().min(0),
})

export const MediaThumbCacheListResponseSchema = z.object({
  dir: z.string(),
  fileCount: z.number().int().min(0),
  totalBytes: z.number().int().min(0),
  items: z.array(MediaThumbCacheItemSchema),
  prewarm: MediaThumbPrewarmStatusSchema,
})

export const MediaKindSchema = z.enum(MEDIA_KINDS)

export const MediaFolderPathParamsSchema = z.object({
  folderId: z.string().trim().min(1),
})

export const MediaItemPathParamsSchema = z.object({
  itemId: z.string().trim().min(1),
})

export const MediaFolderSchema = z.object({
  id: z.string(),
  path: z.string(),
  label: z.string(),
  createdAt: z.number(),
})

export const MediaFolderCountsSchema = z.object({
  videos: z.number().int(),
  photos: z.number().int(),
  audio: z.number().int(),
})

export const MediaFolderSummarySchema = MediaFolderSchema.extend({
  counts: MediaFolderCountsSchema,
  totalSize: z.number(),
})

export const MediaFoldersResponseSchema = z.object({
  folders: z.array(MediaFolderSummarySchema),
  lastScannedAt: z.number().nullable(),
})

export const MediaCapabilitiesResponseSchema = z.object({
  apiVersion: z.number().int(),
  hostName: z.string(),
  fsIndexReady: z.boolean(),
  lastScannedAt: z.number().nullable(),
  folderCount: z.number().int(),
  capabilities: z.object({
    rangeStream: z.boolean(),
    thumbResize: z.boolean(),
    ffprobe: z.boolean(),
  }),
})

export const MediaItemSchema = z.object({
  id: z.string(),
  kind: MediaKindSchema,
  folderId: z.string(),
  path: z.string(),
  dirPath: z.string(),
  name: z.string(),
  ext: z.string(),
  size: z.number(),
  mtimeMs: z.number(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  durationSec: z.number().nullable(),
  streamPath: z.string(),
  thumbPath: z.string(),
  favorite: z.boolean().default(false),
  trashed: z.boolean().default(false),
  attrs: z.record(z.string(), z.unknown()).optional(),
})

export const MediaDirectoriesQuerySchema = z.object({
  folderId: z.string().trim().min(1).optional(),
  parentPath: z.string().trim().min(1).optional(),
  kind: z.enum(["all", ...MEDIA_KINDS]).default("all"),
  flat: booleanQuery(false),
})

export const MediaDirectoryItemSchema = z.object({
  path: z.string(),
  parentPath: z.string().nullable(),
  folderId: z.string(),
  name: z.string(),
  directCount: z.number().int(),
  totalCount: z.number().int(),
  totalSize: z.number(),
  coverItemId: z.string().nullable(),
})

export const MediaDirectoriesResponseSchema = z.object({
  indexedAt: z.number().nullable(),
  directories: z.array(MediaDirectoryItemSchema),
})

export const MediaItemsSortBySchema = z.enum([
  "mtime",
  "name",
  "size",
  "duration",
  "random",
])

export const MediaItemsSortOrderSchema = z.enum(["asc", "desc"])

/** 轻量列表条目：只带排序、分组与缩略图所需基础字段，不查 media_meta 与收藏表之外的本地库。 */
export const MediaBasicItemSchema = MediaItemSchema.pick({
  id: true,
  kind: true,
  folderId: true,
  path: true,
  dirPath: true,
  name: true,
  ext: true,
  size: true,
  mtimeMs: true,
  streamPath: true,
  thumbPath: true,
  favorite: true,
  trashed: true,
})

export const MediaItemsBasicBodySchema = z.object({
  kinds: z.array(MediaKindSchema).min(1).optional(),
  folderIds: z.array(z.string().trim().min(1)).optional(),
  dirs: z.array(z.string().trim().min(1)).optional(),
  recursive: z.boolean().default(true),
  keyword: z.string().trim().optional(),
  favoriteOnly: z.boolean().optional(),
  excludeFavorites: z.boolean().optional(),
})

export const MediaItemsBasicResponseSchema = z.object({
  items: z.array(MediaBasicItemSchema),
  total: z.number().int(),
  lastScannedAt: z.number().nullable(),
})

/** 批量取条目详情（宽高、时长、收藏），一次请求按路径批量查本地 SQLite。 */
export const MediaItemsBatchBodySchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().trim().min(1),
        size: z.number(),
        mtimeMs: z.number(),
      })
    )
    .min(1)
    .max(500),
})

export const MediaItemDetailsSchema = z.object({
  id: z.string(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  durationSec: z.number().nullable(),
})

export const MediaItemsBatchResponseSchema = z.object({
  items: z.array(MediaItemDetailsSchema),
})

export const MediaItemDetailQuerySchema = z.object({
  probe: booleanQuery(false),
})

export const MediaProbeInfoSchema = z.object({
  videoCodec: z.string().nullable(),
  audioCodec: z.string().nullable(),
  container: z.string().nullable(),
  bitrate: z.number().nullable(),
  fps: z.number().nullable(),
  hasAudio: z.boolean(),
})

export const MediaItemDetailResponseSchema = z.object({
  item: MediaItemSchema,
  probe: MediaProbeInfoSchema.nullable(),
})

export const MediaLibraryResponseSchema = z.object({
  folders: z.array(MediaFolderSchema),
  items: z.array(MediaItemSchema),
  lastScannedAt: z.number().nullable(),
})

export const MediaTrashResponseSchema = z.object({
  items: z.array(MediaItemSchema),
  lastScannedAt: z.number().nullable(),
})

export const AddMediaFolderBodySchema = z.object({
  path: z.string().trim().min(1, "请输入目录路径"),
  label: z.string().trim().max(64).optional(),
})

export const MediaScanBodySchema = z.object({
  /** 可选：仅更新指定目录（须位于已配置媒体目录内）的索引与媒体数据。 */
  dirPath: z.string().trim().min(1).optional(),
  /** 可选：强制重新探测音视频元信息并回写 freewind-fs-index 自定义属性。 */
  forceProbe: z.boolean().optional(),
})

export const MediaScanCountsSchema = z.object({
  photos: z.number().int(),
  videos: z.number().int(),
  music: z.number().int(),
})

export const MediaScanResponseSchema = z.object({
  scannedCount: z.number().int(),
  folderCount: z.number().int(),
  counts: MediaScanCountsSchema,
  scannedAt: z.number(),
  items: z.array(MediaItemSchema),
})

export const SetMediaFavoritesBodySchema = z.object({
  ids: z.array(z.string().trim().min(1)).min(1),
  favorite: z.boolean(),
})

export const SetMediaFavoritesResponseSchema = z.object({
  updatedIds: z.array(z.string()),
  favorite: z.boolean(),
})

export const SetMediaTrashedBodySchema = z.object({
  ids: z.array(z.string().trim().min(1)).min(1),
  trashed: z.boolean(),
})

export const SetMediaTrashedResponseSchema = z.object({
  updatedIds: z.array(z.string()),
  trashed: z.boolean(),
})

export const DeleteMediaItemsBodySchema = z.object({
  ids: z.array(z.string().trim().min(1)).min(1),
  /** 默认 false（打上「回收」标记）；仅显式传 true 时从磁盘永久删除。 */
  permanent: z.boolean().default(false),
})

export const DeleteMediaItemsResponseSchema = z.object({
  deletedIds: z.array(z.string()),
  failed: z.array(
    z.object({
      id: z.string(),
      reason: z.string(),
    })
  ),
  message: z.string(),
})

export const DeleteMediaDirectoryBodySchema = z.object({
  dirPath: z.string().trim().min(1, "缺少目录路径"),
  /** 默认 false（为目录下媒体打上「回收」标记）；仅显式传 true 时从磁盘永久删除。 */
  permanent: z.boolean().default(false),
})

export const DeleteMediaDirectoryResponseSchema = z.object({
  deletedDirPath: z.string(),
  removedItemCount: z.number().int(),
  message: z.string(),
})

export const MediaDiscoverDirSchema = z.object({
  path: z.string(),
  parentPath: z.string().nullable(),
  name: z.string(),
  directCount: z.number().int(),
  totalCount: z.number().int(),
  directSize: z.number(),
  totalSize: z.number(),
  alreadyAdded: z.boolean(),
})

export const MediaDiscoverResponseSchema = z.object({
  rootPath: z.string(),
  totalFiles: z.number().int(),
  totalDirs: z.number().int(),
  truncated: z.boolean(),
  indexedAt: z.number().nullable(),
  dirs: z.array(MediaDiscoverDirSchema),
})

export const MediaVideoSamplesBodySchema = z.object({
  /** 可选目录路径；省略时递归处理全部已配置媒体库目录。 */
  dirPath: z.string().trim().min(1, "缺少目录路径").optional(),
  /** 每个视频生成的等分点样图张数（1~100，默认 12）。 */
  count: z.number().int().min(1).max(100).default(12),
  /** 可选最大宽度（像素，不放大；留空保持原视频显示分辨率）。 */
  maxWidth: z.number().int().min(64).max(7680).nullable().optional(),
  /** 单个视频截帧并发数（1~16，默认 4）。 */
  jobs: z.number().int().min(1).max(16).default(4),
  /** 目标样图已存在时是否覆盖（默认跳过已有非空图片）。 */
  overwrite: z.boolean().default(false),
})

export const MediaVideoSamplesErrorItemSchema = z.object({
  videoPath: z.string(),
  message: z.string(),
})

export const MediaVideoSamplesResultSchema = z.object({
  dirPath: z.string(),
  totalVideos: z.number().int().min(0),
  okVideos: z.number().int().min(0),
  failVideos: z.number().int().min(0),
  createdImages: z.number().int().min(0),
  skippedImages: z.number().int().min(0),
  failedImages: z.number().int().min(0),
  errors: z.array(MediaVideoSamplesErrorItemSchema),
  message: z.string(),
})

export const MediaSampleFingerprintParamsSchema = z.object({
  fingerprint: z.string().regex(/^[0-9a-f]{24}$/, "非法视频指纹"),
})

export const MediaSampleGroupSchema = z.object({
  fingerprint: z.string(),
  videoPath: z.string(),
  videoName: z.string(),
  size: z.number().int().min(0),
  mtimeMs: z.number(),
  count: z.number().int().min(0),
  totalBytes: z.number().int().min(0),
  files: z.array(z.string()),
  updatedAt: z.number(),
  orphan: z.boolean(),
})

export const MediaSamplesListResponseSchema = z.object({
  dir: z.string(),
  groupCount: z.number().int().min(0),
  orphanCount: z.number().int().min(0),
  fileCount: z.number().int().min(0),
  totalBytes: z.number().int().min(0),
  items: z.array(MediaSampleGroupSchema),
})

export const MediaSamplesMapItemSchema = z.object({
  videoPath: z.string(),
  fingerprint: z.string(),
  files: z.array(z.string()),
})

export const MediaSamplesMapResponseSchema = z.object({
  items: z.array(MediaSamplesMapItemSchema),
})

export const MediaSamplesRelinkResponseSchema = z.object({
  checkedOrphans: z.number().int().min(0),
  candidateVideos: z.number().int().min(0),
  relinkedCount: z.number().int().min(0),
  remainingOrphans: z.number().int().min(0),
  message: z.string(),
})

export const MediaSamplesDeleteResponseSchema = z.object({
  deletedGroups: z.number().int().min(0),
  deletedFiles: z.number().int().min(0),
  freedBytes: z.number().int().min(0),
  message: z.string(),
})

export const MediaDedupRootSourceSchema = z.enum([
  "media",
  "file_sync_source",
  "file_sync_target",
])

export const MediaDedupRootSchema = z.object({
  id: z.string(),
  path: z.string(),
  label: z.string(),
  source: MediaDedupRootSourceSchema,
  spaceName: z.string().nullable(),
  exists: z.boolean(),
})

export const MediaDedupRootsResponseSchema = z.object({
  items: z.array(MediaDedupRootSchema),
})

export const MediaDedupMatchKindSchema = z.enum([
  "exact",
  "visual_high",
  "visual_medium",
])

export const MediaDedupScanBodySchema = z.object({
  roots: z.array(z.string().trim().min(1)).min(1, "请至少选择一个扫描目录"),
  primaryRoots: z.array(z.string().trim().min(1)).default([]),
  includePhotos: z.boolean().default(true),
  includeVideos: z.boolean().default(true),
  enableExact: z.boolean().default(true),
  enableVisual: z.boolean().default(true),
  photoMaxDistance: z.number().int().min(0).max(20).default(8),
  videoMaxDistance: z.number().int().min(0).max(20).default(10),
  forceRehash: z.boolean().default(false),
})

export const MediaDedupItemSchema = z.object({
  id: z.string(),
  kind: z.enum(["photos", "videos"]),
  path: z.string(),
  dirPath: z.string(),
  name: z.string(),
  ext: z.string(),
  size: z.number().int().min(0),
  mtimeMs: z.number(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  durationSec: z.number().int().nullable(),
  bitrate: z.number().int().nullable(),
  fps: z.number().nullable(),
  videoCodec: z.string().nullable(),
  takenAtMs: z.number().nullable(),
  hasExif: z.boolean().nullable(),
  inPrimaryRoot: z.boolean(),
  trashed: z.boolean(),
  recommendedKeep: z.boolean(),
  keepReasons: z.array(z.string()),
  thumbPath: z.string(),
  streamPath: z.string(),
  hammingDistance: z.number().int().nullable(),
})

export const MediaDedupGroupSchema = z.object({
  id: z.string(),
  kind: z.enum(["photos", "videos"]),
  matchKind: MediaDedupMatchKindSchema,
  label: z.string(),
  reclaimableBytes: z.number().int().min(0),
  maxDistance: z.number().int().nullable(),
  items: z.array(MediaDedupItemSchema),
})

export const MediaDedupStageSchema = z.enum([
  "idle",
  "listing",
  "exact_sample",
  "exact_full",
  "visual_photo",
  "visual_video",
  "grouping",
  "done",
  "cancelled",
  "failed",
])

export const MediaDedupSummarySchema = z.object({
  scannedFiles: z.number().int().min(0),
  photoCount: z.number().int().min(0),
  videoCount: z.number().int().min(0),
  exactGroupCount: z.number().int().min(0),
  visualGroupCount: z.number().int().min(0),
  duplicateFilesCount: z.number().int().min(0),
  reclaimableBytes: z.number().int().min(0),
  cacheHits: z.number().int().min(0),
  hashComputed: z.number().int().min(0),
  failedFiles: z.number().int().min(0),
})

export const MediaDedupStatusResponseSchema = z.object({
  running: z.boolean(),
  stage: MediaDedupStageSchema,
  stageLabel: z.string(),
  progressDone: z.number().int().min(0),
  progressTotal: z.number().int().min(0),
  currentFile: z.string().nullable(),
  startedAt: z.number().nullable(),
  finishedAt: z.number().nullable(),
  error: z.string().nullable(),
  roots: z.array(z.string()),
  primaryRoots: z.array(z.string()),
  summary: MediaDedupSummarySchema,
  groups: z.array(MediaDedupGroupSchema),
  capabilities: z.object({
    sharp: z.boolean(),
    ffmpeg: z.boolean(),
    ffprobe: z.boolean(),
  }),
})
