import type {
  FsIndexMountDecisionBody,
  GlobalAlertAction,
  GlobalSelfDeploySyncBody,
} from "@shared/api-contract"
import {
  buildSelfDeployBundleOnHost,
  fetchGlobalFeatures,
  fetchGlobalFsIndex,
  fetchGlobalHardware,
  fetchGlobalNetwork,
  fetchGlobalOverview,
  fetchGlobalPorts,
  fetchGlobalSelfDeploy,
  fetchGlobalServices,
  fetchGlobalTools,
  fetchLatestSelfDeployJob,
  fetchWireguardTopology,
  restartWireguardInterfaceOnHost,
  restartXrayServiceOnHost,
  setFsIndexMountDecision,
  startGlobalSelfDeploySync,
  unbanFail2banIpOnHost,
} from "@shared/client-api"
import { describeError } from "@shared/format"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef } from "react"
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
  selfDeploy: ["global", "self-deploy"] as const,
  selfDeployLatestJob: ["global", "self-deploy", "latest-job"] as const,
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

export const useGlobalSelfDeploy = () => {
  const queryClient = useQueryClient()
  const prevJobStatusRef = useRef<string | null>(null)

  const selfDeployQuery = useQuery({
    queryKey: globalKeys.selfDeploy,
    queryFn: fetchGlobalSelfDeploy,
    staleTime: 10_000,
    retry: 1,
  })

  const latestJobQuery = useQuery({
    queryKey: globalKeys.selfDeployLatestJob,
    queryFn: fetchLatestSelfDeployJob,
    retry: 1,
    refetchInterval: (query) => {
      const job = query.state.data?.job
      if (job?.status === "running") return 1_000
      return false
    },
  })

  const jobStatus = latestJobQuery.data?.job?.status ?? null
  const isJobRunning = jobStatus === "running"

  useEffect(() => {
    const prev = prevJobStatusRef.current
    prevJobStatusRef.current = jobStatus
    if (prev === "running" && jobStatus && jobStatus !== "running") {
      void queryClient.invalidateQueries({ queryKey: globalKeys.selfDeploy })
      void queryClient.invalidateQueries({ queryKey: globalKeys.overview })
    }
  }, [jobStatus, queryClient])

  const buildMutation = useMutation({
    mutationFn: (hostId: string) => buildSelfDeployBundleOnHost(hostId),
    onSuccess: (info) => {
      toast.success(
        `已构建单文件包${info.bundleVersion ? `（${info.bundleVersion}）` : ""}`
      )
      void queryClient.invalidateQueries({ queryKey: globalKeys.selfDeploy })
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })

  const syncMutation = useMutation({
    mutationFn: (body: GlobalSelfDeploySyncBody) =>
      startGlobalSelfDeploySync(body),
    onSuccess: (job) => {
      toast.success(
        `已启动同步任务，正在向 ${job.targets.length} 台主机分发 hostdeck.mjs`
      )
      queryClient.setQueryData(globalKeys.selfDeployLatestJob, { job })
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: globalKeys.selfDeploy })
    void queryClient.invalidateQueries({
      queryKey: globalKeys.selfDeployLatestJob,
    })
  }

  return {
    selfDeployQuery,
    latestJobQuery,
    buildMutation,
    syncMutation,
    refresh,
    isJobRunning,
  }
}
