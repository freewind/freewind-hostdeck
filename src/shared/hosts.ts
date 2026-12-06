/**
 * 多主机管理、多网卡 IP 筛选与代理路径纯规则（前后端共用）。
 *
 * 规则与 spec/hosts 保持一致；不含任何 Node 或 DOM 运行时依赖。
 */

export const LOCAL_HOST_ID = "local" as const
export const HOST_URL_PARAM = "host" as const
export const HOST_BIND_HOST = "0.0.0.0" as const
export const MDNS_SERVICE_TYPE = "computer-mgr" as const
export const MDNS_PROTOCOL = "tcp" as const

export const PROXY_UPSTREAM_HEADER = "x-host-proxy-upstream" as const
export const PROXY_HOP_HEADER = "x-computer-manager-proxy-hop" as const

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

export type NetworkInterfaceCandidate = {
  interfaceName: string
  address: string
  netmask: string
  family: "IPv4" | "IPv6"
  internal: boolean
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

/** 排除环回、链路本地、Clash FakeIP（198.18/15）与不可路由网段。 */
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

export const rankLanIpv4Candidates = (
  candidates: readonly NetworkInterfaceCandidate[]
): NetworkInterfaceCandidate[] => {
  const scored: { item: NetworkInterfaceCandidate; score: number }[] = []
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

export const resolveMdnsAdvertisedIp = (
  candidates: readonly NetworkInterfaceCandidate[],
  preferredIp: string | null
): string | null => {
  const ranked = rankLanIpv4Candidates(candidates)
  if (preferredIp) {
    const normalizedPreferred = normalizeIpAddress(preferredIp)
    const matched = ranked.find((item) => item.address === normalizedPreferred)
    if (matched) return matched.address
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
  txtIp?: string | null
  addresses?: readonly string[]
  refererAddress?: string | null
}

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

export type HostValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; message: string }

export const validateHostAddress = (
  raw: string
): HostValidationResult<string> => {
  const trimmed = normalizeIpAddress(raw)
  if (!trimmed) {
    return { ok: false, message: "请输入主机 IP 或域名" }
  }
  if (trimmed.length > HOST_LIMITS.maxHostLength) {
    return {
      ok: false,
      message: `主机地址不能超过 ${HOST_LIMITS.maxHostLength} 个字符`,
    }
  }
  if (
    trimmed.includes("://") ||
    trimmed.includes("/") ||
    trimmed.includes("?") ||
    trimmed.includes("#") ||
    /\s/.test(trimmed)
  ) {
    return { ok: false, message: "只填写 IP 或主机名，不要带协议或路径" }
  }
  if (isValidIpv4(trimmed)) {
    return { ok: true, value: trimmed }
  }
  if (/^\[[0-9a-fA-F:]+\]$/.test(trimmed) || /^[a-zA-Z0-9.-]+$/.test(trimmed)) {
    return { ok: true, value: trimmed }
  }
  return { ok: false, message: "主机地址格式不合法" }
}

export const extractSafeProxyTargetPath = (
  rawTailWithQuery: string
): HostValidationResult<string> => {
  const normalized = rawTailWithQuery.startsWith("/")
    ? rawTailWithQuery
    : `/${rawTailWithQuery}`
  const qIndex = normalized.indexOf("?")
  const pathname = qIndex === -1 ? normalized : normalized.slice(0, qIndex)
  if (!pathname.startsWith("/api/") && pathname !== "/api") {
    return { ok: false, message: "代理只允许访问 /api/ 路径" }
  }
  if (pathname === "/api/hosts" || pathname.startsWith("/api/hosts/")) {
    return { ok: false, message: "禁止通过代理嵌套访问主机管理接口" }
  }
  if (pathname.includes("..")) {
    return { ok: false, message: "代理路径包含非法段" }
  }
  return { ok: true, value: normalized }
}

export const buildProxyTargetUrl = (
  host: string,
  port: number,
  targetPathAndQuery: string
): string => {
  const formattedHost =
    host.includes(":") && !host.startsWith("[") ? `[${host}]` : host
  return `http://${formattedHost}:${port}${targetPathAndQuery}`
}

export const shouldDispatchGlobalUnauthorized = (input: {
  status: number
  path: string
  hasUpstreamProxyHeader: boolean
}): boolean => {
  if (input.status !== 401) return false
  if (input.hasUpstreamProxyHeader) return false
  if (input.path.startsWith("/api/auth/")) return false
  return true
}

export const resolveActiveHostId = (
  rawHostParam: string | undefined,
  enabledRemoteHostIds: readonly string[]
): string => {
  if (!rawHostParam || rawHostParam === LOCAL_HOST_ID) return LOCAL_HOST_ID
  return enabledRemoteHostIds.includes(rawHostParam)
    ? rawHostParam
    : LOCAL_HOST_ID
}
