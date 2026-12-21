import { buildLocalHostInfo } from "@server/hosts/lan-scan"
import type { HostStore } from "@server/hosts/store"
import type {
  WireguardOverview,
  WireguardTopology,
  WireguardTopologyEdge,
  WireguardTopologyLanDevice,
  WireguardTopologyLanSubnet,
  WireguardTopologyMember,
  WireguardTopologyNode,
  WireguardTopologySubnet,
  WireguardTopologyUnreachableHost,
} from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import { buildProxyTargetUrl, LOCAL_HOST_ID } from "@shared/hosts"
import { collectWireguardOverview } from "./service"

export type TopologyHostSample = {
  id: string
  name: string
  hostAddress: string | null
  overview: WireguardOverview
}

export type TopologyRegisteredHost = {
  id: string
  name: string
  ip: string
}

const REMOTE_PROBE_TIMEOUT_MS = 10_000

/** 计算 IPv4 地址所在 /prefix 网段（如 10.100.0.1/24 -> 10.100.0.0/24）。 */
const ipv4SubnetCidr = (addressWithPrefix: string | null): string | null => {
  if (!addressWithPrefix) return null
  const [ip, rawPrefix] = addressWithPrefix.split("/")
  if (!ip || ip.includes(":")) return null
  const parts = ip.split(".").map((n) => Number.parseInt(n, 10))
  if (
    parts.length !== 4 ||
    parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)
  ) {
    return null
  }
  const prefix = rawPrefix ? Number.parseInt(rawPrefix, 10) : 24
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return null
  const ipNum =
    ((parts[0] ?? 0) << 24) |
    ((parts[1] ?? 0) << 16) |
    ((parts[2] ?? 0) << 8) |
    (parts[3] ?? 0)
  const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0
  const net = (ipNum & mask) >>> 0
  const a = (net >>> 24) & 255
  const b = (net >>> 16) & 255
  const c = (net >>> 8) & 255
  const d = net & 255
  return `${a}.${b}.${c}.${d}/${prefix}`
}

const ipInIpv4Cidr = (ip: string, cidr: string): boolean => {
  const [netIp, rawPrefix] = cidr.split("/")
  if (!netIp || !rawPrefix || ip.includes(":") || netIp.includes(":")) {
    return false
  }
  const toNum = (addr: string): number | null => {
    const parts = addr.split(".").map((n) => Number.parseInt(n, 10))
    if (
      parts.length !== 4 ||
      parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)
    ) {
      return null
    }
    return (
      (((parts[0] ?? 0) << 24) |
        ((parts[1] ?? 0) << 16) |
        ((parts[2] ?? 0) << 8) |
        (parts[3] ?? 0)) >>>
      0
    )
  }
  const prefix = Number.parseInt(rawPrefix, 10)
  const ipNum = toNum(ip)
  const netNum = toNum(netIp)
  if (ipNum === null || netNum === null || !Number.isInteger(prefix)) {
    return false
  }
  const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0
  return (ipNum & mask) >>> 0 === (netNum & mask) >>> 0
}

const stripPrefix = (cidr: string): string => cidr.split("/")[0] ?? cidr

const extractHostIp = (hostAddress: string | null): string | null => {
  if (!hostAddress) return null
  const trimmed = hostAddress.trim()
  if (trimmed.startsWith("[")) return null
  const ip = trimmed.split(":")[0] ?? ""
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip) ? ip : null
}

const ipv4SortKey = (ip: string): number => {
  const parts = ip.split(".").map((n) => Number.parseInt(n, 10))
  return (
    (((parts[0] ?? 0) << 24) |
      ((parts[1] ?? 0) << 16) |
      ((parts[2] ?? 0) << 8) |
      (parts[3] ?? 0)) >>>
    0
  )
}

/**
 * 纯函数：基于各主机公钥、实时接口数据、已登记主机与 ARP 邻居表推导完整拓扑图。
 * 产出真实节点、点对点连线（edges）与局域网桥接设备（lanSubnets），不含任何硬编码。
 */
