import type { HostStore } from "@server/hosts/store"
import { buildServerConfigResponse } from "@server/server-config/service"
import type {
  GlobalFeaturesHost,
  GlobalFeaturesResponse,
  ServerConfigResponse,
} from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import { buildProxyTargetUrl, LOCAL_HOST_ID } from "@shared/hosts"

const REMOTE_TIMEOUT_MS = 8_000

const toHostResult = (
  base: Pick<GlobalFeaturesHost, "id" | "name" | "isLocal" | "hostAddress">,
  data: ServerConfigResponse
): GlobalFeaturesHost => ({
  ...base,
  reachable: true,
  error: null,
  osLabel: data.osLabel,
  platform: data.platform,
  homeDir: data.homeDir,
  features: data.features.map((f) => ({
    key: f.key,
    label: f.label,
    available: f.available,
    enabled: f.enabled,
    reason: f.reason,
  })),
})

const emptyFeaturesHost = (
  base: Pick<GlobalFeaturesHost, "id" | "name" | "isLocal" | "hostAddress">,
  reachable: boolean,
  error: string
): GlobalFeaturesHost => ({
  ...base,
  reachable,
  error,
  osLabel: null,
  platform: null,
  homeDir: null,
  features: [],
})

const formatError = (error: unknown): string => {
  if (error instanceof Error) {
    if (error.name === "AbortError" || error.name === "TimeoutError") {
      return "连接超时"
    }
    return error.message
  }
  return "无法连接"
}

const fetchRemoteFeatures = async (host: {
  id: string
  name: string
  host: string
  port: number
}): Promise<GlobalFeaturesHost> => {
  const base = {
    id: host.id,
    name: host.name,
    isLocal: false,
    hostAddress: `${host.host}:${host.port}`,
  }
  const url = buildProxyTargetUrl(host.host, host.port, ApiPath.serverConfig)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REMOTE_TIMEOUT_MS)
  try {
    const res = await fetch(url, { method: "GET", signal: controller.signal })
    if (!res.ok) return emptyFeaturesHost(base, true, `HTTP ${res.status}`)
    const data = (await res.json()) as ServerConfigResponse
    return toHostResult(base, data)
  } catch (error) {
    return emptyFeaturesHost(base, false, formatError(error))
  } finally {
    clearTimeout(timer)
  }
}

export const collectGlobalFeatures = async (
  hostStore: HostStore
): Promise<GlobalFeaturesResponse> => {
  const local = hostStore.getLocalSettings()
  const remotes = hostStore.listRemoteHosts().filter((item) => item.enabled)
  const localBase = {
    id: LOCAL_HOST_ID,
    name: local.displayName,
    isLocal: true,
    hostAddress: null,
  }

  let localEntry: GlobalFeaturesHost
  try {
    localEntry = toHostResult(localBase, buildServerConfigResponse())
  } catch (error) {
    localEntry = emptyFeaturesHost(localBase, true, formatError(error))
  }

  const remoteRes = await Promise.allSettled(
    remotes.map((host) => fetchRemoteFeatures(host))
  )

  const hosts: GlobalFeaturesHost[] = [localEntry]
  for (const [index, result] of remoteRes.entries()) {
    const remote = remotes[index]
    if (!remote) continue
    if (result.status === "fulfilled") {
      hosts.push(result.value)
    } else {
      hosts.push(
        emptyFeaturesHost(
          {
            id: remote.id,
            name: remote.name,
            isLocal: false,
            hostAddress: `${remote.host}:${remote.port}`,
          },
          false,
          formatError(result.reason)
        )
      )
    }
  }

  hosts.sort((a, b) => {
    if (a.isLocal !== b.isLocal) return a.isLocal ? -1 : 1
    if (a.reachable !== b.reachable) return a.reachable ? -1 : 1
    return a.name.localeCompare(b.name)
  })

  return {
    sampledAt: Date.now(),
    hosts,
  }
}
