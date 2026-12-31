import type {
  MediaDedupScanBody,
  MediaItem,
  MediaLibraryResponse,
  UpdateMediaSettingsBody,
} from "@shared/api-contract"
import {
  addMediaFolder,
  cleanupOrphanMediaSamples,
  clearMediaSamples,
  clearMediaThumbs,
  deleteMediaDirectory,
  deleteMediaFolder,
  deleteMediaItems,
  deleteMediaSampleGroup,
  deleteMediaThumbFile,
  discoverMediaFoldersStream,
  fetchMediaDedupRoots,
  fetchMediaDedupStatus,
  fetchMediaFolders,
  fetchMediaSamples,
  fetchMediaSamplesMap,
  fetchMediaSettings,
  fetchMediaThumbs,
  fetchMediaTrash,
  type MediaDiscoverProgress,
  type MediaLibraryLoadProgress,
  type MediaScanProgress,
  queryMediaItemsBasicStream,
  relinkMediaSamples,
  scanMediaLibraryStream,
  setMediaFavorites,
  setMediaTrashed,
  startMediaDedupScan,
  startMediaThumbsPrewarm,
  stopMediaDedupScan,
  stopMediaThumbsPrewarm,
  updateMediaSettings,
  uploadMediaFile,
} from "@shared/client-api"
import { describeError, formatBytes } from "@shared/format"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  createBatchUploadTracker,
  type UploadProgressState,
} from "@web/components/custom/UploadProgressBar"
import { fsIndexKeys } from "@web/features/fs-index/queries"
import { isMediaItemInDir } from "@web/features/media/MediaDirectoryTreePicker"
import { mediaThumbLoader } from "@web/features/media/thumbLoader"
import { useState } from "react"
import { toast } from "sonner"

export const mediaKeys = {
  all: ["media"] as const,
  library: () => ["media", "library"] as const,
  trash: () => ["media", "trash"] as const,
  discover: () => ["media", "discover"] as const,
  settings: () => ["media", "settings"] as const,
  thumbs: () => ["media", "thumbs"] as const,
  samples: () => ["media", "samples"] as const,
  samplesMap: () => ["media", "samples", "map"] as const,
  dedupRoots: () => ["media", "dedup", "roots"] as const,
  dedupStatus: () => ["media", "dedup", "status"] as const,
}

export const useMediaDedupRootsQuery = (enabled = true) =>
  useQuery({
    queryKey: mediaKeys.dedupRoots(),
    queryFn: ({ signal }) => fetchMediaDedupRoots({ signal }),
    enabled,
  })

export const useMediaDedupStatusQuery = (enabled = true) =>
  useQuery({
    queryKey: mediaKeys.dedupStatus(),
    queryFn: ({ signal }) => fetchMediaDedupStatus({ signal }),
    enabled,
    refetchInterval: (query) => (query.state.data?.running ? 1_000 : false),
  })

export const useStartMediaDedupScan = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: MediaDedupScanBody) => startMediaDedupScan(body),
    onSuccess: (data) => {
      queryClient.setQueryData(mediaKeys.dedupStatus(), data)
      toast.success("已开始后台查重扫描")
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}

export const useStopMediaDedupScan = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => stopMediaDedupScan(),
    onSuccess: (data) => {
      queryClient.setQueryData(mediaKeys.dedupStatus(), data)
      toast.success("已停止查重扫描")
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}

export const useMediaSettingsQuery = (enabled = true) =>
  useQuery({
    queryKey: mediaKeys.settings(),
    queryFn: () => fetchMediaSettings(),
    enabled,
  })

export const useMediaThumbsQuery = (enabled = true) =>
  useQuery({
    queryKey: mediaKeys.thumbs(),
    queryFn: () => fetchMediaThumbs(),
    enabled,
    refetchInterval: (query) =>
      query.state.data?.prewarm.running ? 2_000 : false,
  })

export const useStartMediaThumbsPrewarm = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => startMediaThumbsPrewarm(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: mediaKeys.thumbs() })
      toast.success("已开始后台自动生成缩略图")
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}

export const useStopMediaThumbsPrewarm = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => stopMediaThumbsPrewarm(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: mediaKeys.thumbs() })
      toast.success("已停止后台预热")
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}