export const buildWireguardTopology = (
  samples: TopologyHostSample[],
  unreachableHosts: WireguardTopologyUnreachableHost[] = [],
  sampledAt = Math.floor(Date.now() / 1000),
  registeredHosts: TopologyRegisteredHost[] = []
): WireguardTopology => {
  const nodes: WireguardTopologyNode[] = samples.map((sample) => ({
    id: sample.id,
    name: sample.name,
    kind: "host",
    hostAddress: sample.hostAddress,
    reachable: true,
    error: null,
    ipForwardEnabled: sample.overview.ipForwardEnabled,
    interfaces: sample.overview.interfaces.map((iface) => ({
      name: iface.name,
      address: iface.address,
      listenPort: iface.listenPort,
      publicKey: iface.publicKey,
      serviceState: iface.serviceState,
    })),
  }))

  const nodeIds = new Set(nodes.map((node) => node.id))

  // 建立 publicKey -> 主机与接口映射
  const hostByPubKey = new Map<
    string,
    {
      hostId: string
      hostName: string
      ifaceName: string
      address: string | null
    }
  >()
  for (const sample of samples) {
    for (const iface of sample.overview.interfaces) {
      if (iface.publicKey) {
        hostByPubKey.set(iface.publicKey, {
          hostId: sample.id,
          hostName: sample.name,
          ifaceName: iface.name,
          address: iface.address,
        })
      }
    }
  }

  // 生成全部真实点对点 WireGuard 连线（按两端节点与接口去重）
  const edgeMap = new Map<string, WireguardTopologyEdge>()
  const bridgedGateways = new Map<string, Set<string>>()

  for (const sample of samples) {
    for (const iface of sample.overview.interfaces) {
      const localCidr = ipv4SubnetCidr(iface.address)
      for (const peer of iface.peers) {
        const matchedHost = hostByPubKey.get(peer.publicKey)
        let targetId: string
        let peerName: string
        if (matchedHost) {
          targetId = matchedHost.hostId
          peerName = matchedHost.hostName
        } else {
          targetId = `peer:${peer.publicKey}`
          peerName = peer.label ?? `${peer.publicKey.slice(0, 10)}…`
          if (!nodeIds.has(targetId)) {
            nodeIds.add(targetId)
            nodes.push({
              id: targetId,
              name: peerName,
              kind: "peer",
              hostAddress: peer.endpoint,
              reachable: peer.online,
              error: null,
              ipForwardEnabled: null,
              interfaces: [],
            })
          }
        }

        if (targetId === sample.id) continue

        const [a, b] = [sample.id, targetId].sort()
        const edgeKey = `wg:${a}:${b}:${iface.name}`
        const existing = edgeMap.get(edgeKey)
        if (!existing) {
          edgeMap.set(edgeKey, {
            id: edgeKey,
            sourceId: sample.id,
            targetId,
            kind: "wireguard",
            interfaceName: iface.name,
            label: iface.name,
            online: peer.online,
            handshakeAgeSec: peer.handshakeAgeSec,
            rxBytes: peer.rxBytes,
            txBytes: peer.txBytes,
          })
        } else {
          existing.online = existing.online || peer.online
          existing.rxBytes = Math.max(existing.rxBytes, peer.rxBytes)
          existing.txBytes = Math.max(existing.txBytes, peer.txBytes)
          if (
            peer.handshakeAgeSec !== null &&
            (existing.handshakeAgeSec === null ||
              peer.handshakeAgeSec < existing.handshakeAgeSec)
          ) {
            existing.handshakeAgeSec = peer.handshakeAgeSec
          }
        }

        // 记录桥接了非 WireGuard 网段的网关节点（通常是家庭软路由）
        for (const entry of peer.allowedIps) {
          if (entry.endsWith("/32")) continue
          const base = stripPrefix(entry)
          if (localCidr && ipInIpv4Cidr(base, localCidr)) continue
          // 若是 10.100.0.0/24 这类已有 WireGuard 接口所属网段，不算外部局域网桥接
          const isWgSubnet = samples.some((s) =>
            s.overview.interfaces.some((i) => {
              const c = ipv4SubnetCidr(i.address)
              return c && c === entry
            })
          )
          if (isWgSubnet) continue
          if (matchedHost) {
            const set = bridgedGateways.get(entry) ?? new Set<string>()
            set.add(matchedHost.hostId)
            bridgedGateways.set(entry, set)
          }
        }
      }
    }
  }

  // 同时按网段归集 subnets（保留兼容结构）
  type Candidate = {
    cidr: string
    hostId: string
    hostName: string
    ifaceName: string
    address: string | null
    listenPort: number | null
    peerCount: number
    peers: TopologyHostSample["overview"]["interfaces"][number]["peers"]
  }
  const byCidr = new Map<string, Candidate[]>()

  for (const sample of samples) {
    for (const iface of sample.overview.interfaces) {
      const cidr = ipv4SubnetCidr(iface.address)
      if (!cidr) continue
      const list = byCidr.get(cidr) ?? []
      list.push({
        cidr,
        hostId: sample.id,
        hostName: sample.name,
        ifaceName: iface.name,
        address: iface.address,
        listenPort: iface.listenPort,
        peerCount: iface.peers.length,
        peers: iface.peers,
      })
      byCidr.set(cidr, list)
    }
  }

  const subnets: WireguardTopologySubnet[] = []
  const sortedCidrs = [...byCidr.keys()].sort((a, b) => a.localeCompare(b))
  for (const cidr of sortedCidrs) {
    const candidates = byCidr.get(cidr) ?? []
    candidates.sort((a, b) => {
      if (b.peerCount !== a.peerCount) return b.peerCount - a.peerCount
      const aPort = a.listenPort ? 1 : 0
      const bPort = b.listenPort ? 1 : 0
      return bPort - aPort
    })
    const hub = candidates[0]
    if (!hub) continue

    const members: WireguardTopologyMember[] = []
    for (const peer of hub.peers) {
      const matchedHost = hostByPubKey.get(peer.publicKey)
      const wgCidr = peer.allowedIps.find(
        (entry) =>
          entry.endsWith("/32") && ipInIpv4Cidr(stripPrefix(entry), cidr)
      )
      const wgIp = wgCidr
        ? stripPrefix(wgCidr)
        : matchedHost?.address
          ? stripPrefix(matchedHost.address)
          : null

      const bridgedCidrs = peer.allowedIps.filter((entry) => {
        if (entry === wgCidr) return false
        const base = stripPrefix(entry)
        return !ipInIpv4Cidr(base, cidr)
      })

      if (matchedHost) {
        members.push({
          nodeId: matchedHost.hostId,
          name: matchedHost.hostName,
          kind: "host",
          wgIp,
          online: peer.online,
          handshakeAgeSec: peer.handshakeAgeSec,
          endpoint: peer.endpoint,
          allowedIps: peer.allowedIps,
          bridgedCidrs,
          rxBytes: peer.rxBytes,
          txBytes: peer.txBytes,
        })
      } else {
        const peerId = `peer:${peer.publicKey}`
        const peerName = peer.label ?? `${peer.publicKey.slice(0, 10)}…`
        members.push({
          nodeId: peerId,
          name: peerName,
          kind: "peer",
          wgIp,
          online: peer.online,
          handshakeAgeSec: peer.handshakeAgeSec,
          endpoint: peer.endpoint,
          allowedIps: peer.allowedIps,
          bridgedCidrs,
          rxBytes: peer.rxBytes,
          txBytes: peer.txBytes,
        })
      }
    }

    members.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "host" ? -1 : 1
      if (a.online !== b.online) return a.online ? -1 : 1
      return (a.wgIp ?? a.name).localeCompare(b.wgIp ?? b.name)
    })

    const hubDetected = !(
      candidates.length === 1 &&
      hub.peers.length === 1 &&
      Boolean(hub.peers[0]?.endpoint)
    )

    subnets.push({
      cidr,
      hubNodeId: hub.hostId,
      hubName: hub.hostName,
      hubInterface: hub.ifaceName,
      hubAddress: hub.address,
      listenPort: hub.listenPort,
      hubDetected,
      members,
    })
  }

  // 构建局域网子网与所有局域网设备（含未装 WireGuard 的主机与未装 HostDeck 的 ARP 在线设备）
  const neighborByIp = new Map<string, { mac: string | null }>()
  for (const sample of samples) {
    for (const n of sample.overview.lanNeighbors ?? []) {
      const prev = neighborByIp.get(n.ip)
      neighborByIp.set(n.ip, { mac: n.mac ?? prev?.mac ?? null })
    }
  }

  const allHostByIp = new Map<
    string,
    { id: string; name: string; reachable: boolean; isWgHost: boolean }
  >()
  for (const sample of samples) {
    const ip = extractHostIp(sample.hostAddress)
    if (ip) {
      allHostByIp.set(ip, {
        id: sample.id,
        name: sample.name,
        reachable: true,
        isWgHost: sample.overview.interfaces.length > 0,
      })
    }
  }
  for (const host of registeredHosts) {
    if (!allHostByIp.has(host.ip)) {
      allHostByIp.set(host.ip, {
        id: host.id,
        name: host.name,
        reachable: neighborByIp.has(host.ip) || host.id === LOCAL_HOST_ID,
        isWgHost: false,
      })
    }
  }

  const lanSubnets: WireguardTopologyLanSubnet[] = []
  const sortedLanCidrs = [...bridgedGateways.keys()].sort((a, b) =>
    a.localeCompare(b)
  )

  for (const cidr of sortedLanCidrs) {
    const gatewayIds = [...(bridgedGateways.get(cidr) ?? [])]
    const lanIps = new Set<string>()
    for (const ip of allHostByIp.keys()) {
      if (ipInIpv4Cidr(ip, cidr)) lanIps.add(ip)
    }
    for (const ip of neighborByIp.keys()) {
      if (ipInIpv4Cidr(ip, cidr)) lanIps.add(ip)
    }

    const devices: WireguardTopologyLanDevice[] = []
    for (const ip of [...lanIps].sort(
      (a, b) => ipv4SortKey(a) - ipv4SortKey(b)
    )) {
      const hostInfo = allHostByIp.get(ip)
      const mac = neighborByIp.get(ip)?.mac ?? null
      if (hostInfo && gatewayIds.includes(hostInfo.id)) {
        devices.push({
          id: hostInfo.id,
          name: hostInfo.name,
          ip,
          mac,
          kind: "gateway",
          reachable: true,
          hasHostDeck: true,
        })
      } else if (hostInfo) {
        devices.push({
          id: hostInfo.id,
          name: hostInfo.name,
          ip,
          mac,
          kind: "host",
          reachable: hostInfo.reachable,
          hasHostDeck: true,
        })
        if (!nodeIds.has(hostInfo.id)) {
          nodeIds.add(hostInfo.id)
          nodes.push({
            id: hostInfo.id,
            name: hostInfo.name,
            kind: "lan_host",
            hostAddress: ip,
            reachable: hostInfo.reachable,
            error: null,
            ipForwardEnabled: null,
            interfaces: [],
          })
        }
      } else {
        const deviceId = `lan:${ip}`
        devices.push({
          id: deviceId,
          name: ip,
          ip,
          mac,
          kind: "device",
          reachable: true,
          hasHostDeck: false,
        })
        if (!nodeIds.has(deviceId)) {
          nodeIds.add(deviceId)
          nodes.push({
            id: deviceId,
            name: ip,
            kind: "lan_device",
            hostAddress: ip,
            reachable: true,
            error: null,
            ipForwardEnabled: null,
            interfaces: [],
          })
        }
      }
    }

    const lanHubId = `lan-net:${cidr}`
    for (const gwId of gatewayIds) {
      const edgeId = `bridge:${gwId}:${cidr}`
      edgeMap.set(edgeId, {
        id: edgeId,
        sourceId: gwId,
        targetId: lanHubId,
        kind: "lan_bridge",
        interfaceName: null,
        label: cidr,
        online: true,
        handshakeAgeSec: null,
        rxBytes: 0,
        txBytes: 0,
      })
    }

    lanSubnets.push({
      cidr,
      gatewayNodeIds: gatewayIds,
      devices,
    })
  }

  return {
    sampledAt,
    nodes,
    edges: [...edgeMap.values()],
    subnets,
    lanSubnets,
    unreachableHosts,
  }
}

