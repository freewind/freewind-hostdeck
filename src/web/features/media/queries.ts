import {
  addMediaFolder,
  deleteMediaFolder,
  deleteMediaItems,
  discoverMediaFoldersStream,
  fetchMediaLibrary,
  type MediaDiscoverProgress,
  scanMediaLibrary,
  uploadMediaFile,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import type { MediaKind } from "@shared/media"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { toast } from "sonner"

export const mediaKeys = {
  all: ["media"] as const,
  kind: (kind: MediaKind) => ["media", kind] as const,
  library: (kind: MediaKind) => ["media", kind, "library"] as const,
  discover: (kind: MediaKind) => ["media", kind, "discover"] as const,
}

export const useMediaLibraryQuery = (kind: MediaKind) =>
  useQuery({
    queryKey: mediaKeys.library(kind),
    queryFn: ({ signal }) => fetchMediaLibrary(kind, { signal }),
  })

export const useDiscoverMediaFoldersQuery = (
  kind: MediaKind,
  enabled: boolean
) => {
  const [progress, setProgress] = useState<MediaDiscoverProgress | null>(null)
  const query = useQuery({
    queryKey: mediaKeys.discover(kind),
    queryFn: ({ signal }) => {
      setProgress(null)
      return discoverMediaFoldersStream(kind, {
        signal,
        onProgress: setProgress,
      })
    },
    enabled,
    staleTime: 5 * 60 * 1000,
  })
  return { ...query, progress }
}

export const useAddMediaFolder = (kind: MediaKind) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { path: string; label?: string }) =>
      addMediaFolder(kind, { path: input.path, label: input.label }),
    onSuccess: (folder) => {
      void queryClient.invalidateQueries({ queryKey: mediaKeys.kind(kind) })
      toast.success(`已添加目录：${folder.label || folder.path}`)
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}

export const useDeleteMediaFolder = (kind: MediaKind) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (folderId: string) => deleteMediaFolder(kind, folderId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: mediaKeys.kind(kind) })
      toast.success("已移除媒体目录配置")
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}

export const useScanMediaLibrary = (kind: MediaKind) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => scanMediaLibrary(kind),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: mediaKeys.kind(kind) })
      toast.success(
        `扫描完成：共 ${result.scannedCount} 项（${result.folderCount} 个目录）`
      )
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}

export const useDeleteMediaItems = (kind: MediaKind) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (ids: string[]) => deleteMediaItems(kind, ids),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: mediaKeys.kind(kind) })
      if (result.failed.length > 0) {
        toast.warning(
          `已删除 ${result.deletedIds.length} 项，失败 ${result.failed.length} 项`
        )
      } else {
        toast.success(
          result.message || `已从磁盘删除 ${result.deletedIds.length} 个文件`
        )
      }
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })
}

export const useMediaUpload = (kind: MediaKind) => {
  const queryClient = useQueryClient()
  const [uploading, setUploading] = useState(false)

  const uploadFiles = async (folderId: string, files: File[]) => {
    if (files.length === 0) return
    setUploading(true)
    let uploaded = 0
    try {
      for (const file of files) {
        await uploadMediaFile(kind, folderId, file)
        uploaded += 1
      }
      void queryClient.invalidateQueries({ queryKey: mediaKeys.kind(kind) })
      toast.success(`已上传 ${uploaded} 个文件`)
    } catch (error) {
      if (uploaded > 0) {
        void queryClient.invalidateQueries({ queryKey: mediaKeys.kind(kind) })
      }
      toast.error(`上传中断（已成功 ${uploaded} 个）：${describeError(error)}`)
    } finally {
      setUploading(false)
    }
  }

  return { uploading, uploadFiles }
}
