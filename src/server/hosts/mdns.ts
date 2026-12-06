import os from "node:os"
import { resolveServerPort } from "@server/env"
import type { DiscoveredHostItem, LocalHostInfo } from "@shared/api-contract"
import {
  HOST_BIND_HOST,
  HOST_LIMITS,
  LOCAL_HOST_ID,
  MDNS_PROTOCOL,
  MDNS_SERVICE_TYPE,
  type NetworkInterfaceCandidate,
  rankLanIpv4Candidates,
  resolveDiscoveredServiceIp,
  resolveMdnsAdvertisedIp,
  sanitizeMdnsInstanceName,
} from "@shared/hosts"
import Bonjour, { type Browser, type Service } from "bonjour-service"
import type { HostStore } from "./store"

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

export const buildLocalHostInfo = (
  store: HostStore,
  port: number = getMdnsManager().getPort()
): LocalHostInfo => {
  const local = store.getLocalSettings()
  const candidates = collectNetworkInterfaceCandidates()
  const ranked = rankLanIpv4Candidates(candidates)
  const registeredIp = resolveMdnsAdvertisedIp(
    candidates,
    local.mdnsPreferredIp
  )
  return {
    id: LOCAL_HOST_ID,
    instanceId: local.instanceId,
    displayName: local.displayName,
    listenHost: HOST_BIND_HOST,
    port,
    mdnsEnabled: local.mdnsEnabled,
    mdnsPreferredIp: local.mdnsPreferredIp,
    registeredIp,
    interfaces: ranked.map((item, index) => ({
      interfaceName: item.interfaceName,
      address: item.address,
      recommended: index === 0,
    })),
  }
}

type DiscoveredEntry = {
  instanceId: string
  name: string
  ip: string
  port: number
  platform: string | null
  lastSeenAt: number
  fqdn: string
}

export type MdnsPortController = {
  getPort: () => number
  start: (port: number, store: HostStore) => void
  syncPublish: (store: HostStore) => void
  listDiscovered: (store: HostStore) => DiscoveredHostItem[]
  refreshDiscovery: (store: HostStore) => Promise<DiscoveredHostItem[]>
  stop: () => Promise<void>
}

const parseTxtMap = (raw: unknown): Record<string, string> => {
  if (!raw || typeof raw !== "object") return {}
  const map: Record<string, string> = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === "string") {
      map[key] = value
    } else if (typeof value === "number" || typeof value === "boolean") {
      map[key] = String(value)
    }
  }
  return map
}

const toDiscoveredEntry = (service: Service): DiscoveredEntry | null => {
  const txt = parseTxtMap(service.txt)
  const ip = resolveDiscoveredServiceIp({
    txtIp: txt.ip ?? null,
    addresses: service.addresses ?? [],
    refererAddress: service.referer?.address ?? null,
  })
  if (!ip) return null
  const parsedPort = Number(txt.port ?? service.port)
  const port =
    Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535
      ? parsedPort
      : service.port
  if (!Number.isInteger(port) || port <= 0) return null
  const instanceId = txt.id?.trim() ? txt.id.trim() : `${ip}:${port}`
  const displayName = txt.name?.trim() ? txt.name.trim() : service.name || ip
  return {
    instanceId,
    name: displayName,
    ip,
    port,
    platform: txt.platform ? txt.platform : null,
    lastSeenAt: Date.now(),
    fqdn: service.fqdn,
  }
}

class RealMdnsManager implements MdnsPortController {
  private port: number = resolveRuntimePort()
  private publisher: Bonjour | null = null
  private publisherIp: string | null = null
  private publishedService: Service | null = null
  private subscriber: Bonjour | null = null
  private browser: Browser | null = null
  private started = false
  private readonly discoveredByKey = new Map<string, DiscoveredEntry>()

  getPort(): number {
    return this.port
  }

  start(port: number, store: HostStore): void {
    this.port = port
    if (!this.started) {
      this.started = true
      this.ensureBrowser()
    }
    this.syncPublish(store)
  }

  private ensureBrowser(): void {
    if (this.subscriber && this.browser) return
    try {
      this.subscriber = new Bonjour({}, (error: unknown) => {
        console.error("[computer-manager] mDNS 发现通道异常", error)
      })
      const browser = this.subscriber.find(
        { type: MDNS_SERVICE_TYPE, protocol: MDNS_PROTOCOL },
        (service) => {
          this.handleUp(service)
        }
      )
      browser.on("up", (service: Service) => this.handleUp(service))
      browser.on("txt-update", (service: Service) => this.handleUp(service))
      browser.on("srv-update", (service: Service) => this.handleUp(service))
      browser.on("down", (service: Service) => {
        for (const [key, entry] of this.discoveredByKey.entries()) {
          if (entry.fqdn === service.fqdn) {
            this.discoveredByKey.delete(key)
          }
        }
      })
      this.browser = browser
    } catch (error) {
      console.error("[computer-manager] mDNS 发现服务启动失败", error)
    }
  }

  private handleUp(service: Service): void {
    const entry = toDiscoveredEntry(service)
    if (!entry) return
    this.discoveredByKey.set(entry.instanceId, entry)
  }

  private teardownPublisher(): void {
    if (this.publisher) {
      try {
        this.publisher.unpublishAll(() => {})
        this.publisher.destroy()
      } catch {
        // 清理失败不影响继续重建或退出
      }
    }
    this.publisher = null
    this.publisherIp = null
    this.publishedService = null
  }

