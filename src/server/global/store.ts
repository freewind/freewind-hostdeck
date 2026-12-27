import { fetchRemoteJsonWithRelay } from "@server/hosts/relay"
import type { HostStore } from "@server/hosts/store"
import {
  collectLocalStoreStatus,
  fetchStoreCatalogData,
} from "@server/store/installer"
import { getStoreRepository, type StoreRepository } from "@server/store/store"
import type {
  GlobalStoreHost,
  GlobalStoreResponse,
  StoreApp,
  StoreCatalogResponse,
  StoreLocalStatusResponse,
  StoreStorageStatus,
} from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import { buildProxyTargetUrl, LOCAL_HOST_ID } from "@shared/hosts"

const REMOTE_TIMEOUT_MS = 12_000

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

type ProbedHostResult = {
  host: GlobalStoreHost
  apps: StoreApp[]
}

const probeLocalStoreHost = async (
  hostStore: HostStore,
  storeRepo: StoreRepository
): Promise<ProbedHostResult> => {
  const local = hostStore.getLocalSettings()
  const config = storeRepo.getConfig()
  const baseMode = config.isSource
    ? ("local" as const)
    : config.sourceUrl
      ? ("remote" as const)
      : ("unconfigured" as const)

  const [catalogRes, statusRes] = await Promise.allSettled([
    fetchStoreCatalogData(storeRepo),
    collectLocalStoreStatus(storeRepo),
  ])

  const warnings: string[] = []
  let error: string | null = null
  let catalog: StoreCatalogResponse | null = null
  let localStatus: StoreLocalStatusResponse | null = null

  if (catalogRes.status === "fulfilled") {
    catalog = catalogRes.value
  } else {
    error = formatError(catalogRes.reason)
  }

  if (statusRes.status === "fulfilled") {
    localStatus = statusRes.value
  } else if (!error) {
    warnings.push(`本机版本检查失败：${formatError(statusRes.reason)}`)
  }

  return {
    host: {
      id: LOCAL_HOST_ID,
      name: local.displayName,
      isLocal: true,
      hostAddress: null,
      reachable: true,
      error,
      sourceMode: catalog?.sourceMode ?? baseMode,
      sourceUrl: catalog?.sourceUrl ?? (config.sourceUrl || null),
      config: catalog?.config ?? config,
      storageStatus: catalog?.storageStatus ?? null,
      localStatus,
      warnings,
    },
    apps: catalog?.apps ?? [],
  }
}

const probeRemoteStoreHost = async (
  hostStore: HostStore,
  host: { id: string; name: string; host: string; port: number }
): Promise<ProbedHostResult> => {
  const hostAddress = `${host.host}:${host.port}`
  const base = {
    id: host.id,
    name: host.name,
    isLocal: false,
    hostAddress,
  }
  const catalogUrl = buildProxyTargetUrl(
    host.host,
    host.port,
    ApiPath.storeCatalog
  )
  const statusUrl = buildProxyTargetUrl(
    host.host,
    host.port,
    ApiPath.storeLocalStatus
  )

  const [catalogRes, statusRes] = await Promise.allSettled([
    fetchRemoteJsonWithRelay<StoreCatalogResponse>(
      hostStore,
      catalogUrl,
      REMOTE_TIMEOUT_MS
    ),
    fetchRemoteJsonWithRelay<StoreLocalStatusResponse>(
      hostStore,
      statusUrl,
      REMOTE_TIMEOUT_MS
    ),
  ])

  const warnings: string[] = []
  let reachable = false
  let error: string | null = null
  let catalog: StoreCatalogResponse | null = null
  let localStatus: StoreLocalStatusResponse | null = null

  if (catalogRes.status === "fulfilled") {
    if (catalogRes.value.data !== null) {
      reachable = true
      catalog = catalogRes.value.data
    } else {
      reachable = true
      error =
        catalogRes.value.status === 404
          ? "应用商店接口不存在（可能版本较旧）"
          : `HTTP ${catalogRes.value.status}`
    }
  } else {
    reachable = !isNetworkFailure(catalogRes.reason)
    error = formatError(catalogRes.reason)
  }

  if (statusRes.status === "fulfilled") {
    if (statusRes.value.data !== null) {
      reachable = true
      localStatus = statusRes.value.data
    } else if (reachable && !error && statusRes.value.status !== 404) {
      warnings.push(`版本检查返回 HTTP ${statusRes.value.status}`)
    }
  } else if (reachable && !error) {
    warnings.push(`版本检查失败：${formatError(statusRes.reason)}`)
  }

  return {
    host: {
      ...base,
      reachable,
      error: catalog && localStatus ? null : error,
      sourceMode: catalog?.sourceMode ?? null,
      sourceUrl: catalog?.sourceUrl ?? null,
      config: catalog?.config ?? null,
      storageStatus: catalog?.storageStatus ?? null,
      localStatus,
      warnings,
    },
    apps: catalog?.apps ?? [],
  }
}

