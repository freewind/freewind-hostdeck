import type { HostStore } from "@server/hosts/store"
import { listSystemServices } from "@server/system-services/service"
import type {
  GlobalServiceEntry,
  GlobalServicesHost,
  GlobalServicesResponse,
  ServicesResponse,
} from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import { buildProxyTargetUrl, LOCAL_HOST_ID } from "@shared/hosts"

const REMOTE_TIMEOUT_MS = 10_000

const normalizeServiceKey = (label: string): { key: string; label: string } => {
  const trimmed = label.trim()
  const key = trimmed.endsWith(".service")
    ? trimmed.slice(0, -".service".length)
    : trimmed
  return { key, label: trimmed }
}

const toEntries = (res: ServicesResponse): GlobalServiceEntry[] => {
  const map = new Map<string, GlobalServiceEntry>()
  for (const svc of res.services) {
    const { key, label } = normalizeServiceKey(svc.label)
    const existing = map.get(key)
    // 同名服务优先保留运行中/异常态，避免多个 plist/unit 互相覆盖
    if (
      existing &&
      (existing.state === "running" || existing.state === "failed") &&
      svc.state !== "running" &&
      svc.state !== "failed"
    ) {
      continue
    }
    map.set(key, {
      key,
      label,
      domain: svc.domain,
      state: svc.state,
      loaded: svc.loaded,
      listeningPorts: svc.listeningPorts,
    })
  }
  return [...map.values()].sort((a, b) => a.key.localeCompare(b.key))
}

const formatError = (error: unknown): string => {
  if (error instanceof Error) {
    if (error.name === "AbortError" || error.name === "TimeoutError") {
      return "连接超时"
    }
    return error.message
  }
  return "无法连接"
}

const fetchRemoteServices = async (host: {
  id: string
  name: string
  host: string
  port: number
}): Promise<GlobalServicesHost> => {
  const hostAddress = `${host.host}:${host.port}`
  const url = buildProxyTargetUrl(host.host, host.port, ApiPath.systemServices)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REMOTE_TIMEOUT_MS)
  try {
    const res = await fetch(url, { method: "GET", signal: controller.signal })
    if (!res.ok) {
      return {
        id: host.id,
        name: host.name,
        isLocal: false,
        hostAddress,
        reachable: true,
        error: `HTTP ${res.status}`,
        services: [],
      }
    }
    const data = (await res.json()) as ServicesResponse
    return {
      id: host.id,
      name: host.name,
      isLocal: false,
      hostAddress,
      reachable: true,
      error: null,
      services: toEntries(data),
    }
  } catch (error) {
    return {
      id: host.id,
      name: host.name,
      isLocal: false,
      hostAddress,
      reachable: false,
      error: formatError(error),
      services: [],
    }
  } finally {
    clearTimeout(timer)
  }
}

export const collectGlobalServices = async (
  hostStore: HostStore
): Promise<GlobalServicesResponse> => {
  const local = hostStore.getLocalSettings()
  const remotes = hostStore.listRemoteHosts().filter((item) => item.enabled)

  const [localRes, ...remoteRes] = await Promise.allSettled([
    listSystemServices(),
    ...remotes.map((host) => fetchRemoteServices(host)),
  ])

  const hosts: GlobalServicesHost[] = [
    localRes.status === "fulfilled"
      ? {
          id: LOCAL_HOST_ID,
          name: local.displayName,
          isLocal: true,
          hostAddress: null,
          reachable: true,
          error: null,
          services: toEntries(localRes.value),
        }
      : {
          id: LOCAL_HOST_ID,
          name: local.displayName,
          isLocal: true,
          hostAddress: null,
          reachable: true,
          error: formatError(localRes.reason),
          services: [],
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
        services: [],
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