export const useUpdateMediaSettings = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: UpdateMediaSettingsBody) => updateMediaSettings(body),
    onSuccess: (data, variables) => {
      queryClient.setQueryData(mediaKeys.settings(), data)
      void queryClient.invalidateQueries({ queryKey: mediaKeys.thumbs() })
      if (variables.thumbSize !== undefined) {
        mediaThumbLoader.clearCache()
        toast.success(`缩略图预设边长已更新为 ${data.thumbSize}px`)
      } else if (variables.thumbCacheEnabled !== undefined) {
        toast.success(
          data.thumbCacheEnabled
            ? "已开启缩略图预生成与磁盘缓存"
            : "已切换为缩略图实时内存生成"
        )
      } else if (variables.sampleCacheEnabled !== undefined) {
        toast.success(
          data.sampleCacheEnabled
            ? "已开启视频样图预生成与磁盘缓存"
            : "已切换为视频样图实时内存截帧"
        )
      }
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}

export const useClearMediaThumbs = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => clearMediaThumbs(),
    onSuccess: (result) => {
      mediaThumbLoader.clearCache()
      void queryClient.invalidateQueries({ queryKey: mediaKeys.settings() })
      void queryClient.invalidateQueries({ queryKey: mediaKeys.thumbs() })
      toast.success(
        result.deletedCount > 0
          ? `已清空 ${result.deletedCount} 个缩略图（释放 ${formatBytes(result.freedBytes)}）`
          : result.message
      )
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}

export const useDeleteMediaThumbFile = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (fileName: string) => deleteMediaThumbFile(fileName),
    onSuccess: (result) => {
      mediaThumbLoader.clearCache()
      void queryClient.invalidateQueries({ queryKey: mediaKeys.settings() })
      void queryClient.invalidateQueries({ queryKey: mediaKeys.thumbs() })
      toast.success(
        `${result.message}（释放 ${formatBytes(result.freedBytes)}）`
      )
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}

export const useMediaSamplesQuery = (enabled = true) =>
  useQuery({
    queryKey: mediaKeys.samples(),
    queryFn: () => fetchMediaSamples(),
    enabled,
  })

export const useMediaSamplesMapQuery = (enabled = true) =>
  useQuery({
    queryKey: mediaKeys.samplesMap(),
    queryFn: () => fetchMediaSamplesMap(),
    enabled,
  })

export const useRelinkMediaSamples = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => relinkMediaSamples(),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: mediaKeys.samples() })
      toast.success(result.message)
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}

export const useCleanupOrphanMediaSamples = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => cleanupOrphanMediaSamples(),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: mediaKeys.samples() })
      toast.success(
        result.deletedGroups > 0
          ? `${result.message}（释放 ${formatBytes(result.freedBytes)}）`
          : result.message
      )
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}

export const useClearMediaSamples = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => clearMediaSamples(),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: mediaKeys.samples() })
      toast.success(
        result.deletedFiles > 0
          ? `${result.message}（释放 ${formatBytes(result.freedBytes)}）`
          : result.message
      )
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}

export const useDeleteMediaSampleGroup = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (fingerprint: string) => deleteMediaSampleGroup(fingerprint),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: mediaKeys.samples() })
      toast.success(
        `${result.message}（释放 ${formatBytes(result.freedBytes)}）`
      )
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}

export const useMediaLibraryQuery = (enabled = true) => {
  const [loadProgress, setLoadProgress] =
    useState<MediaLibraryLoadProgress | null>(null)
  const [streamingFolders, setStreamingFolders] = useState<
    MediaLibraryResponse["folders"] | null
  >(null)
  const [streamingItems, setStreamingItems] = useState<
    MediaLibraryResponse["items"] | null
  >(null)
  const query = useQuery({
    queryKey: mediaKeys.library(),
    queryFn: async ({ signal }): Promise<MediaLibraryResponse> => {
      const streamed: MediaLibraryResponse["items"] = []
      let lastFlushAt = 0
      setStreamingFolders(null)
      setStreamingItems(null)
      setLoadProgress({
        total: null,
        received: 0,
        bytesReceived: 0,
        bytesPerSec: 0,
        elapsedMs: 0,
        counts: { photos: 0, videos: 0, music: 0 },
      })
      try {
        const foldersPromise = fetchMediaFolders({ signal }).then((res) => {
          const mapped = res.folders.map((folder) => ({
            id: folder.id,
            path: folder.path,
            label: folder.label,
            createdAt: folder.createdAt,
          }))
          setStreamingFolders(mapped)
          return res
        })
        const [foldersRes, basicRes] = await Promise.all([
          foldersPromise,
          queryMediaItemsBasicStream(
            {},
            {
              signal,
              onProgress: setLoadProgress,
              onBatch: (batch) => {
                for (const item of batch) {
                  streamed.push({
                    ...item,
                    width: null,
                    height: null,
                    durationSec: null,
                  })
                }
                const now = Date.now()
                if (lastFlushAt === 0 || now - lastFlushAt >= 300) {
                  lastFlushAt = now
                  setStreamingItems([...streamed])
                }
              },
            }
          ),
        ])
        return {
          folders: foldersRes.folders.map((folder) => ({
            id: folder.id,
            path: folder.path,
            label: folder.label,
            createdAt: folder.createdAt,
          })),
          items: basicRes.items.map((item) => ({
            ...item,
            width: null,
            height: null,
            durationSec: null,
          })),
          lastScannedAt: basicRes.lastScannedAt ?? foldersRes.lastScannedAt,
        }
      } finally {
        setLoadProgress(null)
        setStreamingFolders(null)
        setStreamingItems(null)
      }
    },
    enabled,
    retry: false,
  })
  return { ...query, loadProgress, streamingFolders, streamingItems }
}

