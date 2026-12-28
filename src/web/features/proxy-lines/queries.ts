import type {
  CheckProxyLinesBody,
  ProbeProxyLinesBody,
  UpsertProxyLineBody,
} from "@shared/api-contract"
import {
  applyProxyLines,
  checkProxyLines,
  deleteProxyLine,
  fetchAccountsLineStats,
  fetchProxyLines,
  probeProxyLines,
  upsertProxyLine,
} from "@shared/client-api"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

export const proxyLinesKeys = {
  all: ["proxy-lines"] as const,
  overview: (hostId: string) => ["proxy-lines", "overview", hostId] as const,
  accountStats: () => ["accounts", "line-stats", "local"] as const,
}

export const useProxyLinesQuery = (hostId: string) =>
  useQuery({
    queryKey: proxyLinesKeys.overview(hostId),
    queryFn: ({ signal }) => fetchProxyLines({ hostId, signal }),
    staleTime: 15_000,
    enabled: Boolean(hostId),
  })

export const useAccountsLineStatsQuery = () =>
  useQuery({
    queryKey: proxyLinesKeys.accountStats(),
    // 账号资产统一维护在主控端（本机 Mac），切到远程代理宿主看出口时仍能合并统计。
    queryFn: () => fetchAccountsLineStats({ hostId: "local" }),
    staleTime: 15_000,
  })

export const useUpsertProxyLine = (hostId: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: UpsertProxyLineBody) =>
      upsertProxyLine(body, { hostId }),
    onSuccess: () => qc.invalidateQueries({ queryKey: proxyLinesKeys.all }),
  })
}

export const useDeleteProxyLine = (hostId: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deleteProxyLine(id, { hostId }),
    onSuccess: () => qc.invalidateQueries({ queryKey: proxyLinesKeys.all }),
  })
}

export const useProbeProxyLines = (hostId: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: ProbeProxyLinesBody) =>
      probeProxyLines(body, { hostId }),
    onSuccess: () => qc.invalidateQueries({ queryKey: proxyLinesKeys.all }),
  })
}

export const useCheckProxyLines = (hostId: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: CheckProxyLinesBody) =>
      checkProxyLines(body, { hostId }),
    onSuccess: () => qc.invalidateQueries({ queryKey: proxyLinesKeys.all }),
  })
}

export const useApplyProxyLines = (hostId: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => applyProxyLines({ hostId }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: proxyLinesKeys.all })
      void qc.invalidateQueries({ queryKey: ["flclash"] })
    },
  })
}
