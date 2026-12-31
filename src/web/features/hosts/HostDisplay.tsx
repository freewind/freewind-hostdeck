import type {
  HostsOverviewResponse,
  HostsStatusResponse,
} from "@shared/api-contract"
import { fetchHosts, fetchHostsStatus } from "@shared/client-api"
import { LOCAL_HOST_ID } from "@shared/hosts"
import { useQuery } from "@tanstack/react-query"
import {
  HostLabel,
  type HostLabelProps,
} from "@web/components/custom/HostLabel"
import { createContext, type ReactNode, useContext } from "react"
import { hostsKeys } from "./queries"

type HostDisplayRegistryValue = {
  overview: HostsOverviewResponse | undefined
  status: HostsStatusResponse | undefined
}

const HostDisplayContext = createContext<HostDisplayRegistryValue | null>(null)

/**
 * 在应用根层注入主机概览与轻量状态探测结果，使全局页与单机（独立 scopedQueryClient）
 * 页面里的 HostDisplay 共享同一份图标、颜色、离线状态与平台信息。
 */
export const HostDisplayProvider = ({
  overview,
  status,
  children,
}: HostDisplayRegistryValue & { children: ReactNode }) => (
  <HostDisplayContext.Provider value={{ overview, status }}>
    {children}
  </HostDisplayContext.Provider>
)

type ResolvedHostMeta = {
  name: string | undefined
  icon: string | null | undefined
  iconColor: string | null | undefined
  isLocal: boolean | undefined
  offline: boolean
  android: boolean
}

export const resolveHostDisplayMeta = (
  hostId: string | null | undefined,
  overview: HostsOverviewResponse | undefined,
  status: HostsStatusResponse | undefined
): ResolvedHostMeta => {
  if (!hostId) {
    return {
      name: undefined,
      icon: undefined,
      iconColor: undefined,
      isLocal: undefined,
      offline: false,
      android: false,
    }
  }
  if (hostId === LOCAL_HOST_ID) {
    return {
      name: overview?.local.displayName || "本机",
      icon: overview?.local.icon ?? null,
      iconColor: overview?.local.iconColor ?? null,
      isLocal: true,
      offline: false,
      android: status?.localPlatform === "android",
    }
  }
  const remote = overview?.hosts.find((item) => item.id === hostId)
  const remoteStatus = status?.hosts.find((item) => item.id === hostId)
  return {
    name: remote?.name,
    icon: remote?.icon ?? null,
    iconColor: remote?.iconColor ?? null,
    isLocal: remote ? false : undefined,
    offline: remoteStatus?.reachable === false,
    android: remoteStatus?.platform === "android",
  }
}

const useHostRegistry = (): HostDisplayRegistryValue => {
  const ctx = useContext(HostDisplayContext)
  // 未包裹 Provider（如独立组件测试）时仅订阅当前 QueryClient 缓存，不主动发请求。
  const cachedOverview = useQuery({
    queryKey: hostsKeys.overview,
    queryFn: ({ signal }) => fetchHosts({ signal }),
    enabled: false,
  })
  const cachedStatus = useQuery({
    queryKey: hostsKeys.status,
    queryFn: ({ signal }) => fetchHostsStatus({ signal }),
    enabled: false,
  })
  return ctx ?? { overview: cachedOverview.data, status: cachedStatus.data }
}

export const useHostDisplayMeta = (
  hostId: string | null | undefined
): ResolvedHostMeta => {
  const { overview, status } = useHostRegistry()
  return resolveHostDisplayMeta(hostId, overview, status)
}

export type HostDisplayProps = Omit<HostLabelProps, "name"> & {
  hostId?: string | null
  name?: string
}

/**
 * 统一的 HostDeck 主机展示组件：优先采用调用方显式传入的字段，
 * 缺省字段自动从全局 hosts overview / status 补齐（仅在明确 reachable === false 时标离线）。
 */
export const HostDisplay = ({
  hostId,
  name,
  icon,
  iconColor,
  isLocal,
  offline,
  android,
  ...rest
}: HostDisplayProps) => {
  const meta = useHostDisplayMeta(hostId)
  const resolvedName = name ?? meta.name ?? hostId ?? "未知主机"
  return (
    <HostLabel
      name={resolvedName}
      icon={icon !== undefined ? icon : meta.icon}
      iconColor={iconColor !== undefined ? iconColor : meta.iconColor}
      isLocal={isLocal !== undefined ? isLocal : (meta.isLocal ?? false)}
      offline={offline !== undefined ? offline : meta.offline}
      android={android !== undefined ? android : meta.android}
      {...rest}
    />
  )
}