export const useMediaTrashQuery = (enabled = true) =>
  useQuery({
    queryKey: mediaKeys.trash(),
    queryFn: ({ signal }) => fetchMediaTrash({ signal }),
    enabled,
    retry: false,
  })

export const useDiscoverMediaFoldersQuery = (enabled: boolean) => {
  const [progress, setProgress] = useState<MediaDiscoverProgress | null>(null)
  const query = useQuery({
    queryKey: mediaKeys.discover(),
    queryFn: ({ signal }) => {
      setProgress(null)
      return discoverMediaFoldersStream({
        signal,
        onProgress: setProgress,
      })
    },
    enabled,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  })
  return { ...query, progress }
}

export const useAddMediaFolder = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { path: string; label?: string }) =>
      addMediaFolder({ path: input.path, label: input.label }),
    onSuccess: (folder) => {
      void queryClient.invalidateQueries({ queryKey: mediaKeys.all })
      toast.success(`已添加目录：${folder.label || folder.path}`)
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}

export const useDeleteMediaFolder = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (folderId: string) => deleteMediaFolder(folderId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: mediaKeys.all })
      toast.success("已移除媒体目录配置")
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}

export const useScanMediaLibrary = () => {
  const queryClient = useQueryClient()
  const [progress, setProgress] = useState<MediaScanProgress | null>(null)

  const mutation = useMutation({
    mutationFn: async (options?: {
      dirPath?: string
      forceProbe?: boolean
    }) => {
      setProgress(null)
      const targetDirPath = options?.dirPath?.trim() || undefined
      const streamed = new Map<string, MediaItem>()
      const syncCache = (lastScannedAt?: number) => {
        queryClient.setQueryData<MediaLibraryResponse>(
          mediaKeys.library(),
          (prev) => {
            const prevItems = prev?.items ?? []
            const mergedItems = targetDirPath
              ? [
                  ...prevItems.filter(
                    (item) => !isMediaItemInDir(item.path, targetDirPath)
                  ),
                  ...Array.from(streamed.values()),
                ]
              : Array.from(streamed.values())
            return {
              folders: prev?.folders ?? [],
              items: mergedItems,
              lastScannedAt: lastScannedAt ?? prev?.lastScannedAt ?? null,
            }
          }
        )
      }
      const result = await scanMediaLibraryStream({
        dirPath: targetDirPath,
        forceProbe: options?.forceProbe,
        onProgress: (next) => {
          setProgress(next)
        },
        onBatch: (batch, next) => {
          setProgress(next)
          for (const item of batch) {
            streamed.set(item.id, item)
          }
          syncCache()
        },
        onUpdate: (batch, next) => {
          setProgress(next)
          for (const item of batch) {
            streamed.set(item.id, item)
          }
          syncCache()
        },
      })
      syncCache(result.scannedAt)
      return { result, dirPath: targetDirPath }
    },
    onSuccess: ({ result, dirPath }) => {
      setProgress(null)
      void queryClient.invalidateQueries({ queryKey: mediaKeys.all })
      void queryClient.invalidateQueries({ queryKey: fsIndexKeys.all })
      const prefix = dirPath ? "目录数据已更新" : "扫描完成"
      toast.success(
        `${prefix}：共 ${result.scannedCount} 项（图片 ${result.counts.photos} · 视频 ${result.counts.videos} · 音乐 ${result.counts.music}）`
      )
    },
    onError: (error) => {
      setProgress(null)
      void queryClient.invalidateQueries({ queryKey: mediaKeys.library() })
      toast.error(describeError(error))
    },
  })

  return { ...mutation, progress }
}

export const useSetMediaFavorites = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { ids: string[]; favorite: boolean }) =>
      setMediaFavorites(input.ids, input.favorite),
    onSuccess: (result) => {
      if (result.updatedIds.length > 0) {
        const updatedSet = new Set(result.updatedIds)
        queryClient.setQueryData<MediaLibraryResponse>(
          mediaKeys.library(),
          (prev) =>
            prev
              ? {
                  ...prev,
                  items: prev.items.map((item) =>
                    updatedSet.has(item.id)
                      ? { ...item, favorite: result.favorite }
                      : item
                  ),
                }
              : prev
        )
      }
      void queryClient.invalidateQueries({ queryKey: mediaKeys.all })
      toast.success(result.favorite ? "已加入收藏" : "已取消收藏")
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}

