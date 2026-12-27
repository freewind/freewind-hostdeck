import type {
  WireguardPingResult,
  WireguardRestartInterfaceBody,
  WireguardUnbanBody,
} from "@shared/api-contract"
import {
  fetchWireguardOverview,
  pingWireguardPeer,
  restartHysteria2Service,
  restartWireguardInterface,
  restartXrayService,
  unbanFail2banIp,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

export const wireguardKeys = {
  overview: ["wireguard", "overview"] as const,
}

export const useWireguard = () => {
  const queryClient = useQueryClient()

  const overviewQuery = useQuery({
    queryKey: wireguardKeys.overview,
    queryFn: fetchWireguardOverview,
    staleTime: 10_000,
    retry: 1,
  })

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: wireguardKeys.overview })
  }

  const pingMutation = useMutation<WireguardPingResult, Error, string>({
    mutationFn: (target) => pingWireguardPeer({ target }),
    onSuccess: (result) => {
      if (result.reachable) {
        toast.success(
          `${result.target} 连通正常：平均 ${result.avgMs ?? "?"} ms，丢包 ${result.packetLossPercent}%`
        )
      } else {
        toast.error(
          `${result.target} 无法连通（丢包 ${result.packetLossPercent}%）`
        )
      }
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })

  const restartInterfaceMutation = useMutation({
    mutationFn: (body: WireguardRestartInterfaceBody) =>
      restartWireguardInterface(body),
    onSuccess: (res) => {
      toast.success(res.message)
      refresh()
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })

  const restartXrayMutation = useMutation({
    mutationFn: () => restartXrayService(),
    onSuccess: (res) => {
      toast.success(res.message)
      refresh()
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })

  const restartHysteria2Mutation = useMutation({
    mutationFn: () => restartHysteria2Service(),
    onSuccess: (res) => {
      toast.success(res.message)
      refresh()
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })

  const unbanMutation = useMutation({
    mutationFn: (body: WireguardUnbanBody) => unbanFail2banIp(body),
    onSuccess: (res) => {
      toast.success(res.message)
      refresh()
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })

  return {
    overviewQuery,
    refresh,
    pingMutation,
    restartInterfaceMutation,
    restartXrayMutation,
    restartHysteria2Mutation,
    unbanMutation,
  }
}
