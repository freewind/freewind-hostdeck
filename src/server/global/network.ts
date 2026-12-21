import type { HostStore } from "@server/hosts/store"
import { collectNetwork } from "@server/network/service"
import type {
  GlobalNetworkHost,
  GlobalNetworkResponse,
  NetworkOverview,
} from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import { buildProxyTargetUrl, LOCAL_HOST_ID } from "@shared/hosts"

const REMOTE_TIMEOUT_MS = 10_000

const isTunnelInterface = (name: string): boolean => {
  const lower = name.toLowerCase()
  return (
    lower.startsWith("wg") ||
    lower.startsWith("tun") ||
    lower.startsWith("utun") ||
    lower.startsWith("meta") ||
    lower.startsWith("tap") ||
    lower.startsWith("tailscale")
  )
}

const summarizeNetwork = (
  base: Pick<GlobalNetworkHost, "id" | "name" | "isLocal" | "hostAddress">,
  data: NetworkOverview
): GlobalNetworkHost => {
  const defaultGateways = [
    ...new Set(
      data.routes
        .filter(
          (r) =>
            r.destination === "default" ||
            r.destination === "0.0.0.0/0" ||
            r.destination === "::/0"
        )
        .map(
          (r) =>
            [r.gateway, r.interfaceName].filter(Boolean).join(" via ") ||
            r.destination
        )
    ),
  ]

  const interfaces = data.interfaces
    .filter((iface) => !iface.isLoopback)
    .map((iface) => ({
      name: iface.name,
      mac: iface.mac,
      state: iface.state,
      mtu: iface.mtu,
      ipv4: iface.addresses
        .filter((a) => a.family === "ipv4")
        .map((a) => `${a.address}/${a.prefixLength}`),
      ipv6: iface.addresses
        .filter((a) => a.family === "ipv6" && !a.address.startsWith("fe80:"))
        .map((a) => `${a.address}/${a.prefixLength}`),
    }))
    .filter((iface) => iface.ipv4.length > 0 || iface.ipv6.length > 0)

  const tunnelInterfaces = interfaces
    .filter((iface) => isTunnelInterface(iface.name))
    .map((iface) => {
      const addrs = [...iface.ipv4, ...iface.ipv6]
      return addrs.length > 0
        ? `${iface.name} (${addrs.join(", ")})`
        : iface.name
    })

  return {
    ...base,
    reachable: true,
    error: null,
    platform: data.platform,
    backend: data.capabilities.backend,
    hostname: data.hostname,
    defaultGateways,
    dnsServers: data.dnsServers,
    dnsSearch: data.dnsSearch,
    tunnelInterfaces,
    interfaces,
  }
}

const emptyNetworkHost = (
  base: Pick<GlobalNetworkHost, "id" | "name" | "isLocal" | "hostAddress">,
  reachable: boolean,
  error: string
): GlobalNetworkHost => ({
  ...base,
  reachable,
  error,
  platform: null,
  backend: null,
  hostname: null,
  defaultGateways: [],
  dnsServers: [],
  dnsSearch: [],
  tunnelInterfaces: [],
  interfaces: [],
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

const fetchRemoteNetwork = async (host: {
  id: string
  name: string
  host: string
  port: number
}): Promise<GlobalNetworkHost> => {
  const base = {
    id: host.id,
    name: host.name,
    isLocal: false,
    hostAddress: `${host.host}:${host.port}`,
  }
  const url = buildProxyTargetUrl(host.host, host.port, ApiPath.networkOverview)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REMOTE_TIMEOUT_MS)
  try {
    const res = await fetch(url, { method: "GET", signal: controller.signal })
    if (!res.ok) return emptyNetworkHost(base, true, `HTTP ${res.status}`)
    const data = (await res.json()) as NetworkOverview
    return summarizeNetwork(base, data)
  } catch (error) {
    return emptyNetworkHost(base, false, formatError(error))
  } finally {
    clearTimeout(timer)
  }
}

export const collectGlobalNetwork = async (
  hostStore: HostStore
): Promise<GlobalNetworkResponse> => {
  const local = hostStore.getLocalSettings()
  const remotes = hostStore.listRemoteHosts().filter((item) => item.enabled)
  const localBase = {
    id: LOCAL_HOST_ID,
    name: local.displayName,
    isLocal: true,
    hostAddress: null,
  }

  const [localRes, ...remoteRes] = await Promise.allSettled([
    collectNetwork(),
    ...remotes.map((host) => fetchRemoteNetwork(host)),
  ])

  const hosts: GlobalNetworkHost[] = [
    localRes.status === "fulfilled"
      ? summarizeNetwork(localBase, localRes.value)
      : emptyNetworkHost(localBase, true, formatError(localRes.reason)),
  ]

  for (const [index, result] of remoteRes.entries()) {
    const remote = remotes[index]
    if (!remote) continue
    if (result.status === "fulfilled") {
      hosts.push(result.value)
    } else {
      hosts.push(
        emptyNetworkHost(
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
