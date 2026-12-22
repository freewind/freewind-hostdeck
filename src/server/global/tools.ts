import { fetchRemoteJsonWithRelay } from "@server/hosts/relay"
import type { HostStore } from "@server/hosts/store"
import { collectToolsOverview } from "@server/tools/service"
import type {
  GlobalToolsHost,
  GlobalToolsResponse,
  ToolsOverview,
} from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import { buildProxyTargetUrl, LOCAL_HOST_ID } from "@shared/hosts"

const REMOTE_TIMEOUT_MS = 12_000

const formatError = (error: unknown): string => {
  if (error instanceof Error) {
    if (error.name === "AbortError" || error.name === "TimeoutError") {
      return "连接超时"
    }
    return error.message
  }
  return "无法连接"
}

const isNetworkFailure = (error: unknown): boolean => {
  if (!(error instanceof Error)) return true
  return (
    error.name === "AbortError" ||
    error.name === "TimeoutError" ||
    error.name === "TypeError"
  )
}

const fetchRemoteTools = async (
  hostStore: HostStore,
  host: {
    id: string
    name: string
    host: string
    port: number
  }
): Promise<GlobalToolsHost> => {
  const base = {
    id: host.id,
    name: host.name,
    isLocal: false,
    hostAddress: `${host.host}:${host.port}`,
  }
  const url = buildProxyTargetUrl(host.host, host.port, ApiPath.toolsOverview)
  try {
    const result = await fetchRemoteJsonWithRelay<ToolsOverview>(
      hostStore,
      url,
      REMOTE_TIMEOUT_MS
    )
    if (result.data !== null) {
      return {
        ...base,
        reachable: true,
        error: null,
        overview: result.data,
      }
    }
    return {
      ...base,
      reachable: true,
      error:
        result.status === 404
          ? "常用工具接口不存在（可能版本较旧）"
          : `HTTP ${result.status}`,
      overview: null,
    }
  } catch (error) {
    return {
      ...base,
      reachable: !isNetworkFailure(error),
      error: formatError(error),
      overview: null,
    }
  }
}

export const collectGlobalTools = async (
  hostStore: HostStore,
  collectLocal: () => Promise<ToolsOverview> = collectToolsOverview
): Promise<GlobalToolsResponse> => {
  const local = hostStore.getLocalSettings()
  const remotes = hostStore.listRemoteHosts().filter((item) => item.enabled)
  const localBase = {
    id: LOCAL_HOST_ID,
    name: local.displayName,
    isLocal: true,
    hostAddress: null,
  }

  const [localRes, ...remoteRes] = await Promise.allSettled([
    collectLocal(),
    ...remotes.map((host) => fetchRemoteTools(hostStore, host)),
  ])

  const hosts: GlobalToolsHost[] = [
    localRes.status === "fulfilled"
      ? {
          ...localBase,
          reachable: true,
          error: null,
          overview: localRes.value,
        }
      : {
          ...localBase,
          reachable: true,
          error: formatError(localRes.reason),
          overview: null,
        },
  ]

  for (const [index, result] of remoteRes.entries()) {
    const remote = remotes[index]
    if (!remote) continue
    if (result.status === "fulfilled") {
      hosts.push(result.value)
    } else {
      hosts.push({
        id: remote.id,
        name: remote.name,
        isLocal: false,
        hostAddress: `${remote.host}:${remote.port}`,
        reachable: false,
        error: formatError(result.reason),
        overview: null,
      })
    }
  }

  return {
    sampledAt: Date.now(),
    hosts: hostStore.sortWithLocal(hosts, local, remotes),
  }
}
