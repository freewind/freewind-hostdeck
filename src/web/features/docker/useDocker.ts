import {
  type ActionResponse,
  type DockerColimaStatus,
  type DockerContainer,
  type DockerContainerCommitBody,
  type DockerContainerCreateBody,
  type DockerContainerCreated,
  type DockerImage,
  type DockerImageTagBody,
  type DockerNetwork,
  type DockerOverview,
  type DockerRestartPolicy,
  type DockerVolume,
  TASK_KINDS,
} from "@shared/api-contract"
import {
  actOnDockerColima,
  actOnDockerContainer,
  commitDockerContainer,
  createDockerContainer,
  pullDockerImage,
  removeDockerContainer,
  removeDockerImage,
  removeDockerNetwork,
  removeDockerVolume,
  tagDockerImage,
  updateDockerColimaAutoStart,
  updateDockerContainerRestartPolicy,
} from "@shared/client-api"
import { describeError, formatTimestamp } from "@shared/format"
import {
  dockerColimaTaskTarget,
  dockerContainerTaskTarget,
  dockerImageTaskTarget,
  dockerNetworkTaskTarget,
  dockerVolumeTaskTarget,
} from "@shared/task-targets"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import type { ContainerAction, DangerAction } from "@web/features/docker/labels"
import {
  dockerKeys,
  useDockerContainersQuery,
  useDockerImagesQuery,
  useDockerNetworksQuery,
  useDockerOverviewQuery,
  useDockerVmsQuery,
  useDockerVolumesQuery,
} from "@web/features/docker/queries"
import { registerTaskCompletion } from "@web/features/tasks/completion"
import { useTaskAction } from "@web/hooks/use-task-action"
import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"

/** Colima 的展示状态：未安装与未运行要分开，处理方式完全不同。 */
export const colimaStateOf = (
  colima: DockerColimaStatus
): "running" | "stopped" | "missing" => {
  if (!colima.installed) return "missing"
  return colima.running ? "running" : "stopped"
}

export type DockerPageModel = {
  overview: DockerOverview | null
  /** 首次加载中（还没有任何数据可渲染） */
  isLoading: boolean
  /** 后台刷新中（已有旧数据） */
  isRefreshing: boolean
  /** 持续错误：在页面上展示，不用 toast 代替 */
  error: string | null
  /** 数据时间：历史快照必须标明时间 */
  sampledAt: string | null
  updatedAt: number
  refresh: () => void
}

/** 概览页的数据编排（绑定当前选中的 Colima profile）。 */
export const useDocker = (profile?: string): DockerPageModel => {
  const query = useDockerOverviewQuery(profile)
  const overview = query.data ?? null

  return {
    overview,
    isLoading: query.isPending,
    isRefreshing: query.isFetching && !query.isPending,
    error: query.isError ? describeError(query.error) : null,
    sampledAt: overview ? formatTimestamp(overview.checkedAt / 1000) : null,
    updatedAt: query.dataUpdatedAt,
    refresh: () => {
      void query.refetch()
    },
  }
}

/**
 * Docker 写操作可能改变任何一类资源（容器/镜像/卷/网络/虚拟机）与概览计数，
 * 因此统一失效整个 docker 前缀的只读查询；日志键也在前缀内，随页面挂载情况刷新。
 *
 * registerTaskCompletion 是同一 kind 覆盖注册：只能有一处注册，避免后注册的覆盖前者。
 */
export const useDockerCacheRefresh = (): (() => void) => {
  const queryClient = useQueryClient()
  const refresh = useCallback((): void => {
    void queryClient.invalidateQueries({ queryKey: ["docker"] })
  }, [queryClient])

  useEffect(() => {
    // 同一 kind 只能注册一处：Docker 的两种任务种类都在这里统一登记
    registerTaskCompletion(TASK_KINDS.dockerAction, refresh)
    registerTaskCompletion(TASK_KINDS.dockerColimaAction, refresh)
  }, [refresh])

  return refresh
}

