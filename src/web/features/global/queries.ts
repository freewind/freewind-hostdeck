import type {
  FsIndexMountDecisionBody,
  GlobalAlertAction,
} from "@shared/api-contract"
import {
  fetchGlobalFeatures,
  fetchGlobalFsIndex,
  fetchGlobalHardware,
  fetchGlobalNetwork,
  fetchGlobalOverview,
  fetchGlobalPorts,
  fetchGlobalServices,
  fetchGlobalTools,
  fetchWireguardTopology,
  restartWireguardInterfaceOnHost,
  restartXrayServiceOnHost,
  setFsIndexMountDecision,
  unbanFail2banIpOnHost,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

export const globalKeys = {
  overview: ["global", "overview"] as const,
  hardware: ["global", "hardware"] as const,
  ports: ["global", "ports"] as const,
  services: ["global", "services"] as const,
  network: ["global", "network"] as const,
  features: ["global", "features"] as const,
  fsIndex: ["global", "fs-index"] as const,
  tools: ["global", "tools"] as const,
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

export const useGlobalHardware = () => {
  const queryClient = useQueryClient()

  const hardwareQuery = useQuery({
    queryKey: globalKeys.hardware,
    queryFn: fetchGlobalHardware,
    staleTime: 60_000,
    retry: 1,
  })

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: globalKeys.hardware })
  }

  return { hardwareQuery, refresh }
}

export const useGlobalPorts = () => {
  const queryClient = useQueryClient()

  const portsQuery = useQuery({
    queryKey: globalKeys.ports,
    queryFn: fetchGlobalPorts,
    staleTime: 15_000,
    retry: 1,
  })

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: globalKeys.ports })
  }

  return { portsQuery, refresh }
}

export const useGlobalServices = () => {
  const queryClient = useQueryClient()

  const servicesQuery = useQuery({
    queryKey: globalKeys.services,
    queryFn: fetchGlobalServices,
    staleTime: 15_000,
    retry: 1,
  })

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: globalKeys.services })
  }

  return { servicesQuery, refresh }
}

export const useGlobalNetwork = () => {
  const queryClient = useQueryClient()

  const networkQuery = useQuery({
    queryKey: globalKeys.network,
    queryFn: fetchGlobalNetwork,
    staleTime: 30_000,
    retry: 1,
  })

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: globalKeys.network })
  }

  return { networkQuery, refresh }
}

export const useGlobalFeatures = () => {
  const queryClient = useQueryClient()

  const featuresQuery = useQuery({
    queryKey: globalKeys.features,
    queryFn: fetchGlobalFeatures,
    staleTime: 30_000,
    retry: 1,
  })

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: globalKeys.features })
  }

  return { featuresQuery, refresh }
}

export const useGlobalFsIndex = () => {
  const queryClient = useQueryClient()

  const fsIndexQuery = useQuery({
    queryKey: globalKeys.fsIndex,
    queryFn: fetchGlobalFsIndex,
    staleTime: 15_000,
    retry: 1,
  })

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: globalKeys.fsIndex })
  }

  const mountDecisionMutation = useMutation({
    mutationFn: ({
      hostId,
      body,
    }: {
      hostId: string
      body: FsIndexMountDecisionBody
    }) => setFsIndexMountDecision(body, hostId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: globalKeys.fsIndex })
      void queryClient.invalidateQueries({ queryKey: ["fs-index"] })
      void queryClient.invalidateQueries({ queryKey: ["files"] })
    },
  })

  return { fsIndexQuery, refresh, mountDecisionMutation }
}

export const useGlobalTools = () => {
  const queryClient = useQueryClient()

  const toolsQuery = useQuery({
    queryKey: globalKeys.tools,
    queryFn: fetchGlobalTools,
    staleTime: 15_000,
    retry: 1,
  })

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: globalKeys.tools })
  }

  return { toolsQuery, refresh }
}
