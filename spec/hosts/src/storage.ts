/**
 * Hosts 模块持久化存储、多网卡筛选与 /24 扫描目标生成契约（SSOT）。
 */

export type UnixMillis = number

export const LOCAL_HOST_ID = "local" as const
export const HOST_URL_PARAM = "host" as const
export const HOST_FEATURE_KEY = "hosts" as const
export const HOST_BIND_HOST = "0.0.0.0" as const
export const HOST_BEACON_APP = "freewind-computer-manager" as const

export const HOST_LIMITS = {
  maxNameLength: 64,
  maxHostLength: 253,
  maxPasswordLength: 256,
  minPort: 1,
  maxPort: 65535,
  maxRemoteHosts: 32,
  testTimeoutMs: 5_000,
  scanTimeoutMs: 1_200,
  scanConcurrency: 24,
  maxScanSubnets: 3,
  proxyTimeoutMs: 60_000,
} as const

export const HOST_TABLES = {
  localSettings: "host_local_settings",
  remoteHosts: "host_remote",
} as const

export const HOST_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS host_local_settings (
    id TEXT PRIMARY KEY,
    instance_id TEXT NOT NULL,
    display_name TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS host_remote (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    host TEXT NOT NULL,
    port INTEGER NOT NULL,
    password TEXT NOT NULL,
    source TEXT NOT NULL,
    instance_id TEXT,
    enabled INTEGER NOT NULL,
    position INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_host_remote_position
    ON host_remote (position, created_at, id);
` as const

export type HostSource = "manual" | "lan"

export type HostRemoteRecord = {
  readonly id: string
  readonly name: string
  readonly host: string
  readonly port: number
  readonly password: string
  readonly source: HostSource
  readonly instanceId: string | null
  readonly enabled: boolean
  readonly position: number
  readonly createdAt: UnixMillis
  readonly updatedAt: UnixMillis
}

export type HostLocalSettingsRecord = {
  readonly id: typeof LOCAL_HOST_ID
  readonly instanceId: string
  readonly displayName: string
  readonly updatedAt: UnixMillis
}

export type NetworkInterfaceCandidate = {
  readonly interfaceName: string
  readonly address: string
  readonly netmask: string
  readonly family: "IPv4" | "IPv6"
  readonly internal: boolean
}

export const IGNORED_INTERFACE_PREFIXES = [
  "lo",
  "tun",
  "utun",
  "tap",
  "wg",
  "ppp",
  "rmnet",
  "ccmni",
  "pdp",
  "dummy",
  "docker",
  "br-",
  "veth",
  "virbr",
  "ipsec",
  "awdl",
  "llw",
  "anpi",
  "gif",
  "stf",
  "ap",
] as const

const LAN_INTERFACE_PREFIXES = ["en", "eth", "wlan"] as const

export const normalizeIpAddress = (raw: string): string => {
  const trimmed = raw.trim()
  return trimmed.startsWith("::ffff:")
    ? trimmed.slice("::ffff:".length)
    : trimmed
}

export const isValidIpv4 = (ip: string): boolean => {
  const parts = ip.split(".")
  if (parts.length !== 4) return false
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return false
    const num = Number(part)
    if (!Number.isInteger(num) || num < 0 || num > 255) return false
    if (part.length > 1 && part.startsWith("0")) return false
  }
  return true
}

const ipv4Octets = (
  ip: string
): readonly [number, number, number, number] | null => {
  if (!isValidIpv4(ip)) return null
  const [a, b, c, d] = ip.split(".").map(Number)
  return [a ?? 0, b ?? 0, c ?? 0, d ?? 0]
}

export const isIgnoredInterface = (name: string): boolean => {
  const lower = name.toLowerCase()
  return IGNORED_INTERFACE_PREFIXES.some((prefix) => lower.startsWith(prefix))
}

/** 排除 0/8、127/8、169.254/16、CGNAT 100.64/10、Clash FakeIP 198.18/15 与 224+/4。 */
export const isUsableLanIpv4 = (rawIp: string): boolean => {
  const ip = normalizeIpAddress(rawIp)
  const octets = ipv4Octets(ip)
  if (!octets) return false
  const [a, b] = octets
  if (a === 0 || a === 127) return false
  if (a === 169 && b === 254) return false
  if (a >= 224) return false
  if (a === 100 && (b & 0b1100_0000) === 64) return false
  if (a === 198 && (b === 18 || b === 19)) return false
  return true
}

export const isRfc1918Ipv4 = (rawIp: string): boolean => {
  const octets = ipv4Octets(normalizeIpAddress(rawIp))
  if (!octets) return false
  const [a, b] = octets
  return (
    a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
  )
}

export const lanIpv4Priority = (interfaceName: string, ip: string): number => {
  if (isIgnoredInterface(interfaceName)) return -1
  const normalized = normalizeIpAddress(ip)
  if (!isUsableLanIpv4(normalized)) return -1
  const lower = interfaceName.toLowerCase()
  const isLanNic = LAN_INTERFACE_PREFIXES.some((prefix) =>
    lower.startsWith(prefix)
  )
  const isPrivate = isRfc1918Ipv4(normalized)
  if (isLanNic) return isPrivate ? 0 : 2
  return isPrivate ? 1 : 3
}

/** 筛选、按优先级排序并按 IP 去重本机可用局域网 IPv4 候选列表。 */
export const rankLanIpv4Candidates = (
  candidates: readonly NetworkInterfaceCandidate[]
): readonly NetworkInterfaceCandidate[] => {
  const scored: {
    readonly item: NetworkInterfaceCandidate
    readonly priority: number
  }[] = []
  for (const item of candidates) {
    if (item.internal || item.family !== "IPv4") continue
    const normalizedAddress = normalizeIpAddress(item.address)
    const priority = lanIpv4Priority(item.interfaceName, normalizedAddress)
    if (priority < 0) continue
    scored.push({
      item: { ...item, address: normalizedAddress },
      priority,
    })
  }
  scored.sort((left, right) => {
    if (left.priority !== right.priority) return left.priority - right.priority
    return left.item.interfaceName.localeCompare(right.item.interfaceName)
  })
  const seenIps = new Set<string>()
  const unique: NetworkInterfaceCandidate[] = []
  for (const entry of scored) {
    if (seenIps.has(entry.item.address)) continue
    seenIps.add(entry.item.address)
    unique.push(entry.item)
  }
  return unique
}

export type Slash24ScanPlan = {
  readonly subnets: readonly string[]
  readonly targets: readonly string[]
}

export const buildSlash24Targets = (
  localIps: readonly string[],
  maxSubnets: number = HOST_LIMITS.maxScanSubnets
): Slash24ScanPlan => {
  const selfIps = new Set<string>()
  const prefixes: string[] = []
  const seenPrefixes = new Set<string>()

  for (const raw of localIps) {
    const ip = normalizeIpAddress(raw)
    const octets = ipv4Octets(ip)
    if (!octets || !isUsableLanIpv4(ip)) continue
    selfIps.add(ip)
    const prefix = `${octets[0]}.${octets[1]}.${octets[2]}`
    if (!seenPrefixes.has(prefix) && prefixes.length < maxSubnets) {
      seenPrefixes.add(prefix)
      prefixes.push(prefix)
    }
  }

  const subnets = prefixes.map((prefix) => `${prefix}.0/24`)
  const targets: string[] = []
  for (const prefix of prefixes) {
    for (let host = 1; host <= 254; host += 1) {
      const candidate = `${prefix}.${host}`
      if (!selfIps.has(candidate)) {
        targets.push(candidate)
      }
    }
  }

  return { subnets, targets }
}
