import { setActiveHostId } from "@shared/client-api"
import {
  GLOBAL_HOST_ID,
  LOCAL_HOST_ID,
  resolveActiveHostId,
} from "@shared/hosts"
import type { QueryClient } from "@tanstack/react-query"
import { clearHostQueryData } from "@web/features/hosts/host-query-client"
import { useLayoutEffect, useState } from "react"

type UseSyncedHostOptions = {
  hostParam: string | undefined
  enabledRemoteIds: readonly string[]
  hostsLoaded: boolean
  rootQueryClient: QueryClient
  onResetInvalidHostParam?: () => void
}

/**
 * 以 URL 解析出的 resolvedHostId 为唯一真源，同步模块级 activeHostId 与单机查询缓存：
 * - global 只是前端聚合视图哨兵，不能写入 activeHostId，否则单机/全局请求会误走 /api/hosts/global/proxy/*；
 * - 主机切换过渡帧返回 isHostSyncing=true，调用方据此延后挂载单机视图并禁用单机查询，避免新旧主机错配发请求；
 * - 切进 global 时不清理本机缓存，仅在切到真实主机（local 或远程节点）时清理目标缓存。
 */
export const useSyncedHost = ({
  hostParam,
  enabledRemoteIds,
  hostsLoaded,
  rootQueryClient,
  onResetInvalidHostParam,
}: UseSyncedHostOptions) => {
  // 主机清单还在加载时先保留 URL 里的 host 参数；加载完成后若不在已启用列表则安全回退 local。
  const resolvedHostId = hostsLoaded
    ? resolveActiveHostId(hostParam, enabledRemoteIds)
    : (hostParam ?? LOCAL_HOST_ID)
  const isGlobalMode = resolvedHostId === GLOBAL_HOST_ID
  const effectiveScopedHostId = isGlobalMode ? LOCAL_HOST_ID : resolvedHostId

  const [syncedHostId, setSyncedHostId] = useState<string>(() => {
    setActiveHostId(effectiveScopedHostId)
    return resolvedHostId
  })

  const isHostSyncing = resolvedHostId !== syncedHostId

  useLayoutEffect(() => {
    if (resolvedHostId !== syncedHostId) {
      if (resolvedHostId !== GLOBAL_HOST_ID) {
        clearHostQueryData(resolvedHostId, rootQueryClient)
      }
      setActiveHostId(effectiveScopedHostId)
      setSyncedHostId(resolvedHostId)
    }
    if (hostsLoaded && hostParam && resolvedHostId === LOCAL_HOST_ID) {
      onResetInvalidHostParam?.()
    }
  }, [
    resolvedHostId,
    effectiveScopedHostId,
    syncedHostId,
    hostsLoaded,
    hostParam,
    rootQueryClient,
    onResetInvalidHostParam,
  ])

  return {
    resolvedHostId,
    syncedHostId,
    isGlobalMode,
    isHostSyncing,
    effectiveScopedHostId,
  }
}