const fetchRemoteOverview = async (
  host: string,
  port: number
): Promise<WireguardOverview> => {
  const url = buildProxyTargetUrl(host, port, ApiPath.wireguardOverview)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REMOTE_PROBE_TIMEOUT_MS)
  try {
    const res = await fetch(url, {
      method: "GET",
      signal: controller.signal,
    })
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`)
    }
    return (await res.json()) as WireguardOverview
  } finally {
    clearTimeout(timer)
  }
}

export const collectWireguardTopology = async (
  hostStore: HostStore
): Promise<WireguardTopology> => {
  const localSettings = await buildLocalHostInfo(hostStore)
  const remoteHosts = hostStore.listRemoteHosts().filter((item) => item.enabled)

  const [localResult, ...remoteResults] = await Promise.allSettled([
    collectWireguardOverview(),
    ...remoteHosts.map(async (host) => ({
      host,
      overview: await fetchRemoteOverview(host.host, host.port),
    })),
  ])

  const localAddress = localSettings.primaryIp
    ? `${localSettings.primaryIp}:${localSettings.port}`
    : null

  const formatReason = (reason: unknown): string => {
    if (reason instanceof Error) {
      if (reason.name === "AbortError" || reason.name === "TimeoutError") {
        return "连接超时"
      }
      return reason.message
    }
    return "无法连接"
  }

  const samples: TopologyHostSample[] = []
  const unreachableHosts: WireguardTopologyUnreachableHost[] = []

  if (localResult.status === "fulfilled") {
    samples.push({
      id: LOCAL_HOST_ID,
      name: localSettings.displayName,
      hostAddress: localAddress,
      overview: localResult.value,
    })
  } else {
    unreachableHosts.push({
      id: LOCAL_HOST_ID,
      name: localSettings.displayName,
      hostAddress: localAddress ?? "本地控制端",
      reason: formatReason(localResult.reason),
    })
  }

  const registeredHosts: TopologyRegisteredHost[] = []
  if (localSettings.primaryIp) {
    registeredHosts.push({
      id: LOCAL_HOST_ID,
      name: localSettings.displayName,
      ip: localSettings.primaryIp,
    })
  }

  for (const [index, result] of remoteResults.entries()) {
    const host = remoteHosts[index]
    if (!host) continue
    registeredHosts.push({ id: host.id, name: host.name, ip: host.host })
    if (result.status === "fulfilled") {
      samples.push({
        id: host.id,
        name: host.name,
        hostAddress: `${host.host}:${host.port}`,
        overview: result.value.overview,
      })
    } else {
      unreachableHosts.push({
        id: host.id,
        name: host.name,
        hostAddress: `${host.host}:${host.port}`,
        reason: formatReason(result.reason),
      })
    }
  }

  return buildWireguardTopology(
    samples,
    unreachableHosts,
    Math.floor(Date.now() / 1000),
    registeredHosts
  )
}
