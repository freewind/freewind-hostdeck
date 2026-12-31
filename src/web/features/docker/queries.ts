import type { DockerVmLogFile } from "@shared/api-contract"
import {
  fetchDockerColimaStatus,
  fetchDockerContainerLogs,
  fetchDockerContainers,
  fetchDockerImages,
  fetchDockerNetworks,
  fetchDockerOverview,
  fetchDockerVmLogs,
  fetchDockerVms,
  fetchDockerVolumes,
} from "@shared/client-api"
import { useQuery } from "@tanstack/react-query"
import { afterSettledRefetch } from "@web/lib/refetch-interval"

/**
 * 概览轮询间隔：Colima 状态与各项计数都不需要秒级刷新，
 * 每次概览都会真跑一次 colima status，太密会把机器拖慢。
 */
export const DOCKER_OVERVIEW_INTERVAL_MS = 10_000

/** 日志默认只取末尾若干行，避免一次拉回整个容器的历史输出。 */
export const DOCKER_LOG_TAIL_DEFAULT = 200

const profileKey = (profile?: string): string => profile?.trim() || "default"

/** 按域与参数组织查询键：参数必须进 key，避免不同参数共享缓存。 */
export const dockerKeys = {
  overview: (profile?: string) =>
    ["docker", "overview", profileKey(profile)] as const,
  colima: (profile?: string) =>
    ["docker", "colima", profileKey(profile)] as const,
  vms: ["docker", "vms"] as const,
  vmLogs: (kind: "colima" | "lima", name: string, file: DockerVmLogFile) =>
    ["docker", "vm-logs", kind, name, file] as const,
  containers: (profile?: string) =>
    ["docker", "containers", profileKey(profile)] as const,
  hostContainersAll: ["docker", "host"] as const,
  hostContainers: (hostId: string) =>
    ["docker", "host", hostId, "containers"] as const,
  images: (profile?: string) =>
    ["docker", "images", profileKey(profile)] as const,
  volumes: (profile?: string) =>
    ["docker", "volumes", profileKey(profile)] as const,
  networks: (profile?: string) =>
    ["docker", "networks", profileKey(profile)] as const,
  logs: (containerId: string, tail: number, profile?: string) =>
    ["docker", "logs", profileKey(profile), containerId, tail] as const,
}

export const useDockerOverviewQuery = (profile?: string) =>
  useQuery({
    queryKey: dockerKeys.overview(profile),
    queryFn: () => fetchDockerOverview(profile),
    refetchInterval: afterSettledRefetch(DOCKER_OVERVIEW_INTERVAL_MS),
  })

export const useDockerColimaQuery = (profile?: string) =>
  useQuery({
    queryKey: dockerKeys.colima(profile),
    queryFn: () => fetchDockerColimaStatus(profile),
    refetchInterval: afterSettledRefetch(DOCKER_OVERVIEW_INTERVAL_MS),
  })

export const useDockerVmsQuery = () =>
  useQuery({
    queryKey: dockerKeys.vms,
    queryFn: fetchDockerVms,
    refetchInterval: afterSettledRefetch(DOCKER_OVERVIEW_INTERVAL_MS),
  })

export const useDockerVmLogsQuery = (
  kind: "colima" | "lima" | null,
  name: string,
  file: DockerVmLogFile | null
) =>
  useQuery({
    queryKey: dockerKeys.vmLogs(kind ?? "colima", name, file ?? "serial.log"),
    queryFn: () =>
      fetchDockerVmLogs({
        kind: kind ?? "colima",
        name,
        file: file ?? "serial.log",
      }),
    enabled: kind !== null && name.length > 0 && file !== null,
    refetchInterval: false,
  })

export const useDockerContainersQuery = (profile?: string) =>
  useQuery({
    queryKey: dockerKeys.containers(profile),
    queryFn: () => fetchDockerContainers(undefined, profile),
  })

export const useDockerImagesQuery = (profile?: string) =>
  useQuery({
    queryKey: dockerKeys.images(profile),
    queryFn: () => fetchDockerImages(profile),
  })

export const useDockerVolumesQuery = (profile?: string) =>
  useQuery({
    queryKey: dockerKeys.volumes(profile),
    queryFn: () => fetchDockerVolumes(profile),
  })

export const useDockerNetworksQuery = (profile?: string) =>
  useQuery({
    queryKey: dockerKeys.networks(profile),
    queryFn: () => fetchDockerNetworks(profile),
  })

/**
 * 日志查询不轮询：日志会一直增长，定时拉取既费机器又难读；
 * 由用户手动重新读取，或由容器列表的变化触发。
 */
export const useDockerContainerLogsQuery = (
  containerId: string,
  tail: number = DOCKER_LOG_TAIL_DEFAULT,
  profile?: string
) =>
  useQuery({
    queryKey: dockerKeys.logs(containerId, tail, profile),
    queryFn: () => fetchDockerContainerLogs({ containerId, tail, profile }),
    enabled: containerId.length > 0,
    refetchInterval: false,
  })
