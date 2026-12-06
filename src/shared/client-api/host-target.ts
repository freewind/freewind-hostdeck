import {
  LOCAL_HOST_ID,
  PROXY_UPSTREAM_HEADER,
  shouldDispatchGlobalUnauthorized,
} from "@shared/hosts"

let activeHostId: string = LOCAL_HOST_ID
const listeners = new Set<() => void>()

export const getActiveHostId = (): string => activeHostId

export const setActiveHostId = (nextHostId: string): void => {
  const normalized = nextHostId.trim() || LOCAL_HOST_ID
  if (normalized === activeHostId) return
  activeHostId = normalized
  for (const listener of listeners) listener()
}

export const subscribeActiveHostId = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const isLocalOnlyApiPath = (path: string): boolean => {
  const qIndex = path.indexOf("?")
  const pathname = qIndex === -1 ? path : path.slice(0, qIndex)
  return (
    pathname === "/api/auth" ||
    pathname.startsWith("/api/auth/") ||
    pathname === "/api/hosts" ||
    pathname.startsWith("/api/hosts/")
  )
}

/**
 * 将业务 API 路径按当前激活主机解析为同源地址：
 * - local 主机或 auth/hosts 端点直连主控端；
 * - 远程主机统一走 /api/hosts/:hostId/proxy/...，保持同源 Cookie、SSE 与大文件流式透传。
 */
export const resolveTargetApiPath = (path: string, hostId?: string): string => {
  const target = hostId ?? activeHostId
  if (!target || target === LOCAL_HOST_ID || isLocalOnlyApiPath(path)) {
    return path
  }
  const normalized = path.startsWith("/") ? path : `/${path}`
  return `/api/hosts/${encodeURIComponent(target)}/proxy${normalized}`
}

export const hasProxyUpstreamHeader = (headers: {
  get(name: string): string | null
}): boolean => headers.get(PROXY_UPSTREAM_HEADER) !== null

export const isGlobalUnauthorizedResponse = (input: {
  status: number
  path: string
  hasUpstreamProxyHeader: boolean
}): boolean => shouldDispatchGlobalUnauthorized(input)