export type ImageActionInput = {
  image: string
  action: "pull" | "remove"
  /** 只对删除有意义：被容器引用时必须显式 force 才强删 */
  force?: boolean
}

export const useDockerImages = (profile?: string) => {
  const queryClient = useQueryClient()
  const query = useDockerImagesQuery(profile)
  const refresh = useDockerCacheRefresh()
  const [pendingRemove, setPendingRemove] = useState<DockerImage | null>(null)
  const [pendingRename, setPendingRename] = useState<DockerImage | null>(null)
  const [pullOpen, setPullOpen] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [renameFailure, setRenameFailure] = useState<string | null>(null)

  const action = useTaskAction<ActionResponse, ImageActionInput>({
    kind: TASK_KINDS.dockerAction,
    target: (payload) => dockerImageTaskTarget(payload.image),
    run: async (requestId, payload) => {
      setFailure(null)
      try {
        return payload.action === "remove"
          ? await removeDockerImage(requestId, {
              profile,
              imageId: payload.image,
              force: payload.force,
            })
          : await pullDockerImage(requestId, { profile, image: payload.image })
      } catch (error) {
        setFailure(describeError(error))
        throw error
      }
    },
    onCompleted: (result) => {
      refresh()
      toast.success(result.message)
    },
  })

  const renameAction = useTaskAction<ActionResponse, DockerImageTagBody>({
    kind: TASK_KINDS.dockerAction,
    target: (payload) => dockerImageTaskTarget(payload.source),
    run: async (requestId, payload) => {
      setRenameFailure(null)
      try {
        return await tagDockerImage(requestId, { ...payload, profile })
      } catch (error) {
        setRenameFailure(describeError(error))
        throw error
      }
    },
    onCompleted: (result) => {
      refresh()
      setPendingRename(null)
      toast.success(result.message)
    },
    onAccepted: () => {
      refresh()
      setPendingRename(null)
    },
  })

  return {
    images: query.data?.images ?? [],
    unavailableMessage: query.data?.unavailableMessage ?? null,
    isLoading: query.isPending,
    isRefreshing: query.isFetching && !query.isPending,
    error: query.isError ? describeError(query.error) : null,
    action,
    renameAction,
    failure,
    renameFailure,
    clearFailure: (): void => setFailure(null),
    pendingRemove,
    requestRemove: (image: DockerImage): void => {
      setFailure(null)
      setPendingRemove(image)
    },
    cancelRemove: (): void => {
      setFailure(null)
      setPendingRemove(null)
    },
    pendingRename,
    requestRename: (image: DockerImage): void => {
      setRenameFailure(null)
      setPendingRename(image)
    },
    cancelRename: (): void => {
      setRenameFailure(null)
      setPendingRename(null)
    },
    pullOpen,
    openPull: (): void => {
      setFailure(null)
      setPullOpen(true)
    },
    closePull: (): void => {
      setFailure(null)
      setPullOpen(false)
    },
    refreshImages: (): void => {
      void queryClient.invalidateQueries({
        queryKey: dockerKeys.images(profile),
      })
    },
  }
}

export const useDockerCreateContainer = (
  options: {
    profile?: string
    onSubmitted?: (result?: DockerContainerCreated) => void
  } = {}
) => {
  const refresh = useDockerCacheRefresh()
  const [failure, setFailure] = useState<string | null>(null)

  const action = useTaskAction<
    DockerContainerCreated,
    DockerContainerCreateBody
  >({
    kind: TASK_KINDS.dockerAction,
    target: (body) => dockerContainerTaskTarget(body.name ?? body.image),
    run: async (requestId, body) => {
      setFailure(null)
      try {
        return await createDockerContainer(requestId, {
          ...body,
          profile: options.profile,
        })
      } catch (error) {
        setFailure(describeError(error))
        throw error
      }
    },
    onCompleted: (result) => {
      refresh()
      toast.success(result.message)
      options.onSubmitted?.(result)
    },
    onAccepted: () => {
      refresh()
      options.onSubmitted?.()
    },
  })

  return {
    action,
    failure,
    clearFailure: (): void => setFailure(null),
  }
}

