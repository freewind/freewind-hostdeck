/**
 * Hosts 模块持久化存储、多网卡筛选与 mDNS 注册/发现 IP 规则契约（SSOT）。
 */

export type UnixMillis = number

export const LOCAL_HOST_ID = "local" as const
export const HOST_URL_PARAM = "host" as const
export const HOST_FEATURE_KEY = "hosts" as const
export const HOST_BIND_HOST = "0.0.0.0" as const

/** DNS-SD 服务类型（RFC 6763：service name 不超过 15 字节，实际服务为 _computer-mgr._tcp.local）。 */
export const MDNS_SERVICE_TYPE = "computer-mgr" as const
export const MDNS_PROTOCOL = "tcp" as const

export const HOST_LIMITS = {
  maxNameLength: 64,
  maxHostLength: 253,
  maxPasswordLength: 256,
  minPort: 1,
  maxPort: 65535,
  maxRemoteHosts: 32,
  testTimeoutMs: 5_000,
  discoverTimeoutMs: 2_500,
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
    mdns_enabled INTEGER NOT NULL,
    mdns_preferred_ip TEXT,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS host_remote (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    host TEXT NOT NULL,
    port INTEGER NOT NULL,
    password TEXT NOT NULL,
    source TEXT NOT NULL,
    mdns_id TEXT,
    enabled INTEGER NOT NULL,
    position INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_host_remote_position
    ON host_remote (position, created_at, id);
` as const

export type HostSource = "manual" | "mdns"

export type HostRemoteRecord = {
  readonly id: string
  readonly name: string
  readonly host: string
  readonly port: number
  readonly password: string
  readonly source: HostSource
  readonly mdnsId: string | null
  readonly enabled: boolean
  readonly position: number
  readonly createdAt: UnixMillis
  readonly updatedAt: UnixMillis
}

export type HostLocalSettingsRecord = {
  readonly id: typeof LOCAL_HOST_ID
  readonly instanceId: string
  readonly displayName: string
  readonly mdnsEnabled: boolean
  readonly mdnsPreferredIp: string | null
  readonly updatedAt: UnixMillis
}

export type NetworkInterfaceCandidate = {
  readonly interfaceName: string
  readonly address: string
  readonly netmask: string
  readonly family: "IPv4" | "IPv6"
  readonly internal: boolean
}

const VIRTUAL_INTERFACE_PREFIXES = [
  "lo",
  "utun",
  "tun",
  "tap",
  "ppp",
  "wg",
  "tailscale",
  "docker",
  "veth",
  "br-",
  "bridge",
  "virbr",
  "vmnet",
  "vboxnet",
  "awdl",
  "llw",
  "anpi",
] as const

const PHYSICAL_INTERFACE_PREFIXES = ["en", "eth", "wlan", "wl"] as const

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

/** 排除不可跨主机连通或虚拟隧道网段（127/8、169.254/16、198.18/15 Clash FakeIP、0/8、224+/4）。 */
export const isConnectableLanIpv4 = (rawIp: string): boolean => {
  const ip = normalizeIpAddress(rawIp)
  const octets = ipv4Octets(ip)
  if (!octets) return false
  const [a, b] = octets
  if (a === 0 || a === 127) return false
  if (a === 169 && b === 254) return false
  if (a === 198 && (b === 18 || b === 19)) return false
  if (a >= 224) return false
  return true
}

export const isVirtualInterfaceName = (name: string): boolean => {
  const lower = name.toLowerCase()
  return VIRTUAL_INTERFACE_PREFIXES.some((prefix) => lower.startsWith(prefix))
}

/**
 * 为候选网卡 IPv4 打分：
 * 物理网卡 + 私网地址（192.168/16 > 10/8 > 172.16-31/12 > 其它可连地址）得分最高，
 * 虚拟/隧道网卡即使意外出现可连 IP 也排在物理网卡之后。
 */
export const scoreIpv4Candidate = (
  interfaceName: string,
  ip: string
): number => {
  const normalized = normalizeIpAddress(ip)
  if (!isConnectableLanIpv4(normalized)) return -1
  const octets = ipv4Octets(normalized)
  if (!octets) return -1
  const [a, b] = octets
  let score = 0
  const lower = interfaceName.toLowerCase()
  if (isVirtualInterfaceName(lower)) {
    score -= 500
  } else if (PHYSICAL_INTERFACE_PREFIXES.some((p) => lower.startsWith(p))) {
    score += 200
  } else {
    score += 100
  }
  if (a === 192 && b === 168) {
    score += 80
  } else if (a === 10) {
    score += 60
  } else if (a === 172 && b >= 16 && b <= 31) {
    score += 50
  } else if (a === 100 && b >= 64 && b <= 127) {
    score += 10
  } else {
    score += 30
  }
  return score
}

/** 列出本机可对外广播的 IPv4 候选网卡，按推荐优先级降序排列。 */
export const rankLanIpv4Candidates = (
  candidates: readonly NetworkInterfaceCandidate[]
): readonly NetworkInterfaceCandidate[] => {
  const scored: {
    readonly item: NetworkInterfaceCandidate
    readonly score: number
  }[] = []
  for (const item of candidates) {
    if (item.internal || item.family !== "IPv4") continue
    const score = scoreIpv4Candidate(item.interfaceName, item.address)
    if (score < 0) continue
    scored.push({
      item: { ...item, address: normalizeIpAddress(item.address) },
      score,
    })
  }
  scored.sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score
    return left.item.interfaceName.localeCompare(right.item.interfaceName)
  })
  return scored.map((entry) => entry.item)
}

/**
 * 解析本机 mDNS 应注册广播的唯一 IPv4：
 * 1. 若用户显式指定 mdnsPreferredIp 且该 IP 仍在当前可连 IPv4 列表中，优先使用它；
 * 2. 否则按物理局域网网卡评分自动取最优 IP；
 * 3. 无可用局域网 IPv4 时返回 null（HTTP 仍监听 0.0.0.0，mDNS 暂不广播错误地址）。
 */
export const resolveMdnsAdvertisedIp = (
  candidates: readonly NetworkInterfaceCandidate[],
  preferredIp: string | null
): string | null => {
  const ranked = rankLanIpv4Candidates(candidates)
  if (preferredIp) {
    const normalizedPreferred = normalizeIpAddress(preferredIp)
    const matched = ranked.find((item) => item.address === normalizedPreferred)
    if (matched) return matched.address
    // 允许存在非虚拟但未优先的显式网卡 IP（只要它确实存在于本机可连 IPv4 中）
    const fallbackExact = candidates.find(
      (item) =>
        !item.internal &&
        item.family === "IPv4" &&
        normalizeIpAddress(item.address) === normalizedPreferred &&
        isConnectableLanIpv4(item.address)
    )
    if (fallbackExact) return normalizeIpAddress(fallbackExact.address)
  }
  return ranked[0]?.address ?? null
}

export type MdnsServiceRecordInput = {
  readonly txtIp?: string | null
  readonly addresses?: readonly string[]
  readonly refererAddress?: string | null
}

/**
 * 发现端解析远端主机的连接 IP：
 * 1. 首选服务 TXT 记录中显式声明的注册 IP（TXT.ip）；
 * 2. 其次从 A 记录地址中筛选最优可连局域网 IPv4（排除 127/198.18/169.254/IPv6）；
 * 3. 最后回落 UDP 包来源地址（refererAddress）。
 */
export const resolveDiscoveredServiceIp = (
  record: MdnsServiceRecordInput
): string | null => {
  if (record.txtIp && isConnectableLanIpv4(record.txtIp)) {
    return normalizeIpAddress(record.txtIp)
  }
  let bestAddress: string | null = null
  let bestScore = -1
  for (const addr of record.addresses ?? []) {
    const normalized = normalizeIpAddress(addr)
    if (!isConnectableLanIpv4(normalized)) continue
    const score = scoreIpv4Candidate("eth0", normalized)
    if (score > bestScore) {
      bestScore = score
      bestAddress = normalized
    }
  }
  if (bestAddress) return bestAddress
  if (record.refererAddress && isConnectableLanIpv4(record.refererAddress)) {
    return normalizeIpAddress(record.refererAddress)
  }
  return null
}

/** 构造在局域网内唯一的 mDNS 实例名称（供展示与去重）。 */
export const sanitizeMdnsInstanceName = (
  displayName: string,
  instanceId: string
): string => {
  const base = displayName
    .trim()
    .replaceAll(".", "-")
    .replaceAll(/[\r\n\t]+/g, " ")
    .slice(0, 40)
  const suffix = instanceId.slice(0, 6)
  return base ? `${base} (${suffix})` : `computer-manager-${suffix}`
}
