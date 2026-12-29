import { getActiveHostId, subscribeActiveHostId } from "@shared/client-api"
import { LOCAL_HOST_ID } from "@shared/hosts"
import { useHostsQuery } from "@web/features/hosts/queries"
import { useCallback, useSyncExternalStore } from "react"

const LOOPBACK_HOSTS = new Set([
  "127.0.0.1",
  "localhost",
  "::1",
  "[::1]",
  "0.0.0.0",
])

/**
 * 将后端返回的回环地址（如 http://127.0.0.1:6099/...）替换为实际可访问的主机名。
 * 非回环地址（用户显式配置的外网或自定义域名）保持不变。
 */
export const resolveLoopbackHostUrl = (
  rawUrl: string,
  targetHost: string | null | undefined
): string => {
  const trimmedHost = targetHost?.trim()
  if (!trimmedHost) return rawUrl
  try {
    const parsed = new URL(rawUrl)
    if (!LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) return rawUrl
    parsed.hostname =
      trimmedHost.includes(":") && !trimmedHost.startsWith("[")
        ? `[${trimmedHost}]`
        : trimmedHost
    return parsed.toString()
  } catch {
    return rawUrl
  }
}

/**
 * 返回一个 URL 解析函数：
 * - 若当前选中了远端节点，将回环地址替换为该节点 host；
 * - 若直接通过局域网 IP 打开该节点的 HostDeck，则替换为当前页面 hostname。
 */
export const useResolveActiveHostUrl = () => {
  const activeHostId = useSyncExternalStore(
    subscribeActiveHostId,
    getActiveHostId,
    () => LOCAL_HOST_ID
  )
  const hostsQuery = useHostsQuery(activeHostId !== LOCAL_HOST_ID)
  const remoteHost =
    activeHostId !== LOCAL_HOST_ID
      ? (hostsQuery.data?.hosts.find((item) => item.id === activeHostId)
          ?.host ?? null)
      : null
  const browserHost =
    typeof window !== "undefined" ? window.location.hostname : null
  const targetHost = remoteHost ?? browserHost

  return useCallback(
    (rawUrl: string) => resolveLoopbackHostUrl(rawUrl, targetHost),
    [targetHost]
  )
}
