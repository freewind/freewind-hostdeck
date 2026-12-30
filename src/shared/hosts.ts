/**
 * 多主机管理、局域网 IPv4 筛选、/24 子网目标生成与代理路径纯规则（前后端共用）。
 *
 * 规则与 lan-scan-local-ip.md 及 spec/hosts 保持一致；不含任何 Node 或 DOM 运行时依赖。
 */

export const LOCAL_HOST_ID = "local" as const
export const GLOBAL_HOST_ID = "global" as const

export type HostOrderCandidate = {
  id: string
  instanceId?: string | null
  host?: string
  port?: number
}

/** 稳定排序键：优先 instanceId，缺失时回退 host:port，再回退 id。 */
export const getHostOrderKey = (entry: HostOrderCandidate): string => {
  if (entry.instanceId) return entry.instanceId
  if (entry.host && entry.port !== undefined) {
    return `${entry.host}:${entry.port}`
  }
  return entry.id
}

/**
 * 按跨主机统一顺序键（order）排序任意主机列表（含本机与远程主机）。
 * 未出现在 order 中的项保持原有相对顺序排在末尾。
 */
export const sortByHostOrder = <T extends HostOrderCandidate>(
  entries: readonly T[],
  order: readonly string[]
): T[] => {
  if (order.length === 0) return [...entries]
  const rank = new Map<string, number>()
  for (const [idx, key] of order.entries()) {
    if (!rank.has(key)) rank.set(key, idx)
  }
  return entries
    .map((entry, originalIndex) => {
      const byInstance = entry.instanceId
        ? rank.get(entry.instanceId)
        : undefined
      const byAddr =
        entry.host && entry.port !== undefined
          ? rank.get(`${entry.host}:${entry.port}`)
          : undefined
      const byId = rank.get(entry.id)
      const orderRank =
        byInstance !== undefined
          ? byInstance
          : byAddr !== undefined
            ? byAddr
            : byId !== undefined
              ? byId
              : order.length + originalIndex
      return { entry, orderRank, originalIndex }
    })
    .sort((a, b) =>
      a.orderRank !== b.orderRank
        ? a.orderRank - b.orderRank
        : a.originalIndex - b.originalIndex
    )
    .map((item) => item.entry)
}
export const HOST_URL_PARAM = "host" as const
export const HOST_BIND_HOST = "0.0.0.0" as const

/** 构造跳转到指定主机功能页的站内相对链接，供跨页面复用。 */
export const buildHostFeatureHref = (
  feature: string,
  activeHostId?: string | null,
  extraParams?: Record<string, string>
): string => {
  const params = new URLSearchParams()
  if (activeHostId && activeHostId !== LOCAL_HOST_ID) {
    params.set(HOST_URL_PARAM, activeHostId)
  }
  params.set("feature", feature)
  if (extraParams) {
    for (const [key, value] of Object.entries(extraParams)) {
      if (value) params.set(key, value)
    }
  }
  return `/?${params.toString()}`
}
export const HOST_BEACON_APP = "freewind-hostdeck" as const

export const PROXY_UPSTREAM_HEADER = "x-host-proxy-upstream" as const
export const PROXY_HOP_HEADER = "x-hostdeck-proxy-hop" as const
export const PROXY_RELAY_TARGET_HEADER = "x-hostdeck-relay-target" as const
export const PROXY_RELAY_ERROR_HEADER = "x-hostdeck-relay-error" as const
export const PROXY_RELAY_VIA_HEADER = "x-hostdeck-relay-via" as const
export const HOST_RUNTIME_TOKEN_HEADER = "x-hostdeck-runtime-token" as const

export const HOST_LIMITS = {
  maxNameLength: 64,
  maxHostLength: 253,
  minPort: 1,
  maxPort: 65535,
  maxRemoteHosts: 32,
  testTimeoutMs: 5_000,
  scanTimeoutMs: 1_200,
  scanConcurrency: 24,
  maxScanSubnets: 3,
  proxyTimeoutMs: 60_000,
} as const

export type NetworkInterfaceCandidate = {
  interfaceName: string
  address: string
  netmask: string
  family: "IPv4" | "IPv6"
  internal: boolean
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

/**
 * 校验本机可用于局域网扫描/展示的 IPv4 地址：
 * 排除 0/8、127/8（回环）、169.254/16（链路本地）、100.64/10（CGNAT）、
 * 198.18/15（Clash TUN fake-ip）及 224+/4（组播与保留段）。
 */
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

/**
 * 优先级（数值越小越优先）：
 * 0: 物理局域网网卡（en/eth/wlan）+ RFC1918 私网
 * 1: 其他非黑名单网卡 + RFC1918 私网
 * 2: 物理局域网网卡 + 非 RFC1918 合法 IPv4
 * 3: 其他非黑名单网卡 + 非 RFC1918 合法 IPv4
 * 返回 -1 表示被接口黑名单或 IP 校验过滤。
 */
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
): NetworkInterfaceCandidate[] => {
  const scored: { item: NetworkInterfaceCandidate; priority: number }[] = []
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
  subnets: string[]
  targets: string[]
}

