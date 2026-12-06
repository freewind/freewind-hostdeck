import type {
  ActionResponse,
  FlClashConnectionsResponse,
  FlClashGeoip,
  FlClashGeosite,
  FlClashMmdb,
  FlClashMode,
  FlClashProviderFile,
  FlClashProvidersResponse,
  FlClashProxiesResponse,
  FlClashRoutingResponse,
  FlClashRuleSet,
  FlClashRuleSetsResponse,
  FlClashRuntimeConfig,
  FlClashStatus,
  ImportFlClashRuleSetBody,
  ImportFlClashRuleSetResponse,
  TestFlClashProxyDelayBody,
  TestFlClashProxyDelayResponse,
  UpsertFlClashRuleSetBody,
} from "@shared/api-contract"
import { apiClient, unwrap } from "./client"

export const fetchFlClashStatus = async (options?: {
  signal?: AbortSignal
}): Promise<FlClashStatus> =>
  unwrap<FlClashStatus>(
    await apiClient.getFlClashStatus({
      fetchOptions: options?.signal ? { signal: options.signal } : undefined,
    })
  )

export const setFlClashMode = async (
  mode: FlClashMode
): Promise<ActionResponse> =>
  unwrap<ActionResponse>(await apiClient.setFlClashMode({ body: { mode } }))

export const fetchFlClashProxies = async (options?: {
  signal?: AbortSignal
}): Promise<FlClashProxiesResponse> =>
  unwrap<FlClashProxiesResponse>(
    await apiClient.getFlClashProxies({
      fetchOptions: options?.signal ? { signal: options.signal } : undefined,
    })
  )

export const selectFlClashProxy = async (
  group: string,
  member: string
): Promise<ActionResponse> =>
  unwrap<ActionResponse>(
    await apiClient.selectFlClashProxy({ body: { group, member } })
  )

export const testFlClashProxyDelay = async (
  input: TestFlClashProxyDelayBody
): Promise<TestFlClashProxyDelayResponse> =>
  unwrap<TestFlClashProxyDelayResponse>(
    await apiClient.testFlClashProxyDelay({ body: input })
  )

export const fetchFlClashConnections = async (options?: {
  signal?: AbortSignal
}): Promise<FlClashConnectionsResponse> =>
  unwrap<FlClashConnectionsResponse>(
    await apiClient.getFlClashConnections({
      fetchOptions: options?.signal ? { signal: options.signal } : undefined,
    })
  )

export const closeFlClashConnection = async (
  id: string
): Promise<ActionResponse> =>
  unwrap<ActionResponse>(
    await apiClient.closeFlClashConnection({ params: { id } })
  )

export const closeAllFlClashConnections = async (): Promise<ActionResponse> =>
  unwrap<ActionResponse>(await apiClient.closeAllFlClashConnections())

export const fetchFlClashProviders = async (options?: {
  signal?: AbortSignal
}): Promise<FlClashProvidersResponse> =>
  unwrap<FlClashProvidersResponse>(
    await apiClient.getFlClashProviders({
      fetchOptions: options?.signal ? { signal: options.signal } : undefined,
    })
  )

export const fetchFlClashProviderFile = async (
  id: string,
  options?: { signal?: AbortSignal }
): Promise<FlClashProviderFile> =>
  unwrap<FlClashProviderFile>(
    await apiClient.getFlClashProviderFile({
      query: { id },
      fetchOptions: options?.signal ? { signal: options.signal } : undefined,
    })
  )

export const fetchFlClashRouting = async (options?: {
  signal?: AbortSignal
}): Promise<FlClashRoutingResponse> =>
  unwrap<FlClashRoutingResponse>(
    await apiClient.getFlClashRouting({
      fetchOptions: options?.signal ? { signal: options.signal } : undefined,
    })
  )

export const fetchFlClashRuntimeConfig = async (options?: {
  signal?: AbortSignal
}): Promise<FlClashRuntimeConfig> =>
  unwrap<FlClashRuntimeConfig>(
    await apiClient.getFlClashRuntimeConfig({
      fetchOptions: options?.signal ? { signal: options.signal } : undefined,
    })
  )

export const fetchFlClashRuleSets = async (options?: {
  signal?: AbortSignal
}): Promise<FlClashRuleSetsResponse> =>
  unwrap<FlClashRuleSetsResponse>(
    await apiClient.getFlClashRuleSets({
      fetchOptions: options?.signal ? { signal: options.signal } : undefined,
    })
  )

export const upsertFlClashRuleSet = async (
  slug: string,
  body: UpsertFlClashRuleSetBody
): Promise<FlClashRuleSet> =>
  unwrap<FlClashRuleSet>(
    await apiClient.upsertFlClashRuleSet({ params: { slug }, body })
  )

export const deleteFlClashRuleSet = async (
  slug: string
): Promise<ActionResponse> =>
  unwrap<ActionResponse>(
    await apiClient.deleteFlClashRuleSet({ params: { slug } })
  )

export const importFlClashRuleSet = async (
  body: ImportFlClashRuleSetBody
): Promise<ImportFlClashRuleSetResponse> =>
  unwrap<ImportFlClashRuleSetResponse>(
    await apiClient.importFlClashRuleSet({ body })
  )

export const fetchFlClashGeosite = async (options?: {
  signal?: AbortSignal
}): Promise<FlClashGeosite> =>
  unwrap<FlClashGeosite>(
    await apiClient.getFlClashGeosite({
      fetchOptions: options?.signal ? { signal: options.signal } : undefined,
    })
  )

export const fetchFlClashGeoip = async (options?: {
  signal?: AbortSignal
}): Promise<FlClashGeoip> =>
  unwrap<FlClashGeoip>(
    await apiClient.getFlClashGeoip({
      fetchOptions: options?.signal ? { signal: options.signal } : undefined,
    })
  )

export const fetchFlClashGeoipDb = async (options?: {
  signal?: AbortSignal
}): Promise<FlClashMmdb> =>
  unwrap<FlClashMmdb>(
    await apiClient.getFlClashGeoipDb({
      fetchOptions: options?.signal ? { signal: options.signal } : undefined,
    })
  )

export const fetchFlClashAsn = async (options?: {
  signal?: AbortSignal
}): Promise<FlClashMmdb> =>
  unwrap<FlClashMmdb>(
    await apiClient.getFlClashAsn({
      fetchOptions: options?.signal ? { signal: options.signal } : undefined,
    })
  )
