/**
 * Hosts 模块前后端边界协议、校验与代理路由同构纯规则（SSOT）。
 */

import {
  HOST_LIMITS,
  type HostSource,
  isValidIpv4,
  LOCAL_HOST_ID,
  normalizeIpAddress,
  type UnixMillis,
} from "./storage"

export const HOST_API_PATHS = {
  list: "/api/hosts",
  localSettings: "/api/hosts/local",
  discover: "/api/hosts/discover",
  beacon: "/api/hosts/beacon",
  create: "/api/hosts",
  item: "/api/hosts/:hostId",
  test: "/api/hosts/test",
  self: "/api/hosts/self",
  proxyPrefix: "/api/hosts/:hostId/proxy",
} as const

export const PROXY_HEADERS = {
  upstreamMarker: "x-host-proxy-upstream",
  proxyHop: "x-computer-manager-proxy-hop",
} as const

export type HostInterfaceOption = {
  readonly interfaceName: string
  readonly address: string
  readonly recommended: boolean
}

export type LocalHostInfo = {
  readonly id: typeof LOCAL_HOST_ID
  readonly instanceId: string
  readonly displayName: string
  readonly listenHost: string
  readonly port: number
  readonly primaryIp: string | null
  readonly interfaces: readonly HostInterfaceOption[]
}

export type RemoteHostSummary = {
  readonly id: string
  readonly name: string
  readonly host: string
  readonly port: number
  readonly hasPassword: boolean
  readonly source: HostSource
  readonly instanceId: string | null
  readonly enabled: boolean
  readonly position: number
  readonly createdAt: UnixMillis
  readonly updatedAt: UnixMillis
}

export type DiscoveredHostItem = {
  readonly instanceId: string
  readonly name: string
  readonly ip: string
  readonly port: number
  readonly platform: string | null
  readonly alreadyAddedHostId: string | null
  readonly lastSeenAt: UnixMillis
}

export type HostsOverviewResponse = {
  readonly local: LocalHostInfo
  readonly hosts: readonly RemoteHostSummary[]
  readonly discovered: readonly DiscoveredHostItem[]
  readonly scannedSubnets: readonly string[]
  readonly lastScannedAt: UnixMillis | null
}

export type HostTestResult = {
  readonly reachable: boolean
  readonly authenticated: boolean
  readonly latencyMs: number | null
  readonly instanceId: string | null
  readonly displayName: string | null
  readonly platform: string | null
  readonly lanIp: string | null
  readonly message: string
}

export type ValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly message: string }

/** 校验远程主机地址：支持 IPv4、方括号/裸 IPv6 与合法主机名，拒绝协议头、路径与空白。 */
export const validateHostAddress = (raw: string): ValidationResult<string> => {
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
  // 简化主机名校验（含 .local）或方括号 IPv6
  if (/^\[[0-9a-fA-F:]+\]$/.test(trimmed) || /^[a-zA-Z0-9.-]+$/.test(trimmed)) {
    return { ok: true, value: trimmed }
  }
  return { ok: false, message: "主机地址格式不合法" }
}

export const validateHostPort = (raw: number): ValidationResult<number> => {
  if (
    !Number.isInteger(raw) ||
    raw < HOST_LIMITS.minPort ||
    raw > HOST_LIMITS.maxPort
  ) {
    return {
      ok: false,
      message: `端口必须是 ${HOST_LIMITS.minPort}-${HOST_LIMITS.maxPort} 的整数`,
    }
  }
  return { ok: true, value: raw }
}

export const validateHostName = (raw: string): ValidationResult<string> => {
  const trimmed = raw.trim()
  if (!trimmed) {
    return { ok: false, message: "请输入主机名称" }
  }
  if (trimmed.length > HOST_LIMITS.maxNameLength) {
    return {
      ok: false,
      message: `主机名称不能超过 ${HOST_LIMITS.maxNameLength} 个字符`,
    }
  }
  return { ok: true, value: trimmed }
}

/**
 * 解析前端为当前激活主机拼装的请求路径：
 * - local 主机直接使用原路径（如 /api/processes）；
 * - 远程主机统一走 /api/hosts/:hostId/proxy + 原路径，保持同源 Cookie 与 SSE/二进制流透传。
 */
export const resolveHostScopedApiPath = (
  activeHostId: string | null | undefined,
  apiPath: string
): string => {
  if (!activeHostId || activeHostId === LOCAL_HOST_ID) return apiPath
  const normalized = apiPath.startsWith("/") ? apiPath : `/${apiPath}`
  return `/api/hosts/${encodeURIComponent(activeHostId)}/proxy${normalized}`
}

/**
 * 服务端代理路径安全校验与提取：
 * 只允许代理 `/api/...`，且禁止访问 `/api/hosts`（含嵌套 `/proxy`），
 * 防止代理循环与借助主机路由触发的 SSRF 递归。
 */
export const extractSafeProxyTargetPath = (
  rawTailWithQuery: string
): ValidationResult<string> => {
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

/**
 * 客户端 401 全局登出拦截判定（与 Auth 规范联动）：
 * 当且仅当响应状态为 401、路径不是 /api/auth/* 且不带 x-host-proxy-upstream 头时，
 * 才认为是当前主控台会话失效并触发整站登出；远程主机密码错误只在该主机标签内报错。
 */
export const shouldDispatchGlobalUnauthorized = (input: {
  readonly status: number
  readonly path: string
  readonly hasUpstreamProxyHeader: boolean
}): boolean => {
  if (input.status !== 401) return false
  if (input.hasUpstreamProxyHeader) return false
  if (input.path.startsWith("/api/auth/")) return false
  return true
}

/**
 * 从 URL 参数中解析当前激活主机 ID：
 * 非法、未知或未启用的 hostId 一律回退 local。
 */
export const resolveActiveHostId = (
  rawHostParam: string | undefined,
  enabledRemoteHostIds: readonly string[]
): string => {
  if (!rawHostParam || rawHostParam === LOCAL_HOST_ID) return LOCAL_HOST_ID
  return enabledRemoteHostIds.includes(rawHostParam)
    ? rawHostParam
    : LOCAL_HOST_ID
}