  syncPublish(store: HostStore): void {
    if (!this.started) return
    const local = store.getLocalSettings()
    const candidates = collectNetworkInterfaceCandidates()
    const advertisedIp = local.mdnsEnabled
      ? resolveMdnsAdvertisedIp(candidates, local.mdnsPreferredIp)
      : null

    if (!advertisedIp) {
      this.teardownPublisher()
      if (local.mdnsEnabled) {
        console.warn("[computer-manager] mDNS 暂无可用局域网 IPv4，暂不广播")
      }
      return
    }

    // 每次设置变更（名称/偏好IP/开关）重新绑定并注册精确的单个 A 记录与 TXT.ip
    this.teardownPublisher()
    try {
      // bonjour-service 运行时把构造参数透传给 multicast-dns（支持 interface），但 .d.ts 漏标该字段。
      const bonjourOpts = {
        interface: advertisedIp,
      } as ConstructorParameters<typeof Bonjour>[0]
      const pub = new Bonjour(bonjourOpts, (error: unknown) => {
        console.error("[computer-manager] mDNS 广播异常", error)
      })
      const serviceName = sanitizeMdnsInstanceName(
        local.displayName,
        local.instanceId
      )
      const safeHostBase = (
        os.hostname().replace(/\.local$/i, "") || "computer-manager"
      )
        .replace(/[^a-zA-Z0-9-]/g, "-")
        .slice(0, 48)
      const fqdnHost = `${safeHostBase}-${local.instanceId.slice(0, 6)}.local`
      const service = pub.publish({
        name: serviceName,
        type: MDNS_SERVICE_TYPE,
        protocol: MDNS_PROTOCOL,
        port: this.port,
        host: fqdnHost,
        disableIPv6: true,
        txt: {
          id: local.instanceId,
          name: local.displayName,
          ip: advertisedIp,
          port: String(this.port),
          platform: process.platform,
          version: "1",
        },
      })
      // 仅广播选定的单个注册 IP，不把虚拟网卡（utun/docker 等）塞进 A 记录。
      const originalRecords = service.records.bind(service)
      service.records = () =>
        originalRecords()
          .filter((record) => record.type !== "A" && record.type !== "AAAA")
          .concat([
            {
              name: service.host,
              type: "A",
              ttl: 120,
              data: advertisedIp,
            },
          ])
      this.publisher = pub
      this.publisherIp = advertisedIp
      this.publishedService = service
    } catch (error) {
      console.error("[computer-manager] mDNS 注册失败", error)
      this.teardownPublisher()
    }
  }

  listDiscovered(store: HostStore): DiscoveredHostItem[] {
    const local = store.getLocalSettings()
    const remotes = store.listRemoteHosts()
    // 若通过 Bonjour 内部服务缓存有记录也合并进来
    for (const svc of this.browser?.services ?? []) {
      this.handleUp(svc)
    }
    const list = [...this.discoveredByKey.values()].map((entry) => {
      const isSelf = entry.instanceId === local.instanceId
      const matchedRemote = remotes.find(
        (remote) =>
          (remote.mdnsId && remote.mdnsId === entry.instanceId) ||
          (remote.host === entry.ip && remote.port === entry.port)
      )
      return {
        instanceId: entry.instanceId,
        name: entry.name,
        ip: entry.ip,
        port: entry.port,
        platform: entry.platform,
        isSelf,
        alreadyAddedHostId: matchedRemote?.id ?? null,
        lastSeenAt: entry.lastSeenAt,
      }
    })
    list.sort((left, right) => {
      if (left.isSelf !== right.isSelf) return left.isSelf ? 1 : -1
      return left.name.localeCompare(right.name)
    })
    return list
  }

  async refreshDiscovery(store: HostStore): Promise<DiscoveredHostItem[]> {
    if (!this.started) {
      this.start(this.port, store)
    } else {
      this.ensureBrowser()
    }
    if (this.browser) {
      this.browser.update()
      // 若此时刚修改了本机广播 IP 且还未重发，确保已同步
      if (this.publisherIp && this.publishedService?.published) {
        this.browser.update()
      }
    }
    await new Promise<void>((resolve) => {
      const timer = setTimeout(
        resolve,
        Math.min(HOST_LIMITS.discoverTimeoutMs, 1_200)
      )
      timer.unref()
    })
    return this.listDiscovered(store)
  }

  async stop(): Promise<void> {
    this.started = false
    if (this.browser) {
      try {
        this.browser.stop()
      } catch {
        // ignore
      }
      this.browser = null
    }
    if (this.subscriber) {
      try {
        this.subscriber.destroy()
      } catch {
        // ignore
      }
      this.subscriber = null
    }
    if (this.publisher) {
      await new Promise<void>((resolve) => {
        const timeout = setTimeout(resolve, 500)
        timeout.unref()
        try {
          this.publisher?.unpublishAll(() => {
            clearTimeout(timeout)
            try {
              this.publisher?.destroy()
            } catch {
              // ignore
            }
            resolve()
          })
        } catch {
          clearTimeout(timeout)
          resolve()
        }
      })
      this.publisher = null
      this.publisherIp = null
      this.publishedService = null
    }
  }
}

let sharedMdnsManager: MdnsPortController | null = null

export const getMdnsManager = (): MdnsPortController => {
  sharedMdnsManager ??= new RealMdnsManager()
  return sharedMdnsManager
}

export const startHostMdns = (port: number, store: HostStore): void => {
  getMdnsManager().start(port, store)
}

export const stopHostMdns = async (): Promise<void> => {
  if (!sharedMdnsManager) return
  await sharedMdnsManager.stop()
}
