import { randomUUID } from "node:crypto"
import dgram from "node:dgram"
import os from "node:os"
import { resolveConfiguredPorts, resolveServerPort } from "@server/env"
import type { DiscoveredHostItem, LocalHostInfo } from "@shared/api-contract"
import { HostBeaconResponseSchema } from "@shared/api-contract/schemas/hosts"
import { ApiPath } from "@shared/api-path"
import {
  buildProxyTargetUrl,
  buildSlash24Targets,
  HOST_BEACON_APP,
  HOST_BIND_HOST,
  HOST_LIMITS,
  HOST_RUNTIME_TOKEN_HEADER,
  isUsableLanIpv4,
  LOCAL_HOST_ID,
  type NetworkInterfaceCandidate,
  normalizeIpAddress,
  rankLanIpv4Candidates,
} from "@shared/hosts"
import { fetchHostWithRelay, setCachedRelayOrigin } from "./relay"
import type { HostRemoteRecord, HostStore } from "./store"

/** 进程级内存随机令牌：用于 /24 扫描时识别同机回环或端口转发命中自身，不持久化。 */
export const HOST_RUNTIME_TOKEN = randomUUID()

const UDP_ROUTE_PROBE_TARGETS = ["223.5.5.5", "192.0.2.1"] as const
const UDP_ROUTE_PROBE_TIMEOUT_MS = 300

export const collectNetworkInterfaceCandidates =
  (): NetworkInterfaceCandidate[] => {
    const interfaces = os.networkInterfaces()
    const result: NetworkInterfaceCandidate[] = []
    for (const [interfaceName, entries] of Object.entries(interfaces)) {
      for (const entry of entries ?? []) {
        if (entry.family !== "IPv4" && entry.family !== "IPv6") continue
        result.push({
          interfaceName,
          address: entry.address,
          netmask: entry.netmask,
          family: entry.family,
          internal: entry.internal,
        })
      }
    }
    return result
  }

/**
 * 桌面端网卡枚举为空时的纯本地 UDP 路由探测（不发送数据包）：
 * connect() 仅触发内核查表返回默认出站源 IP，再经 isUsableLanIpv4 拦截 TUN/FakeIP。
 */
export const probeUdpRouteIpv4 = (
  targetHost: string,
  targetPort = 80
): Promise<string | null> =>
  new Promise((resolve) => {
    let socket: dgram.Socket | null = null
    let settled = false
    const timer = setTimeout(() => finish(null), UDP_ROUTE_PROBE_TIMEOUT_MS)
    timer.unref()

    const finish = (ip: string | null): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (socket) {
        try {
          socket.close()
        } catch {
          // 清理失败不影响返回结果
        }
        socket = null
      }
      resolve(ip)
    }

    try {
      socket = dgram.createSocket("udp4")
      socket.once("error", () => finish(null))
      socket.bind(0, "0.0.0.0", () => {
        if (!socket || settled) return
        try {
          socket.connect(targetPort, targetHost, () => {
            if (!socket || settled) return
            try {
              const addr = normalizeIpAddress(socket.address().address)
              finish(isUsableLanIpv4(addr) ? addr : null)
            } catch {
              finish(null)
            }
          })
        } catch {
          finish(null)
        }
      })
    } catch {
      finish(null)
    }
  })

export const resolveLocalLanInterfaces = async (
  candidatesProvider: () => NetworkInterfaceCandidate[] = collectNetworkInterfaceCandidates,
  udpRouteProbe: (host: string) => Promise<string | null> = probeUdpRouteIpv4
): Promise<NetworkInterfaceCandidate[]> => {
  const ranked = rankLanIpv4Candidates(candidatesProvider())
  if (ranked.length > 0) return ranked

  for (const target of UDP_ROUTE_PROBE_TARGETS) {
    const ip = await udpRouteProbe(target)
    if (ip && isUsableLanIpv4(ip)) {
      return [
        {
          interfaceName: "udp-route",
          address: normalizeIpAddress(ip),
          netmask: "255.255.255.0",
          family: "IPv4",
          internal: false,
        },
      ]
    }
  }
  return []
}

export const resolveRuntimePort = (): number => {
  if (process.env.APP_PORT) {
    return resolveServerPort("prod")
  }
  const mode = process.env.NODE_ENV === "production" ? "prod" : "dev"
  try {
    return resolveServerPort(mode)
  } catch {
    return 51510
  }
}

export const resolveScanPorts = (currentPort: number): number[] => {
  const ports = new Set<number>()
  try {
    const configured = resolveConfiguredPorts()
    ports.add(configured.prod)
    ports.add(configured.dev)
  } catch {
    ports.add(51510)
    ports.add(51509)
  }
  if (Number.isInteger(currentPort) && currentPort > 0) {
    ports.add(currentPort)
  }
  return [...ports]
}

