import { LOCAL_HOST_ID } from "@shared/hosts"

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
    pathname === "/api/hosts" ||
    pathname.startsWith("/api/hosts/") ||
    pathname === "/api/files/cross-host-transfer" ||
    pathname.startsWith("/api/file-sync/") ||
    // 拓扑与全部全局聚合接口固定向主控端发起，由主控端探测已配置的全部主机。
    pathname === "/api/wireguard/topology" ||
    pathname.startsWith("/api/global/") ||
    // 日志上报固定发给当前同源服务，不随选中主机走远程代理。
    pathname.startsWith("/api/logduck/") ||
    // 手机 QQ 通过主控端 ADB 操作已连设备，始终发往主控端。
    pathname.startsWith("/api/android-qq/") ||
    // 群聊编排由主控端统一调度跨主机机器人与真机。
    pathname.startsWith("/api/group-stage/")
  )
}

/**
 * 将业务 API 路径按当前激活主机解析为同源地址：
 * - local 主机或 hosts 端点直连主控端；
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