export const useDockerCommitContainer = (
  options: { profile?: string; onSubmitted?: () => void } = {}
) => {
  const refresh = useDockerCacheRefresh()
  const [failure, setFailure] = useState<string | null>(null)

  const action = useTaskAction<ActionResponse, DockerContainerCommitBody>({
    kind: TASK_KINDS.dockerAction,
    target: (body) => dockerContainerTaskTarget(body.containerId),
    run: async (requestId, body) => {
      setFailure(null)
      try {
        return await commitDockerContainer(requestId, {
          ...body,
          profile: options.profile,
        })
      } catch (error) {
        setFailure(describeError(error))
        throw error
      }
    },
    onCompleted: (result) => {
      refresh()
      toast.success(result.message)
      options.onSubmitted?.()
    },
    onAccepted: () => {
      refresh()
      options.onSubmitted?.()
    },
  })

  return {
    action,
    failure,
    clearFailure: (): void => setFailure(null),
  }
}

export type VolumeActionInput = { name: string }
export type NetworkActionInput = { networkId: string }

export const useDockerVolumes = (profile?: string) => {
  const query = useDockerVolumesQuery(profile)
  const refresh = useDockerCacheRefresh()
  const [pendingRemove, setPendingRemove] = useState<DockerVolume | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  const action = useTaskAction<ActionResponse, VolumeActionInput>({
    kind: TASK_KINDS.dockerAction,
    target: (payload) => dockerVolumeTaskTarget(payload.name),
    run: async (requestId, payload) => {
      setFailure(null)
      try {
        return await removeDockerVolume(requestId, {
          profile,
          name: payload.name,
        })
      } catch (error) {
        setFailure(describeError(error))
        throw error
      }
    },
    onCompleted: (result) => {
      refresh()
      toast.success(result.message)
    },
  })

  return {
    volumes: query.data?.volumes ?? [],
    unavailableMessage: query.data?.unavailableMessage ?? null,
    isLoading: query.isPending,
    error: query.isError ? describeError(query.error) : null,
    action,
    failure,
    clearFailure: (): void => setFailure(null),
    pendingRemove,
    requestRemove: (volume: DockerVolume): void => {
      setFailure(null)
      setPendingRemove(volume)
    },
    cancelRemove: (): void => {
      setFailure(null)
      setPendingRemove(null)
    },
  }
}

export const useDockerNetworks = (profile?: string) => {
  const query = useDockerNetworksQuery(profile)
  const refresh = useDockerCacheRefresh()
  const [pendingRemove, setPendingRemove] = useState<DockerNetwork | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  const action = useTaskAction<ActionResponse, NetworkActionInput>({
    kind: TASK_KINDS.dockerAction,
    target: (payload) => dockerNetworkTaskTarget(payload.networkId),
    run: async (requestId, payload) => {
      setFailure(null)
      try {
        return await removeDockerNetwork(requestId, {
          profile,
          networkId: payload.networkId,
        })
      } catch (error) {
        setFailure(describeError(error))
        throw error
      }
    },
    onCompleted: (result) => {
      refresh()
      toast.success(result.message)
    },
  })

  return {
    networks: query.data?.networks ?? [],
    unavailableMessage: query.data?.unavailableMessage ?? null,
    isLoading: query.isPending,
    error: query.isError ? describeError(query.error) : null,
    action,
    failure,
    clearFailure: (): void => setFailure(null),
    pendingRemove,
    requestRemove: (network: DockerNetwork): void => {
      setFailure(null)
      setPendingRemove(network)
    },
    cancelRemove: (): void => {
      setFailure(null)
      setPendingRemove(null)
    },
  }
}

export type ColimaActionInput = {
  action: "start" | "stop" | "restart"
  profile?: string
}

