import type { GlobalAlertAction } from "@shared/api-contract"
import {
  fetchGlobalOverview,
  fetchWireguardTopology,
  restartWireguardInterfaceOnHost,
  restartXrayServiceOnHost,
  unbanFail2banIpOnHost,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

export const globalKeys = {
  overview: ["global", "overview"] as const,
  topology: ["global", "topology"] as const,
}

export const useGlobalOverview = () => {
  const queryClient = useQueryClient()

  const overviewQuery = useQuery({
    queryKey: globalKeys.overview,
    queryFn: fetchGlobalOverview,
    staleTime: 15_000,
    retry: 1,
  })

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: globalKeys.overview })
  }

  const alertActionMutation = useMutation({
    mutationFn: async ({
      hostId,
      action,
    }: {
      hostId: string
      action: GlobalAlertAction
    }) => {
      switch (action.kind) {
        case "unban_fail2ban":
          return unbanFail2banIpOnHost(hostId, {
            jail: action.jail,
            ip: action.ip,
          })
        case "restart_xray":
          return restartXrayServiceOnHost(hostId)
        case "restart_wireguard":
          return restartWireguardInterfaceOnHost(hostId, { name: action.name })
      }
    },
    onSuccess: (res) => {
      toast.success(res.message)
      void queryClient.invalidateQueries({ queryKey: globalKeys.overview })
      void queryClient.invalidateQueries({ queryKey: globalKeys.topology })
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })

  return {
    overviewQuery,
    refresh,
    alertActionMutation,
  }
}

export const useGlobalTopology = () => {
  const queryClient = useQueryClient()

  const topologyQuery = useQuery({
    queryKey: globalKeys.topology,
    queryFn: fetchWireguardTopology,
    staleTime: 10_000,
    retry: 1,
  })

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: globalKeys.topology })
  }

  return { topologyQuery, refresh }
}
