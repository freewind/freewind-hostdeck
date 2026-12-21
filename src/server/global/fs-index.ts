import { getFsIndexClient } from "@server/fs-index/client"
import {
  toFsIndexSettings,
  toFsIndexStatus,
  toMountInfo,
} from "@server/fs-index/handlers"
import type { HostStore } from "@server/hosts/store"
import type {
  FsIndexMountsResponse,
  FsIndexSettings,
  FsIndexStatus,
  GlobalFsIndexHost,
  GlobalFsIndexResponse,
} from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import { buildProxyTargetUrl, LOCAL_HOST_ID } from "@shared/hosts"

const REMOTE_TIMEOUT_MS = 8_000

type HostBase = Pick<
  GlobalFsIndexHost,
  "id" | "name" | "isLocal" | "hostAddress"
>

const formatError = (error: unknown): string => {
  if (error instanceof Error) {
    if (error.name === "AbortError" || error.name === "TimeoutError") {
      return "连接超时"
    }
    return error.message
  }
  return "无法连接"
}

const isNetworkFailure = (error: unknown): boolean => {
  if (!(error instanceof Error)) return true
  return (
    error.name === "AbortError" ||
    error.name === "TimeoutError" ||
    error.name === "TypeError"
  )
}

const fetchJsonWithTimeout = async <T>(
  url: string
): Promise<{ status: number; data: T | null }> => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REMOTE_TIMEOUT_MS)
  try {
    const res = await fetch(url, { method: "GET", signal: controller.signal })
    if (!res.ok) {
      return { status: res.status, data: null }
    }
    const data = (await res.json()) as T
    return { status: res.status, data }
  } finally {
    clearTimeout(timer)
  }
}

const collectLocalFsIndex = async (
  base: HostBase,
  injectedClient?: ReturnType<typeof getFsIndexClient>
): Promise<GlobalFsIndexHost> => {
  const client = injectedClient ?? getFsIndexClient()
  const warnings: string[] = []

  const [statusRes, settingsRes, mountsRes] = await Promise.allSettled([
    client.status(),
    client.getConfig(),
    client.listMounts(),
  ])

  const status =
    statusRes.status === "fulfilled" ? toFsIndexStatus(statusRes.value) : null
  if (statusRes.status === "rejected") {
    warnings.push(`状态读取失败：${formatError(statusRes.reason)}`)
  }

  const settings =
    settingsRes.status === "fulfilled"
      ? toFsIndexSettings(settingsRes.value)
      : null
  if (settingsRes.status === "rejected") {
    warnings.push(`规则读取失败：${formatError(settingsRes.reason)}`)
  }

  const mounts: FsIndexMountsResponse | null =
    mountsRes.status === "fulfilled"
      ? {
          mounts: mountsRes.value.mounts.map(toMountInfo),
          pendingCount: mountsRes.value.pending_count,
          allowedCount: mountsRes.value.allowed_count,
          deniedCount: mountsRes.value.denied_count,
        }
      : null
  if (mountsRes.status === "rejected") {
    warnings.push(`挂载点读取失败：${formatError(mountsRes.reason)}`)
  }

  const allFailed = !status && !settings && !mounts
  return {
    ...base,
    reachable: true,
    error: allFailed ? (warnings[0] ?? "无法读取索引信息") : null,
    status,
    settings,
    mounts,
    warnings: allFailed ? [] : warnings,
  }
}

const fetchRemoteFsIndex = async (host: {
  id: string
  name: string
  host: string
  port: number
}): Promise<GlobalFsIndexHost> => {
  const base: HostBase = {
    id: host.id,
    name: host.name,
    isLocal: false,
    hostAddress: `${host.host}:${host.port}`,
  }

  const [statusRes, settingsRes, mountsRes] = await Promise.allSettled([
    fetchJsonWithTimeout<FsIndexStatus>(
      buildProxyTargetUrl(host.host, host.port, ApiPath.fsIndexStatus)
    ),
    fetchJsonWithTimeout<FsIndexSettings>(
      buildProxyTargetUrl(host.host, host.port, ApiPath.fsIndexSettings)
    ),
    fetchJsonWithTimeout<FsIndexMountsResponse>(
      buildProxyTargetUrl(host.host, host.port, ApiPath.fsIndexMounts)
    ),
  ])

  const warnings: string[] = []
  let networkFailures = 0
  let firstError: string | null = null

  const unpack = <T>(
    label: string,
    result: PromiseSettledResult<{ status: number; data: T | null }>
  ): T | null => {
    if (result.status === "fulfilled") {
      if (result.value.data !== null) return result.value.data
      const msg =
        result.value.status === 404
          ? `${label}接口不存在（可能版本较旧）`
          : `${label}返回 HTTP ${result.value.status}`
      warnings.push(msg)
      firstError = firstError ?? msg
      return null
    }
    if (isNetworkFailure(result.reason)) {
      networkFailures += 1
    }
    const msg = `${label}失败：${formatError(result.reason)}`
    warnings.push(msg)
    firstError = firstError ?? formatError(result.reason)
    return null
  }

  const status = unpack("索引状态", statusRes)
  const settings = unpack("索引规则", settingsRes)
  const mounts = unpack("挂载点", mountsRes)

  const allFailed = !status && !settings && !mounts
  const unreachable = allFailed && networkFailures === 3

  return {
    ...base,
    reachable: !unreachable,
    error: allFailed ? (firstError ?? "无法读取索引信息") : null,
    status,
    settings,
    mounts,
    warnings: allFailed ? [] : warnings,
  }
}

export const collectGlobalFsIndex = async (
  hostStore: HostStore,
  injectedLocalClient?: ReturnType<typeof getFsIndexClient>
): Promise<GlobalFsIndexResponse> => {
  const local = hostStore.getLocalSettings()
  const remotes = hostStore.listRemoteHosts().filter((item) => item.enabled)
  const localBase: HostBase = {
    id: LOCAL_HOST_ID,
    name: local.displayName,
    isLocal: true,
    hostAddress: null,
  }

  const [localRes, ...remoteRes] = await Promise.allSettled([
    collectLocalFsIndex(localBase, injectedLocalClient),
    ...remotes.map((host) => fetchRemoteFsIndex(host)),
  ])

  const hosts: GlobalFsIndexHost[] = [
    localRes.status === "fulfilled"
      ? localRes.value
      : {
          ...localBase,
          reachable: true,
          error: formatError(localRes.reason),
          status: null,
          settings: null,
          mounts: null,
          warnings: [],
        },
  ]

  for (const [index, result] of remoteRes.entries()) {
    const remote = remotes[index]
    if (!remote) continue
    if (result.status === "fulfilled") {
      hosts.push(result.value)
    } else {
      hosts.push({
        id: remote.id,
        name: remote.name,
        isLocal: false,
        hostAddress: `${remote.host}:${remote.port}`,
        reachable: false,
        error: formatError(result.reason),
        status: null,
        settings: null,
        mounts: null,
        warnings: [],
      })
    }
  }

  return {
    sampledAt: Date.now(),
    hosts: hostStore.sortWithLocal(hosts, local, remotes),
  }
}