export const collectGlobalStore = async (
  hostStore: HostStore,
  storeRepo: StoreRepository = getStoreRepository()
): Promise<GlobalStoreResponse> => {
  const local = hostStore.getLocalSettings()
  const remotes = hostStore.listRemoteHosts().filter((item) => item.enabled)

  const [localRes, ...remoteRes] = await Promise.allSettled([
    probeLocalStoreHost(hostStore, storeRepo),
    ...remotes.map((host) => probeRemoteStoreHost(hostStore, host)),
  ])

  const probed: ProbedHostResult[] = []

  if (localRes.status === "fulfilled") {
    probed.push(localRes.value)
  } else {
    probed.push({
      host: {
        id: LOCAL_HOST_ID,
        name: local.displayName,
        isLocal: true,
        hostAddress: null,
        reachable: true,
        error: formatError(localRes.reason),
        sourceMode: null,
        sourceUrl: null,
        config: null,
        storageStatus: null,
        localStatus: null,
        warnings: [],
      },
      apps: [],
    })
  }

  for (const [index, result] of remoteRes.entries()) {
    const remote = remotes[index]
    if (!remote) continue
    if (result.status === "fulfilled") {
      probed.push(result.value)
    } else {
      probed.push({
        host: {
          id: remote.id,
          name: remote.name,
          isLocal: false,
          hostAddress: `${remote.host}:${remote.port}`,
          reachable: false,
          error: formatError(result.reason),
          sourceMode: null,
          sourceUrl: null,
          config: null,
          storageStatus: null,
          localStatus: null,
          warnings: [],
        },
        apps: [],
      })
    }
  }

  const sortedHosts = hostStore.sortWithLocal(
    probed.map((item) => item.host),
    local,
    remotes
  )
  const appsByHostId = new Map<string, StoreApp[]>()
  for (const item of probed) {
    appsByHostId.set(item.host.id, item.apps)
  }

  const sourceHost =
    sortedHosts.find((host) => host.reachable && host.sourceMode === "local") ??
    null
  let sourceUrl: string | null = null
  let storageStatus: StoreStorageStatus | null = null
  let apps: StoreApp[] = []

  if (sourceHost) {
    storageStatus = sourceHost.storageStatus
    sourceUrl = sourceHost.hostAddress
      ? `http://${sourceHost.hostAddress}`
      : null
    apps = appsByHostId.get(sourceHost.id) ?? []
  }

  if (!sourceUrl) {
    const configured = sortedHosts.find(
      (host) => host.sourceMode === "remote" && host.sourceUrl
    )
    if (configured?.sourceUrl) {
      sourceUrl = configured.sourceUrl
    }
  }

  if (apps.length === 0) {
    for (const host of sortedHosts) {
      const candidate = appsByHostId.get(host.id) ?? []
      if (candidate.length > 0) {
        apps = candidate
        break
      }
    }
  }

  return {
    sampledAt: Date.now(),
    sourceHostId: sourceHost?.id ?? null,
    sourceUrl,
    storageStatus,
    apps,
    hosts: sortedHosts,
  }
}