export const buildLocalHostInfo = async (
  store: HostStore,
  port: number = getLanScanner().getPort(),
  resolveInterfaces: () => Promise<
    NetworkInterfaceCandidate[]
  > = resolveLocalLanInterfaces
): Promise<LocalHostInfo> => {
  const local = store.getLocalSettings()
  const interfaces = await resolveInterfaces()
  return {
    id: LOCAL_HOST_ID,
    instanceId: local.instanceId,
    displayName: local.displayName,
    listenHost: HOST_BIND_HOST,
    port,
    primaryIp: interfaces[0]?.address ?? null,
    expiresAt: local.expiresAt,
    icon: local.icon,
    iconColor: local.iconColor,
    networkKind: local.networkKind,
    interfaces: interfaces.map((item, index) => ({
      interfaceName: item.interfaceName,
      address: item.address,
      recommended: index === 0,
    })),
  }
}

export type ScannedLanEntry = {
  instanceId: string
  name: string
  ip: string
  port: number
  platform: string | null
  lastSeenAt: number
}

export type LanScanController = {
  getPort: () => number
  getRuntimeToken: () => string
  getOverviewDiscovery: (store: HostStore) => {
    discovered: DiscoveredHostItem[]
    scannedSubnets: string[]
    lastScannedAt: number | null
  }
  scanLan: (store: HostStore) => Promise<{
    discovered: DiscoveredHostItem[]
    scannedSubnets: string[]
    scannedAt: number
  }>
}

const attachRemoteMatch = (
  entries: readonly ScannedLanEntry[],
  remotes: readonly HostRemoteRecord[]
): DiscoveredHostItem[] =>
  entries.map((entry) => {
    const matchedRemote = remotes.find(
      (remote) =>
        (remote.instanceId && remote.instanceId === entry.instanceId) ||
        (remote.host === entry.ip && remote.port === entry.port)
    )
    return {
      instanceId: entry.instanceId,
      name: entry.name,
      ip: entry.ip,
      port: entry.port,
      platform: entry.platform,
      alreadyAddedHostId: matchedRemote?.id ?? null,
      lastSeenAt: entry.lastSeenAt,
    }
  })

const probeBeaconEndpoint = async (
  ip: string,
  port: number,
  runtimeToken: string
): Promise<ScannedLanEntry | null> => {
  const url = buildProxyTargetUrl(ip, port, ApiPath.hostsBeacon)
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: {
        [HOST_RUNTIME_TOKEN_HEADER]: runtimeToken,
        connection: "close",
      },
      signal: AbortSignal.timeout(HOST_LIMITS.scanTimeoutMs),
    })
    if (!response.ok) return null
    const raw = await response.json().catch(() => null)
    const parsed = HostBeaconResponseSchema.safeParse(raw)
    if (!parsed.success || parsed.data.app !== HOST_BEACON_APP) {
      return null
    }
    // 命中相同内存 runtimeToken 说明探测回到了本进程自身，必须跳过。
    if (parsed.data.runtimeToken === runtimeToken) {
      return null
    }
    return {
      instanceId: parsed.data.instanceId,
      name: parsed.data.displayName,
      ip,
      port,
      platform: parsed.data.platform || null,
      lastSeenAt: Date.now(),
    }
  } catch {
    // 超时与连接拒绝视为该端口未发现设备
    return null
  }
}

export type LanProbeTargetFn = (
  ip: string,
  port: number,
  runtimeToken: string
) => Promise<ScannedLanEntry | null>

export const runWithConcurrency = async <T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<void>
): Promise<void> => {
  if (items.length === 0) return
  const limit = Math.max(1, Math.min(concurrency, items.length))
  let cursor = 0
  const runners = Array.from({ length: limit }, async () => {
    while (cursor < items.length) {
      const currentIndex = cursor
      cursor += 1
      const item = items[currentIndex]
      if (item !== undefined) {
        await worker(item)
      }
    }
  })
  await Promise.all(runners)
}

export class RealLanScanManager implements LanScanController {
  private readonly port: number
  private readonly runtimeToken: string
  private readonly resolveInterfaces: () => Promise<NetworkInterfaceCandidate[]>
  private readonly probeTarget: LanProbeTargetFn
  private readonly scanPortsOverride?: readonly number[]
  private lastEntries: ScannedLanEntry[] = []
  private lastSubnets: string[] = []
  private lastScannedAt: number | null = null

  constructor(options?: {
    port?: number
    runtimeToken?: string
    resolveInterfaces?: () => Promise<NetworkInterfaceCandidate[]>
    probeTarget?: LanProbeTargetFn
    scanPorts?: readonly number[]
  }) {
    this.port = options?.port ?? resolveRuntimePort()
    this.runtimeToken = options?.runtimeToken ?? HOST_RUNTIME_TOKEN
    this.resolveInterfaces =
      options?.resolveInterfaces ?? resolveLocalLanInterfaces
    this.probeTarget = options?.probeTarget ?? probeBeaconEndpoint
    this.scanPortsOverride = options?.scanPorts
  }

  getPort(): number {
    return this.port
  }

  getRuntimeToken(): string {
    return this.runtimeToken
  }

