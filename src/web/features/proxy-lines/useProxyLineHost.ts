import type { ProxyLinesOverview } from "@shared/api-contract"
import {
  fetchHosts,
  fetchProxyLines,
  getActiveHostId,
} from "@shared/client-api"
import { LOCAL_HOST_ID } from "@shared/hosts"
import { useQuery } from "@tanstack/react-query"
import { useMemo, useState } from "react"

const STORAGE_KEY = "hostdeck:proxy-line-host"

export type ProxyLineHostCandidate = {
  id: string
  label: string
  host: string
  engineSupported: boolean
  lineCount: number
  reachable: boolean
}

const readSavedHostId = (): string => {
  if (typeof window === "undefined") return ""
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? ""
  } catch {
    return ""
  }
}

const writeSavedHostId = (id: string): void => {
  if (typeof window === "undefined") return
  try {
    if (id) {
      window.localStorage.setItem(STORAGE_KEY, id)
    } else {
      window.localStorage.removeItem(STORAGE_KEY)
    }
  } catch {
    // 忽略无痕模式或存储受限错误
  }
}

const probeHostLines = async (
  hostId: string
): Promise<ProxyLinesOverview | null> => {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 4_000)
    try {
      return await fetchProxyLines({ hostId, signal: controller.signal })
    } finally {
      clearTimeout(timer)
    }
  } catch {
    return null
  }
}

/**
 * 按能力（engineSupported）自动发现局域网内真正运行代理引擎的主机：
 * - 不写死主机名或 IP；
 * - 多台主机同时提供代理引擎时，可通过选择器切换并记住偏好。
 */
export const useProxyLineHost = () => {
  const activeHostId = getActiveHostId()
  const [preferredHostId, setPreferredHostId] =
    useState<string>(readSavedHostId)

  const hostsQuery = useQuery({
    queryKey: ["hosts", "overview", "proxy-line-discovery"],
    queryFn: ({ signal }) => fetchHosts({ signal }),
    staleTime: 60_000,
  })

  const discoveryTargets = useMemo(() => {
    const list: Array<{ id: string; label: string; host: string }> = [
      {
        id: LOCAL_HOST_ID,
        label: hostsQuery.data?.local.displayName || "本机",
        host: hostsQuery.data?.local.primaryIp || "127.0.0.1",
      },
    ]
    for (const remote of hostsQuery.data?.hosts ?? []) {
      list.push({
        id: remote.id,
        label: remote.name,
        host: remote.host,
      })
    }
    return list
  }, [hostsQuery.data])

  const discoveryKey = discoveryTargets.map((item) => item.id).join(",")

  const discoveryQuery = useQuery({
    queryKey: ["proxy-lines", "host-discovery", discoveryKey],
    enabled: discoveryTargets.length > 0,
    staleTime: 30_000,
    queryFn: async (): Promise<ProxyLineHostCandidate[]> => {
      const results = await Promise.all(
        discoveryTargets.map(
          async (target): Promise<ProxyLineHostCandidate> => {
            const overview = await probeHostLines(target.id)
            return {
              ...target,
              engineSupported: overview?.engineSupported ?? false,
              lineCount: overview?.lines.length ?? 0,
              reachable: overview !== null,
            }
          }
        )
      )
      return results
    },
  })

  const candidates = discoveryQuery.data ?? []
  const supportedHosts = useMemo(
    () =>
      candidates
        .filter((item) => item.engineSupported)
        .sort((a, b) => b.lineCount - a.lineCount),
    [candidates]
  )

  const resolvedHostId = useMemo(() => {
    if (
      preferredHostId &&
      candidates.some((item) => item.id === preferredHostId && item.reachable)
    ) {
      return preferredHostId
    }
    if (
      candidates.some(
        (item) => item.id === activeHostId && item.engineSupported
      )
    ) {
      return activeHostId
    }
    return supportedHosts[0]?.id ?? activeHostId
  }, [preferredHostId, activeHostId, candidates, supportedHosts])

  const resolvedHost =
    candidates.find((item) => item.id === resolvedHostId) ?? null

  const selectHostId = (nextId: string) => {
    setPreferredHostId(nextId)
    writeSavedHostId(nextId)
  }

  return {
    hostId: resolvedHostId,
    host: resolvedHost,
    candidates,
    supportedHosts,
    selectHostId,
    isDiscovering: hostsQuery.isLoading || discoveryQuery.isLoading,
    rediscover: () => discoveryQuery.refetch(),
  }
}
