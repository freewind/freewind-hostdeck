import type {
  CheckProxyExitsBody,
  ProbeProxyExitsBody,
  UpsertProxyExitBody,
} from "@shared/api-contract"
import {
  applyProxyExits,
  checkProxyExits,
  deleteProxyExit,
  fetchAccountsExitStats,
  fetchProxyExits,
  getActiveHostId,
  probeProxyExits,
  upsertProxyExit,
} from "@shared/client-api"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

export const proxyExitsKeys = {
  all: ["proxy-exits"] as const,
  overview: (hostId: string) => ["proxy-exits", "overview", hostId] as const,
  accountStats: () => ["accounts", "exit-stats", "local"] as const,
}

export const useProxyExitsQuery = () => {
  const hostId = getActiveHostId()
  return useQuery({
    queryKey: proxyExitsKeys.overview(hostId),
    queryFn: ({ signal }) => fetchProxyExits({ signal }),
    staleTime: 15_000,
  })
}

export const useAccountsExitStatsQuery = () =>
  useQuery({
    queryKey: proxyExitsKeys.accountStats(),
    // 账号资产统一维护在主控端（本机 Mac），切到远程软路由看出口时仍能合并统计。
    queryFn: () => fetchAccountsExitStats({ hostId: "local" }),
    staleTime: 15_000,
  })

export const useUpsertProxyExit = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: UpsertProxyExitBody) => upsertProxyExit(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: proxyExitsKeys.all }),
  })
}

export const useDeleteProxyExit = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deleteProxyExit(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: proxyExitsKeys.all }),
  })
}

export const useProbeProxyExits = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: ProbeProxyExitsBody) => probeProxyExits(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: proxyExitsKeys.all }),
  })
}

export const useCheckProxyExits = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: CheckProxyExitsBody) => checkProxyExits(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: proxyExitsKeys.all }),
  })
}

export const useApplyProxyExits = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => applyProxyExits(),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: proxyExitsKeys.all })
      void qc.invalidateQueries({ queryKey: ["flclash"] })
    },
  })
}
