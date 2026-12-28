import type {
  FsIndexMountDecisionBody,
  GlobalAlertAction,
  GlobalDataSyncExecuteBody,
  GlobalSelfDeploySyncBody,
  SelfDeployBuildTarget,
  UpdateGlobalMenuLayoutBody,
} from "@shared/api-contract"
import {
  buildSelfDeployBundleOnHost,
  executeGlobalDataSync,
  fetchGlobalDataSync,
  fetchGlobalFeatures,
  fetchGlobalFsIndex,
  fetchGlobalHardware,
  fetchGlobalMenuLayout,
  fetchGlobalNetwork,
  fetchGlobalOverview,
  fetchGlobalPorts,
  fetchGlobalSelfDeploy,
  fetchGlobalServices,
  fetchGlobalStore,
  fetchGlobalTools,
  fetchLatestSelfDeployJob,
  fetchWireguardTopology,
  restartWireguardInterfaceOnHost,
  restartXrayServiceOnHost,
  setFsIndexMountDecision,
  startGlobalSelfDeploySync,
  unbanFail2banIpOnHost,
  updateGlobalMenuLayout,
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
  menuLayout: ["global", "menu-layout"] as const,
  fsIndex: ["global", "fs-index"] as const,
  store: ["global", "store"] as const,
  tools: ["global", "tools"] as const,
  topology: ["global", "topology"] as const,
  selfDeploy: ["global", "self-deploy"] as const,
  selfDeployLatestJob: ["global", "self-deploy", "latest-job"] as const,
  dataSync: ["global", "data-sync"] as const,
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

export const useGlobalStore = () => {
  const queryClient = useQueryClient()

  const storeQuery = useQuery({
    queryKey: globalKeys.store,
    queryFn: fetchGlobalStore,
    staleTime: 15_000,
    retry: 1,
  })

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: globalKeys.store })
    void queryClient.invalidateQueries({ queryKey: ["store"] })
  }

  return { storeQuery, refresh }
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

  const latestJob = latestJobQuery.data?.job ?? null
  const jobStatus = latestJob?.status ?? null
  const isJobRunning = jobStatus === "running"

  useEffect(() => {
    const prev = prevJobStatusRef.current
    prevJobStatusRef.current = jobStatus
    if (prev === "running" && jobStatus && jobStatus !== "running") {
      if (jobStatus === "succeeded") {
        toast.success(
          `已完成程序部署（${latestJob?.targets.length ?? 0} 台主机）`
        )
      } else if (jobStatus === "partial") {
        toast.warning("部分主机部署成功，请检查失败项")
      } else {
        toast.error(
          latestJob?.error ? `程序部署失败：${latestJob.error}` : "程序部署失败"
        )
      }
      void queryClient.invalidateQueries({ queryKey: globalKeys.selfDeploy })
      void queryClient.invalidateQueries({ queryKey: globalKeys.overview })
    }
  }, [jobStatus, latestJob, queryClient])

  const buildMutation = useMutation({
    mutationFn: ({
      hostId,
      target,
    }: {
      hostId: string
      target: SelfDeployBuildTarget
    }) => buildSelfDeployBundleOnHost(hostId, target),
    onSuccess: (info, variables) => {
      const label =
        variables.target === "android"
          ? `已构建 Android APK${info.androidApkVersion ? `（${info.androidApkVersion}）` : ""}`
          : variables.target === "all"
            ? "已完成服务端与 Android 全部构建"
            : `已构建单文件包${info.bundleVersion ? `（${info.bundleVersion}）` : ""}`
      toast.success(label)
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

export const useGlobalDataSync = () => {
  const queryClient = useQueryClient()

  const dataSyncQuery = useQuery({
    queryKey: globalKeys.dataSync,
    queryFn: fetchGlobalDataSync,
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchOnMount: false,
    refetchInterval: false,
    retry: false,
  })

  const executeMutation = useMutation({
    mutationFn: (body: GlobalDataSyncExecuteBody) =>
      executeGlobalDataSync(body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: globalKeys.dataSync })
      void queryClient.invalidateQueries({ queryKey: ["password-vault"] })
      void queryClient.invalidateQueries({ queryKey: ["accounts"] })
    },
  })

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: globalKeys.dataSync })
  }

  return {
    dataSyncQuery,
    executeMutation,
    refresh,
  }
}

export const useGlobalMenuLayout = () => {
  const queryClient = useQueryClient()

  const menuLayoutQuery = useQuery({
    queryKey: globalKeys.menuLayout,
    queryFn: fetchGlobalMenuLayout,
    staleTime: 60_000,
    retry: 1,
  })

  const updateMutation = useMutation({
    mutationFn: (body: UpdateGlobalMenuLayoutBody) =>
      updateGlobalMenuLayout(body),
    onSuccess: (res) => {
      queryClient.setQueryData(globalKeys.menuLayout, { layout: res.layout })
      if (res.failedHosts.length === 0) {
        const synced = res.syncedHosts.length
        toast.success(
          synced > 0
            ? `已保存全局菜单布局并同步到 ${synced} 台主机`
            : "已保存全局菜单布局"
        )
      } else {
        toast.warning(
          `已保存（同步成功 ${res.syncedHosts.length} 台，失败/跳过 ${res.failedHosts.length} 台）`
        )
      }
    },
    onError: (error) => {
      toast.error(describeError(error))
    },
  })

  return { menuLayoutQuery, updateMutation }
}
