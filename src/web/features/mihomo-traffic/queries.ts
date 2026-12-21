import type {
  MihomoErrorOverview,
  MihomoErrorRecentResponse,
  MihomoTrafficFiltersResponse,
  MihomoTrafficHealth,
  MihomoTrafficOverview,
  MihomoTrafficRecordsResponse,
  MihomoTrafficSettings,
  MihomoTrafficStatus,
  MihomoTrafficTargetDetailResponse,
  MihomoTrafficTargetsResponse,
  PurgeMihomoTrafficBody,
  PurgeMihomoTrafficResponse,
  UpdateMihomoTrafficSettingsBody,
} from "@shared/api-contract"
import {
  fetchMihomoErrorsOverview,
  fetchMihomoErrorsRecent,
  fetchMihomoTrafficFilters,
  fetchMihomoTrafficOverview,
  fetchMihomoTrafficRecords,
  fetchMihomoTrafficStatus,
  fetchMihomoTrafficTargetDetail,
  fetchMihomoTrafficTargets,
  flushMihomoTraffic,
  type MihomoErrorQueryParams,
  type MihomoTrafficQueryParams,
  purgeMihomoTraffic,
  updateMihomoTrafficServiceUrl,
  updateMihomoTrafficSettings,
} from "@shared/client-api"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { afterSettledRefetch } from "@web/lib/refetch-interval"

export const mihomoTrafficKeys = {
  all: ["mihomo-traffic"] as const,
  status: ["mihomo-traffic", "status"] as const,
  overview: (params: MihomoTrafficQueryParams) =>
    ["mihomo-traffic", "overview", params] as const,
  targets: (params: MihomoTrafficQueryParams) =>
    ["mihomo-traffic", "targets", params] as const,
  targetDetail: (params: { target: string; from?: string; to?: string }) =>
    ["mihomo-traffic", "target-detail", params] as const,
  records: (params: MihomoTrafficQueryParams) =>
    ["mihomo-traffic", "records", params] as const,
  filters: (params: { from?: string; to?: string }) =>
    ["mihomo-traffic", "filters", params] as const,
  errorsOverview: (params: MihomoErrorQueryParams) =>
    ["mihomo-traffic", "errors", "overview", params] as const,
  errorsRecent: (params: MihomoErrorQueryParams) =>
    ["mihomo-traffic", "errors", "recent", params] as const,
}

export const useMihomoTrafficStatus = () =>
  useQuery<MihomoTrafficStatus>({
    queryKey: mihomoTrafficKeys.status,
    queryFn: fetchMihomoTrafficStatus,
    refetchInterval: afterSettledRefetch(15_000),
  })

export const useMihomoTrafficOverview = (
  params: MihomoTrafficQueryParams,
  enabled: boolean
) =>
  useQuery<MihomoTrafficOverview>({
    queryKey: mihomoTrafficKeys.overview(params),
    queryFn: () => fetchMihomoTrafficOverview(params),
    enabled,
  })

export const useMihomoTrafficTargets = (
  params: MihomoTrafficQueryParams,
  enabled: boolean
) =>
  useQuery<MihomoTrafficTargetsResponse>({
    queryKey: mihomoTrafficKeys.targets(params),
    queryFn: () => fetchMihomoTrafficTargets(params),
    enabled,
  })

export const useMihomoTrafficTargetDetail = (
  params: { target: string; from?: string; to?: string } | null
) =>
  useQuery<MihomoTrafficTargetDetailResponse>({
    queryKey: mihomoTrafficKeys.targetDetail(
      params ?? { target: "", from: "", to: "" }
    ),
    queryFn: () => {
      if (!params) {
        throw new Error("未指定目标地址")
      }
      return fetchMihomoTrafficTargetDetail(params)
    },
    enabled: Boolean(params?.target),
  })

export const useMihomoTrafficRecords = (
  params: MihomoTrafficQueryParams,
  enabled: boolean
) =>
  useQuery<MihomoTrafficRecordsResponse>({
    queryKey: mihomoTrafficKeys.records(params),
    queryFn: () => fetchMihomoTrafficRecords(params),
    enabled,
  })

export const useMihomoTrafficFilters = (
  params: { from?: string; to?: string },
  enabled: boolean
) =>
  useQuery<MihomoTrafficFiltersResponse>({
    queryKey: mihomoTrafficKeys.filters(params),
    queryFn: () => fetchMihomoTrafficFilters(params),
    enabled,
  })

export const useMihomoErrorsOverview = (
  params: MihomoErrorQueryParams,
  enabled: boolean
) =>
  useQuery<MihomoErrorOverview>({
    queryKey: mihomoTrafficKeys.errorsOverview(params),
    queryFn: () => fetchMihomoErrorsOverview(params),
    enabled,
  })

export const useMihomoErrorsRecent = (
  params: MihomoErrorQueryParams,
  enabled: boolean
) =>
  useQuery<MihomoErrorRecentResponse>({
    queryKey: mihomoTrafficKeys.errorsRecent(params),
    queryFn: () => fetchMihomoErrorsRecent(params),
    enabled,
  })

export const useUpdateMihomoTrafficServiceUrl = () => {
  const queryClient = useQueryClient()
  return useMutation<MihomoTrafficStatus, Error, string>({
    mutationFn: (serviceUrl) => updateMihomoTrafficServiceUrl(serviceUrl),
    networkMode: "always",
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: mihomoTrafficKeys.all })
      void queryClient.invalidateQueries({ queryKey: ["server-config"] })
    },
  })
}

export const useUpdateMihomoTrafficSettings = () => {
  const queryClient = useQueryClient()
  return useMutation<
    MihomoTrafficSettings,
    Error,
    UpdateMihomoTrafficSettingsBody
  >({
    mutationFn: (body) => updateMihomoTrafficSettings(body),
    networkMode: "always",
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: mihomoTrafficKeys.all })
    },
  })
}

export const useFlushMihomoTraffic = () => {
  const queryClient = useQueryClient()
  return useMutation<MihomoTrafficHealth, Error, void>({
    mutationFn: () => flushMihomoTraffic(),
    networkMode: "always",
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: mihomoTrafficKeys.all })
    },
  })
}

export const usePurgeMihomoTraffic = () => {
  const queryClient = useQueryClient()
  return useMutation<PurgeMihomoTrafficResponse, Error, PurgeMihomoTrafficBody>(
    {
      mutationFn: (body) => purgeMihomoTraffic(body),
      networkMode: "always",
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: mihomoTrafficKeys.all })
      },
    }
  )
}
