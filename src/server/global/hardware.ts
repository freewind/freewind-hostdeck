import { collectHardwareOverview } from "@server/hardware/collect"
import type { HostStore } from "@server/hosts/store"
import type {
  GlobalHardwareHost,
  GlobalHardwareResponse,
  HardwareOverview,
} from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import { buildProxyTargetUrl, LOCAL_HOST_ID } from "@shared/hosts"

const REMOTE_HARDWARE_TIMEOUT_MS = 10_000

const formatError = (error: unknown): string => {
  if (error instanceof Error) {
    if (error.name === "AbortError" || error.name === "TimeoutError") {
      return "连接超时"
    }
    return error.message
  }
  return "无法连接"
}

const fetchRemoteHardware = async (
  host: string,
  port: number
): Promise<HardwareOverview> => {
  const url = buildProxyTargetUrl(host, port, ApiPath.hardwareOverview)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REMOTE_HARDWARE_TIMEOUT_MS)
  try {
    const res = await fetch(url, {
      method: "GET",
      signal: controller.signal,
    })
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`)
    }
    return (await res.json()) as HardwareOverview
  } finally {
    clearTimeout(timer)
  }
}

export const collectGlobalHardware = async (
  hostStore: HostStore
): Promise<GlobalHardwareResponse> => {
  const localSettings = hostStore.getLocalSettings()
  const remoteHosts = hostStore.listRemoteHosts().filter((item) => item.enabled)

  const [localRes, ...remoteResults] = await Promise.allSettled([
    collectHardwareOverview(),
    ...remoteHosts.map((host) => fetchRemoteHardware(host.host, host.port)),
  ])

  const hosts: GlobalHardwareHost[] = [
    {
      id: LOCAL_HOST_ID,
      name: localSettings.displayName,
      isLocal: true,
      hostAddress: null,
      reachable: localRes.status === "fulfilled",
      error:
        localRes.status === "rejected" ? formatError(localRes.reason) : null,
      hardware: localRes.status === "fulfilled" ? localRes.value : null,
    },
  ]

  for (const [index, result] of remoteResults.entries()) {
    const host = remoteHosts[index]
    if (!host) continue
    if (result.status === "fulfilled") {
      hosts.push({
        id: host.id,
        name: host.name,
        isLocal: false,
        hostAddress: `${host.host}:${host.port}`,
        reachable: true,
        error: null,
        hardware: result.value,
      })
    } else {
      hosts.push({
        id: host.id,
        name: host.name,
        isLocal: false,
        hostAddress: `${host.host}:${host.port}`,
        reachable: false,
        error: formatError(result.reason),
        hardware: null,
      })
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