/** 虚拟机列表与多 profile Colima 控制编排。 */
export const useDockerVms = () => {
  const query = useDockerVmsQuery()
  const refresh = useDockerCacheRefresh()
  const [failure, setFailure] = useState<string | null>(null)

  const autoStartMutation = useMutation({
    mutationFn: (enabled: boolean) => updateDockerColimaAutoStart({ enabled }),
    onSuccess: (result) => {
      setFailure(null)
      refresh()
      toast.success(result.message)
    },
    onError: (error) => {
      setFailure(describeError(error))
    },
  })

  const action = useTaskAction<ActionResponse, ColimaActionInput>({
    kind: TASK_KINDS.dockerColimaAction,
    target: (payload) => dockerColimaTaskTarget(payload.profile),
    run: async (requestId, payload) => {
      setFailure(null)
      try {
        return await actOnDockerColima(requestId, {
          action: payload.action,
          profile: payload.profile,
        })
      } catch (error) {
        setFailure(describeError(error))
        throw error
      }
    },
    onCompleted: (result) => {
      refresh()
      toast.success(result.message)
    },
    onAccepted: () => {
      refresh()
    },
  })

  return {
    data: query.data ?? null,
    vms: query.data?.vms ?? [],
    isLoading: query.isPending,
    error: query.isError ? describeError(query.error) : null,
    action,
    autoStartBusy: autoStartMutation.isPending,
    setAutoStart: (enabled: boolean): void => {
      setFailure(null)
      autoStartMutation.mutate(enabled)
    },
    failure,
    clearFailure: (): void => setFailure(null),
  }
}

export type ContainerActionInput = {
  containerId: string
  action: ContainerAction
  /** 只对 stop/restart/remove 有意义；删除运行中的容器必须显式带 force */
  force?: boolean
}

export const useDockerContainers = (
  options: { profile?: string; onRestartPolicySubmitted?: () => void } = {}
) => {
  const profile = options.profile
  const query = useDockerContainersQuery(profile)
  const [pendingDanger, setPendingDanger] = useState<{
    container: DockerContainer
    action: DangerAction
  } | null>(null)

  const refresh = useDockerCacheRefresh()
  const [policyFailure, setPolicyFailure] = useState<string | null>(null)

  const action = useTaskAction<ActionResponse, ContainerActionInput>({
    kind: TASK_KINDS.dockerAction,
    target: (payload) => dockerContainerTaskTarget(payload.containerId),
    run: (requestId, payload) =>
      payload.action === "remove"
        ? removeDockerContainer(requestId, {
            profile,
            containerId: payload.containerId,
            force: payload.force,
          })
        : actOnDockerContainer(requestId, {
            profile,
            containerId: payload.containerId,
            action: payload.action,
            force: payload.force,
          }),
    onCompleted: (result) => {
      refresh()
      toast.success(result.message)
    },
  })

  const restartPolicyAction = useTaskAction<
    ActionResponse,
    { containerId: string; restartPolicy: DockerRestartPolicy }
  >({
    kind: TASK_KINDS.dockerAction,
    target: (payload) => dockerContainerTaskTarget(payload.containerId),
    run: async (requestId, payload) => {
      setPolicyFailure(null)
      try {
        return await updateDockerContainerRestartPolicy(requestId, {
          profile,
          ...payload,
        })
      } catch (error) {
        setPolicyFailure(describeError(error))
        throw error
      }
    },
    onCompleted: (result) => {
      refresh()
      toast.success(result.message)
      options.onRestartPolicySubmitted?.()
    },
    onAccepted: () => {
      refresh()
      options.onRestartPolicySubmitted?.()
    },
  })

  return {
    containers: query.data?.containers ?? [],
    skipped: query.data?.skipped ?? [],
    unavailableMessage: query.data?.unavailableMessage ?? null,
    isLoading: query.isPending,
    isRefreshing: query.isFetching && !query.isPending,
    error: query.isError ? describeError(query.error) : null,
    action,
    restartPolicyAction,
    policyFailure,
    clearPolicyFailure: (): void => setPolicyFailure(null),
    pendingDanger,
    requestDanger: (container: DockerContainer, danger: DangerAction): void =>
      setPendingDanger({ container, action: danger }),
    cancelDanger: (): void => setPendingDanger(null),
  }
}