/**
 * 根据本机可用 IPv4 列表推导待扫描的 /24 目标（A.B.C.1 ~ A.B.C.254），
 * 按 /24 前缀去重并排除所有本机自身 IP。
 */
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

export const resolveActiveHostId = (
  rawHostParam: string | undefined,
  enabledRemoteHostIds: readonly string[]
): string => {
  if (!rawHostParam || rawHostParam === LOCAL_HOST_ID) return LOCAL_HOST_ID
  if (rawHostParam === GLOBAL_HOST_ID) return GLOBAL_HOST_ID
  return enabledRemoteHostIds.includes(rawHostParam)
    ? rawHostParam
    : LOCAL_HOST_ID
}

export type ExpiryTone = "expired" | "urgent" | "soon" | "normal"

export type ExpiryCountdown = {
  daysRemaining: number
  label: string
  shortLabel: string
  dateText: string
  tone: ExpiryTone
}

/** 按本地自然日计算到期日期的倒数天数；null 表示无到期。 */
export const computeExpiryCountdown = (
  expiresAt: number | null | undefined,
  now: number = Date.now()
): ExpiryCountdown | null => {
  if (expiresAt === null || expiresAt === undefined) return null
  const nowDate = new Date(now)
  const todayStart = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate()
  ).getTime()
  const target = new Date(expiresAt)
  const targetStart = new Date(
    target.getFullYear(),
    target.getMonth(),
    target.getDate()
  ).getTime()
  const daysRemaining = Math.round((targetStart - todayStart) / 86_400_000)
  const y = target.getFullYear()
  const m = String(target.getMonth() + 1).padStart(2, "0")
  const d = String(target.getDate()).padStart(2, "0")
  const dateText = `${y}-${m}-${d}`
  if (daysRemaining < 0) {
    const overdue = Math.abs(daysRemaining)
    return {
      daysRemaining,
      label: `已过期 ${overdue} 天`,
      shortLabel: `过期 ${overdue} 天`,
      dateText,
      tone: "expired",
    }
  }
  if (daysRemaining === 0) {
    return {
      daysRemaining,
      label: "今天到期",
      shortLabel: "今到期",
      dateText,
      tone: "urgent",
    }
  }
  return {
    daysRemaining,
    label: `剩 ${daysRemaining} 天`,
    shortLabel: `剩 ${daysRemaining} 天`,
    dateText,
    tone:
      daysRemaining <= 7 ? "urgent" : daysRemaining <= 30 ? "soon" : "normal",
  }
}

export const formatDateInputValue = (ts: number | null | undefined): string => {
  if (ts === null || ts === undefined) return ""
  const d = new Date(ts)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${y}-${m}-${day}`
}

export const HOST_ICON_KEYS = [
  "server",
  "laptop",
  "desktop",
  "pc-case",
  "cpu",
  "circuit-board",
  "terminal",
  "code",
  "container",
  "database",
  "bot",
  "home",
  "android",
  "ios",
  "smartphone",
  "tablet",
  "tv-box",
  "tv",
  "emulator",
  "watch",
  "gamepad",
  "camera",
  "speaker",
  "printer",
  "router",
  "wifi",
  "network",
  "cast",
  "radio-tower",
  "globe",
  "cloud",
  "cloud-cog",
  "shield",
  "lock",
  "hard-drive",
  "usb",
] as const

export type HostIconKey = (typeof HOST_ICON_KEYS)[number]

export const HOST_ICON_COLOR_KEYS = [
  "default",
  "slate",
  "blue",
  "sky",
  "cyan",
  "emerald",
  "amber",
  "orange",
  "rose",
  "purple",
] as const

export type HostIconColorKey = (typeof HOST_ICON_COLOR_KEYS)[number]

export const HOST_NETWORK_KINDS = ["lan", "vps"] as const

export type HostNetworkKind = (typeof HOST_NETWORK_KINDS)[number]

export const HOST_NETWORK_KIND_LABELS: Record<HostNetworkKind, string> = {
  lan: "局域网",
  vps: "VPS",
}
