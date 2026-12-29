import type { UrlcapStatsQuery, UrlcapUrlsQuery } from "@shared/api-contract"
import {
  clearUrlcapUrls,
  deleteUrlcapDownload,
  downloadUrlcapUrl,
  fetchUrlcapConfig,
  fetchUrlcapDownloads,
  fetchUrlcapStats,
  fetchUrlcapStatus,
  fetchUrlcapUrlDetail,
  fetchUrlcapUrls,
  updateUrlcapConfig,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

export const urlcapKeys = {
  all: ["urlcap"] as const,
  status: ["urlcap", "status"] as const,
  config: ["urlcap", "config"] as const,
  downloads: ["urlcap", "downloads"] as const,
  stats: (query: UrlcapStatsQuery) => ["urlcap", "stats", query] as const,
  urls: (query: UrlcapUrlsQuery) => ["urlcap", "urls", query] as const,
  detail: (id: number) => ["urlcap", "detail", id] as const,
}

export const useUrlcapUrlDetail = (id: number | null) =>
  useQuery({
    queryKey: urlcapKeys.detail(id ?? 0),
    queryFn: () => fetchUrlcapUrlDetail(id ?? 0),
    enabled: id !== null && id > 0,
    staleTime: 30_000,
  })

export const useUrlcapStatus = (enabled = true) =>
  useQuery({
    queryKey: urlcapKeys.status,
    queryFn: fetchUrlcapStatus,
    enabled,
    refetchInterval: 5_000,
    staleTime: 3_000,
  })

export const useUrlcapConfig = (enabled = true) =>
  useQuery({
    queryKey: urlcapKeys.config,
    queryFn: fetchUrlcapConfig,
    enabled,
    staleTime: 10_000,
  })

export const useUrlcapUrls = (query: UrlcapUrlsQuery, autoRefresh: boolean) =>
  useQuery({
    queryKey: urlcapKeys.urls(query),
    queryFn: () => fetchUrlcapUrls(query),
    refetchInterval: autoRefresh ? 4_000 : false,
    staleTime: 2_000,
  })

export const useUrlcapStats = (query: UrlcapStatsQuery, enabled = true) =>
  useQuery({
    queryKey: urlcapKeys.stats(query),
    queryFn: () => fetchUrlcapStats(query),
    enabled,
    staleTime: 5_000,
  })

export const useUrlcapDownloads = (enabled = true) =>
  useQuery({
    queryKey: urlcapKeys.downloads,
    queryFn: fetchUrlcapDownloads,
    enabled,
    staleTime: 5_000,
  })

export const useUrlcapMutations = () => {
  const queryClient = useQueryClient()

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: urlcapKeys.all })
  }

  const updateConfigMutation = useMutation({
    mutationFn: updateUrlcapConfig,
    onSuccess: () => {
      toast.success("已保存并应用 nftables 规则")
      invalidateAll()
    },
    onError: (error) => toast.error(describeError(error)),
  })

  const downloadUrlMutation = useMutation({
    mutationFn: downloadUrlcapUrl,
    onSuccess: (res) => {
      toast.success(`已保存文件：${res.file}`)
      void queryClient.invalidateQueries({ queryKey: urlcapKeys.downloads })
      void queryClient.invalidateQueries({ queryKey: ["urlcap", "urls"] })
      void queryClient.invalidateQueries({ queryKey: urlcapKeys.status })
    },
    onError: (error) => toast.error(describeError(error)),
  })

  const clearUrlsMutation = useMutation({
    mutationFn: clearUrlcapUrls,
    onSuccess: (res) => {
      toast.success(`已清空 ${res.deleted} 条记录`)
      invalidateAll()
    },
    onError: (error) => toast.error(describeError(error)),
  })

  const deleteDownloadMutation = useMutation({
    mutationFn: deleteUrlcapDownload,
    onSuccess: (res) => {
      toast.success(res.message)
      void queryClient.invalidateQueries({ queryKey: urlcapKeys.downloads })
      void queryClient.invalidateQueries({ queryKey: urlcapKeys.status })
    },
    onError: (error) => toast.error(describeError(error)),
  })

  return {
    updateConfigMutation,
    downloadUrlMutation,
    clearUrlsMutation,
    deleteDownloadMutation,
    invalidateAll,
  }
}