  getOverviewDiscovery(store: HostStore): {
    discovered: DiscoveredHostItem[]
    scannedSubnets: string[]
    lastScannedAt: number | null
  } {
    return {
      discovered: attachRemoteMatch(this.lastEntries, store.listRemoteHosts()),
      scannedSubnets: [...this.lastSubnets],
      lastScannedAt: this.lastScannedAt,
    }
  }

  async scanLan(store: HostStore): Promise<{
    discovered: DiscoveredHostItem[]
    scannedSubnets: string[]
    scannedAt: number
  }> {
    const interfaces = await this.resolveInterfaces()
    const localIps = interfaces.map((item) => item.address)
    const { subnets, targets } = buildSlash24Targets(localIps)
    const ports = this.scanPortsOverride
      ? [...new Set(this.scanPortsOverride)]
      : resolveScanPorts(this.port)

    const found: ScannedLanEntry[] = []
    if (targets.length > 0 && ports.length > 0) {
      await runWithConcurrency(
        targets,
        HOST_LIMITS.scanConcurrency,
        async (ip) => {
          const results = await Promise.all(
            ports.map((port) => this.probeTarget(ip, port, this.runtimeToken))
          )
          for (const item of results) {
            if (item) found.push(item)
          }
        }
      )
    }

    // 联动发现：向已发现的局域网主机询问它们登记的远端主机（如经 Router 可达的 WireGuard 节点）
    if (found.length > 0) {
      const localInstanceId = store.getLocalSettings().instanceId
      const knownKeys = new Set(found.map((item) => `${item.ip}:${item.port}`))
      const knownInstances = new Set(
        found.map((item) => item.instanceId).concat(localInstanceId)
      )
      const neighborDiscovered = await Promise.allSettled(
        found.map(async (neighbor) => {
          const neighborOrigin = `http://${neighbor.ip}:${neighbor.port}`
          const listRes = await fetch(`${neighborOrigin}${ApiPath.hosts}`, {
            method: "GET",
            signal: AbortSignal.timeout(2_000),
          })
          if (!listRes.ok) return [] as ScannedLanEntry[]
          const overview = (await listRes.json()) as {
            hosts?: Array<{
              host?: string
              port?: number
              enabled?: boolean
              name?: string
              instanceId?: string | null
            }>
          }
          const peers = (overview.hosts ?? []).flatMap((h) => {
            if (
              h.enabled === false ||
              typeof h.host !== "string" ||
              typeof h.port !== "number"
            ) {
              return []
            }
            if (knownKeys.has(`${h.host}:${h.port}`)) return []
            return [{ host: h.host, port: h.port }]
          })
          const probed = await Promise.allSettled(
            peers.map(async (peer) => {
              const targetUrl = buildProxyTargetUrl(
                peer.host,
                peer.port,
                ApiPath.hostsBeacon
              )
              const { response, relayOrigin } = await fetchHostWithRelay(
                store,
                targetUrl,
                {
                  method: "GET",
                  timeoutMs: 2_500,
                  forceRelayOrigin: neighborOrigin,
                }
              )
              if (!response.ok) return null
              const parsed = HostBeaconResponseSchema.safeParse(
                await response.json().catch(() => null)
              )
              if (!parsed.success || parsed.data.app !== HOST_BEACON_APP) {
                return null
              }
              if (parsed.data.runtimeToken === this.runtimeToken) return null
              const targetOrigin = new URL(targetUrl).origin
              if (relayOrigin) {
                setCachedRelayOrigin(targetOrigin, relayOrigin)
              }
              return {
                instanceId: parsed.data.instanceId,
                name: parsed.data.displayName,
                ip: peer.host,
                port: peer.port,
                platform: parsed.data.platform || null,
                lastSeenAt: Date.now(),
              } satisfies ScannedLanEntry
            })
          )
          return probed
            .filter(
              (r): r is PromiseFulfilledResult<ScannedLanEntry | null> =>
                r.status === "fulfilled"
            )
            .map((r) => r.value)
            .filter((item): item is ScannedLanEntry => item !== null)
        })
      )
      for (const settled of neighborDiscovered) {
        if (settled.status !== "fulfilled") continue
        for (const item of settled.value) {
          const key = `${item.ip}:${item.port}`
          if (knownKeys.has(key) || knownInstances.has(item.instanceId)) {
            continue
          }
          knownKeys.add(key)
          knownInstances.add(item.instanceId)
          found.push(item)
        }
      }
    }

    found.sort((left, right) => {
      const byName = left.name.localeCompare(right.name)
      if (byName !== 0) return byName
      const byIp = left.ip.localeCompare(right.ip)
      if (byIp !== 0) return byIp
      return left.port - right.port
    })

    const scannedAt = Date.now()
    this.lastEntries = found
    this.lastSubnets = subnets
    this.lastScannedAt = scannedAt

    return {
      discovered: attachRemoteMatch(found, store.listRemoteHosts()),
      scannedSubnets: [...subnets],
      scannedAt,
    }
  }
}

let sharedLanScanner: LanScanController | null = null

export const getLanScanner = (): LanScanController => {
  sharedLanScanner ??= new RealLanScanManager()
  return sharedLanScanner
}