export const useSetMediaTrashed = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { ids: string[]; trashed: boolean }) =>
      setMediaTrashed(input.ids, input.trashed),
    onSuccess: (result) => {
      if (result.updatedIds.length > 0) {
        const updatedSet = new Set(result.updatedIds)
        queryClient.setQueryData<MediaLibraryResponse>(
          mediaKeys.library(),
          (prev) =>
            prev
              ? {
                  ...prev,
                  items: prev.items.map((item) =>
                    updatedSet.has(item.id)
                      ? { ...item, trashed: result.trashed }
                      : item
                  ),
                }
              : prev
        )
      }
      void queryClient.invalidateQueries({ queryKey: mediaKeys.all })
      toast.success(result.trashed ? "已回收" : "已恢复")
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}

export const useDeleteMediaItems = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { ids: string[]; permanent?: boolean }) =>
      deleteMediaItems(input.ids, { permanent: input.permanent }),
    onSuccess: (result, input) => {
      if (result.deletedIds.length > 0) {
        const deletedSet = new Set(result.deletedIds)
        queryClient.setQueryData<MediaLibraryResponse>(
          mediaKeys.library(),
          (prev) =>
            prev
              ? {
                  ...prev,
                  items: prev.items.filter((item) => !deletedSet.has(item.id)),
                }
              : prev
        )
      }
      void queryClient.invalidateQueries({ queryKey: mediaKeys.all })
      const verb = input.permanent ? "永久删除" : "回收"
      const undoAction =
        !input.permanent && result.deletedIds.length > 0
          ? {
              label: "撤销",
              onClick: () => {
                void (async () => {
                  try {
                    await setMediaTrashed(result.deletedIds, false)
                    toast.success(`已恢复 ${result.deletedIds.length} 项`)
                    void queryClient.invalidateQueries({
                      queryKey: mediaKeys.all,
                    })
                  } catch (error) {
                    toast.error(`恢复失败：${describeError(error)}`)
                  }
                })()
              },
            }
          : undefined
      if (result.failed.length > 0) {
        toast.warning(
          `已${verb} ${result.deletedIds.length} 项，失败 ${result.failed.length} 项`,
          {
            ...(undoAction ? { action: undoAction, duration: 8000 } : {}),
          }
        )
      } else {
        toast.success(
          result.message || `已${verb} ${result.deletedIds.length} 个文件`,
          {
            ...(undoAction ? { action: undoAction, duration: 8000 } : {}),
          }
        )
      }
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}

export const useDeleteMediaDirectory = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { dirPath: string; permanent?: boolean }) =>
      deleteMediaDirectory(input.dirPath, { permanent: input.permanent }),
    onSuccess: (result, input) => {
      const targetDir = result.deletedDirPath || input.dirPath
      queryClient.setQueryData<MediaLibraryResponse>(
        mediaKeys.library(),
        (prev) =>
          prev
            ? {
                ...prev,
                items: prev.items.filter(
                  (item) => !isMediaItemInDir(item.path, targetDir)
                ),
              }
            : prev
      )
      void queryClient.invalidateQueries({ queryKey: mediaKeys.all })
      toast.success(
        result.message ||
          (input.permanent ? "已从磁盘永久删除目录" : "已回收目录下媒体")
      )
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}

export const useMediaUpload = () => {
  const queryClient = useQueryClient()
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] =
    useState<UploadProgressState | null>(null)

  const uploadFiles = async (folderId: string, files: File[]) => {
    if (files.length === 0) return
    setUploading(true)
    const tracker = createBatchUploadTracker(files, setUploadProgress)
    let uploaded = 0
    try {
      for (const [index, file] of files.entries()) {
        const entry = tracker.startFile(file, index)
        await uploadMediaFile(folderId, file, {
          onProgress: entry.onProgress,
        })
        entry.finishFile()
        uploaded += 1
      }
      void queryClient.invalidateQueries({ queryKey: mediaKeys.all })
      toast.success(`已上传 ${uploaded} 个文件`)
    } catch (error) {
      if (uploaded > 0) {
        void queryClient.invalidateQueries({ queryKey: mediaKeys.all })
      }
      toast.error(`上传中断（已成功 ${uploaded} 个）：${describeError(error)}`)
    } finally {
      setUploading(false)
      setUploadProgress(null)
    }
  }

  return { uploading, uploadProgress, uploadFiles }
}
