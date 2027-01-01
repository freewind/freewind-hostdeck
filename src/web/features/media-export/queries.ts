import type {
  MediaExportDouyinItemsQuery,
  MediaExportSodaTracksQuery,
} from "@shared/api-contract"
import {
  addMediaExportDouyinLinks,
  cancelMediaExportJob,
  checkDouyinBrowser,
  connectMediaExportDevice,
  createDouyinEgoProfile,
  deleteMediaExportDouyinItem,
  deleteMediaExportSodaPlaylists,
  exportMediaExportDouyin,
  exportMediaExportSoda,
  fetchDouyinBrowserStatus,
  fetchMediaExportDouyinItems,
  fetchMediaExportJobs,
  fetchMediaExportSodaPlaylists,
  fetchMediaExportSodaTracks,
  fetchMediaExportStatus,
  openDouyinBrowser,
  scanMediaExportDouyin,
  scanMediaExportSoda,
  syncMediaExportLocal,
  updateMediaExportSettings,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

export const mediaExportKeys = {
  all: ["media-export"] as const,
  status: ["media-export", "status"] as const,
  jobs: ["media-export", "jobs"] as const,
  sodaPlaylists: ["media-export", "soda", "playlists"] as const,
  sodaTracks: (query: MediaExportSodaTracksQuery) =>
    ["media-export", "soda", "tracks", query] as const,
  douyinBrowser: ["media-export", "douyin", "browser"] as const,
  douyinItems: (query: MediaExportDouyinItemsQuery) =>
    ["media-export", "douyin", "items", query] as const,
}

export const useDouyinBrowserStatus = () =>
  useQuery({
    queryKey: mediaExportKeys.douyinBrowser,
    queryFn: fetchDouyinBrowserStatus,
    staleTime: 10_000,
    refetchOnWindowFocus: false,
  })

export const useMediaExportStatus = () =>
  useQuery({
    queryKey: mediaExportKeys.status,
    queryFn: fetchMediaExportStatus,
    refetchInterval: (query) => (query.state.data?.activeJob ? 1_500 : 8_000),
    staleTime: 2_000,
  })

export const useMediaExportJobs = (hasActiveJob: boolean) =>
  useQuery({
    queryKey: mediaExportKeys.jobs,
    queryFn: fetchMediaExportJobs,
    refetchInterval: hasActiveJob ? 1_500 : 10_000,
    staleTime: 1_500,
  })

export const useMediaExportSodaPlaylists = (hasActiveJob: boolean) =>
  useQuery({
    queryKey: mediaExportKeys.sodaPlaylists,
    queryFn: fetchMediaExportSodaPlaylists,
    refetchInterval: hasActiveJob ? 3_000 : false,
    staleTime: 5_000,
  })

export const useMediaExportSodaTracks = (
  query: MediaExportSodaTracksQuery,
  enabled: boolean,
  hasActiveJob: boolean
) =>
  useQuery({
    queryKey: mediaExportKeys.sodaTracks(query),
    queryFn: () => fetchMediaExportSodaTracks(query),
    enabled,
    refetchInterval: hasActiveJob ? 3_000 : false,
    staleTime: 3_000,
  })

export const useMediaExportDouyinItems = (
  query: MediaExportDouyinItemsQuery,
  hasActiveJob: boolean
) =>
  useQuery({
    queryKey: mediaExportKeys.douyinItems(query),
    queryFn: () => fetchMediaExportDouyinItems(query),
    refetchInterval: hasActiveJob ? 2_000 : false,
    staleTime: 3_000,
  })

export const useMediaExportMutations = () => {
  const qc = useQueryClient()

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: mediaExportKeys.all })
  }

  const connectDevice = useMutation({
    mutationFn: connectMediaExportDevice,
    onSuccess: (res) => {
      toast.success(res.message)
      invalidateAll()
    },
    onError: (err) => toast.error(describeError(err)),
  })

  const saveSettings = useMutation({
    mutationFn: updateMediaExportSettings,
    onSuccess: () => {
      toast.success("设置已保存")
      invalidateAll()
    },
    onError: (err) => toast.error(describeError(err)),
  })

  const syncLocal = useMutation({
    mutationFn: syncMediaExportLocal,
    onSuccess: (res) => {
      toast.success(res.message)
      invalidateAll()
    },
    onError: (err) => toast.error(describeError(err)),
  })

  const scanSoda = useMutation({
    mutationFn: scanMediaExportSoda,
    onSuccess: () => {
      toast.success("已开始扫描汽水音乐歌单")
      invalidateAll()
    },
    onError: (err) => toast.error(describeError(err)),
  })

  const exportSoda = useMutation({
    mutationFn: exportMediaExportSoda,
    onSuccess: () => {
      toast.success("已启动汽水音乐导出任务")
      invalidateAll()
    },
    onError: (err) => toast.error(describeError(err)),
  })

  const deleteSodaPlaylists = useMutation({
    mutationFn: deleteMediaExportSodaPlaylists,
    onSuccess: (res) => {
      toast.success(res.message)
      invalidateAll()
    },
    onError: (err) => toast.error(describeError(err)),
  })

  const createProfile = useMutation({
    mutationFn: createDouyinEgoProfile,
    onSuccess: (res) => {
      toast.success(res.message)
      invalidateAll()
    },
    onError: (err) => toast.error(describeError(err)),
  })

  const openBrowser = useMutation({
    mutationFn: openDouyinBrowser,
    onSuccess: (res) => {
      toast.success(res.message)
      void qc.invalidateQueries({ queryKey: mediaExportKeys.douyinBrowser })
    },
    onError: (err) => toast.error(describeError(err)),
  })

  const checkBrowser = useMutation({
    mutationFn: checkDouyinBrowser,
    onSuccess: (res) => {
      if (res.loggedIn) {
        toast.success(res.message)
      } else {
        toast.warning(res.message)
      }
      void qc.invalidateQueries({ queryKey: mediaExportKeys.douyinBrowser })
    },
    onError: (err) => toast.error(describeError(err)),
  })

  const scanDouyin = useMutation({
    mutationFn: scanMediaExportDouyin,
    onSuccess: () => {
      toast.success("已开始扫描抖音收藏视频")
      invalidateAll()
    },
    onError: (err) => toast.error(describeError(err)),
  })

  const addDouyinLinks = useMutation({
    mutationFn: addMediaExportDouyinLinks,
    onSuccess: (res) => {
      if (res.failed.length === 0) {
        toast.success(`已添加 ${res.added.length} 条抖音视频`)
      } else {
        toast.warning(
          `成功 ${res.added.length} 条，失败 ${res.failed.length} 条`
        )
      }
      invalidateAll()
    },
    onError: (err) => toast.error(describeError(err)),
  })

  const exportDouyin = useMutation({
    mutationFn: exportMediaExportDouyin,
    onSuccess: () => {
      toast.success("已启动抖音视频导出任务")
      invalidateAll()
    },
    onError: (err) => toast.error(describeError(err)),
  })

  const deleteDouyinItem = useMutation({
    mutationFn: ({
      awemeId,
      deleteFile,
    }: {
      awemeId: string
      deleteFile: boolean
    }) => deleteMediaExportDouyinItem(awemeId, deleteFile),
    onSuccess: (res) => {
      toast.success(res.message)
      invalidateAll()
    },
    onError: (err) => toast.error(describeError(err)),
  })

  const cancelJob = useMutation({
    mutationFn: cancelMediaExportJob,
    onSuccess: (res) => {
      toast.success(res.message)
      invalidateAll()
    },
    onError: (err) => toast.error(describeError(err)),
  })

  return {
    connectDevice,
    saveSettings,
    syncLocal,
    scanSoda,
    exportSoda,
    deleteSodaPlaylists,
    createProfile,
    openBrowser,
    checkBrowser,
    scanDouyin,
    addDouyinLinks,
    exportDouyin,
    deleteDouyinItem,
    cancelJob,
  }
}
