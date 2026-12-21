import type { HostStore } from "@server/hosts/store"
import { collectPortBindings } from "@server/ports/scanner"
import type {
  GlobalPortEntry,
  GlobalPortsHost,
  GlobalPortsResponse,
  PortBinding,
} from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import { buildProxyTargetUrl, LOCAL_HOST_ID } from "@shared/hosts"

const REMOTE_PORTS_TIMEOUT_MS = 10_000

const isExposedAddress = (raw: string): boolean => {
  const addr = raw.trim()
  if (!addr || addr === "*" || addr === "0.0.0.0" || addr === "::") return true
  if (addr === "[::]" || addr.startsWith("*:") || addr.startsWith("0.0.0.0:")) {
    return true
  }
  return false
}

const isLocalOnlyAddress = (raw: string): boolean => {
  const addr = raw.trim()
  return (
    addr.startsWith("127.") ||
    addr === "::1" ||
    addr === "[::1]" ||
    addr.startsWith("localhost")
  )
}

/** 仅保留监听套接字，按 (protocol, port) 去重；同一端口既有全网卡又有回环时优先展示全网卡。 */
export const summarizeListeningPorts = (
  bindings: PortBinding[]
): GlobalPortEntry[] => {
  const map = new Map<string, GlobalPortEntry>()
  for (const item of bindings) {
    if (item.state !== "LISTEN" && item.state !== "UDP") continue
    const key = `${item.protocol}:${item.port}`
    const exposed = isExposedAddress(item.address)
    const existing = map.get(key)
    if (!existing) {
      map.set(key, {
        port: item.port,
        protocol: item.protocol,
        processName: item.processName || "—",
        address: item.address || "*",
        exposed,
      })
    } else if (exposed && !existing.exposed) {
      existing.exposed = true
      existing.address = item.address || "*"
      if (item.processName) existing.processName = item.processName
    } else if (
      !existing.exposed &&
      isLocalOnlyAddress(existing.address) &&
      !isLocalOnlyAddress(item.address)
    ) {
      existing.address = item.address
    }
  }
  return [...map.values()].sort((a, b) => {
    if (a.port !== b.port) return a.port - b.port
    return a.protocol.localeCompare(b.protocol)
  })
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

const fetchRemotePorts = async (
  host: string,
  port: number
): Promise<PortBinding[]> => {
  const url = buildProxyTargetUrl(host, port, ApiPath.portsBindings)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REMOTE_PORTS_TIMEOUT_MS)
  try {
    const res = await fetch(url, {
      method: "GET",
      signal: controller.signal,
    })
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`)
    }
    const body = (await res.json()) as { bindings?: PortBinding[] }
    return Array.isArray(body.bindings) ? body.bindings : []
  } finally {
    clearTimeout(timer)
  }
}

export const collectGlobalPorts = async (
  hostStore: HostStore
): Promise<GlobalPortsResponse> => {
  const localSettings = hostStore.getLocalSettings()
  const remoteHosts = hostStore.listRemoteHosts().filter((item) => item.enabled)

  const [localRes, ...remoteResults] = await Promise.allSettled([
    collectPortBindings(),
    ...remoteHosts.map((host) => fetchRemotePorts(host.host, host.port)),
  ])

  const hosts: GlobalPortsHost[] = [
    {
      id: LOCAL_HOST_ID,
      name: localSettings.displayName,
      isLocal: true,
      hostAddress: null,
      reachable: localRes.status === "fulfilled",
      error:
        localRes.status === "rejected" ? formatError(localRes.reason) : null,
      ports:
        localRes.status === "fulfilled"
          ? summarizeListeningPorts(localRes.value)
          : [],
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
        ports: summarizeListeningPorts(result.value),
      })
    } else {
      hosts.push({
        id: host.id,
        name: host.name,
        isLocal: false,
        hostAddress: `${host.host}:${host.port}`,
        reachable: false,
        error: formatError(result.reason),
        ports: [],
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
