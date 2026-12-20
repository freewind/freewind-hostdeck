import type {
  ActionResponse,
  FlClashBuilderImportResponse,
  FlClashBuilderOverview,
  FlClashConnectionsResponse,
  FlClashGeoip,
  FlClashGeosite,
  FlClashLanSubscription,
  FlClashMmdb,
  FlClashMode,
  FlClashProfile,
  FlClashProfileApplyResponse,
  FlClashProfilePreview,
  FlClashProviderFile,
  FlClashProvidersResponse,
  FlClashProxiesResponse,
  FlClashProxyGroup,
  FlClashRoutingResponse,
  FlClashRuleSet,
  FlClashRuleSetsResponse,
  FlClashRuntimeConfig,
  FlClashStatus,
  FlClashSubscription,
  ImportFlClashRuleSetBody,
  ImportFlClashRuleSetResponse,
  TestFlClashProxyDelayBody,
  TestFlClashProxyDelayResponse,
  UpdateFlClashLanSubscriptionBody,
  UpdateFlClashProvidersBody,
  UpdateFlClashProvidersResponse,
  UpsertFlClashProfileBody,
  UpsertFlClashProxyGroupBody,
  UpsertFlClashRuleSetBody,
  UpsertFlClashSubscriptionBody,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const flclashApi = createDomainClient<"flclash">()

export const fetchFlClashStatus = async (options?: {
  signal?: AbortSignal
}): Promise<FlClashStatus> =>
  unwrapResponse<FlClashStatus>(
    await flclashApi.api.flclash.status.$get(
      undefined,
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const restartFlClash = async (): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(await flclashApi.api.flclash.restart.$post())

export const setFlClashMode = async (
  mode: FlClashMode
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await flclashApi.api.flclash.mode.$patch({ json: { mode } })
  )

export const fetchFlClashProxies = async (options?: {
  signal?: AbortSignal
}): Promise<FlClashProxiesResponse> =>
  unwrapResponse<FlClashProxiesResponse>(
    await flclashApi.api.flclash.proxies.$get(
      undefined,
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const selectFlClashProxy = async (
  group: string,
  member: string
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await flclashApi.api.flclash.proxies.select.$put({
      json: { group, member },
    })
  )

export const unpinFlClashProxy = async (
  group: string
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await flclashApi.api.flclash.proxies.unpin.$post({
      json: { group },
    })
  )

export const testFlClashProxyDelay = async (
  input: TestFlClashProxyDelayBody
): Promise<TestFlClashProxyDelayResponse> =>
  unwrapResponse<TestFlClashProxyDelayResponse>(
    await flclashApi.api.flclash.proxies.delay.$post({ json: input })
  )

export const fetchFlClashConnections = async (options?: {
  signal?: AbortSignal
}): Promise<FlClashConnectionsResponse> =>
  unwrapResponse<FlClashConnectionsResponse>(
    await flclashApi.api.flclash.connections.$get(
      undefined,
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const closeFlClashConnection = async (
  id: string
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await flclashApi.api.flclash.connections[":id"].$delete({ param: { id } })
  )

export const closeAllFlClashConnections = async (): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await flclashApi.api.flclash.connections.$delete()
  )

export const fetchFlClashProviders = async (options?: {
  signal?: AbortSignal
}): Promise<FlClashProvidersResponse> =>
  unwrapResponse<FlClashProvidersResponse>(
    await flclashApi.api.flclash.providers.$get(
      undefined,
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const updateFlClashProviders = async (
  body: UpdateFlClashProvidersBody
): Promise<UpdateFlClashProvidersResponse> =>
  unwrapResponse<UpdateFlClashProvidersResponse>(
    await flclashApi.api.flclash.providers.update.$post({ json: body })
  )

export const fetchFlClashProviderFile = async (
  id: string,
  options?: { signal?: AbortSignal }
): Promise<FlClashProviderFile> =>
  unwrapResponse<FlClashProviderFile>(
    await flclashApi.api.flclash.providers.file.$get(
      { query: { id } },
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const fetchFlClashRouting = async (options?: {
  signal?: AbortSignal
}): Promise<FlClashRoutingResponse> =>
  unwrapResponse<FlClashRoutingResponse>(
    await flclashApi.api.flclash.routing.$get(
      undefined,
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const fetchFlClashRuntimeConfig = async (options?: {
  signal?: AbortSignal
}): Promise<FlClashRuntimeConfig> =>
  unwrapResponse<FlClashRuntimeConfig>(
    await flclashApi.api.flclash["runtime-config"].$get(
      undefined,
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const fetchFlClashRuleSets = async (options?: {
  signal?: AbortSignal
}): Promise<FlClashRuleSetsResponse> =>
  unwrapResponse<FlClashRuleSetsResponse>(
    await flclashApi.api.flclash["rule-sets"].$get(
      undefined,
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const upsertFlClashRuleSet = async (
  slug: string,
  body: UpsertFlClashRuleSetBody
): Promise<FlClashRuleSet> =>
  unwrapResponse<FlClashRuleSet>(
    await flclashApi.api.flclash["rule-sets"][":slug"].$put({
      param: { slug },
      json: body,
    })
  )

export const deleteFlClashRuleSet = async (
  slug: string
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await flclashApi.api.flclash["rule-sets"][":slug"].$delete({
      param: { slug },
    })
  )

export const importFlClashRuleSet = async (
  body: ImportFlClashRuleSetBody
): Promise<ImportFlClashRuleSetResponse> =>
  unwrapResponse<ImportFlClashRuleSetResponse>(
    await flclashApi.api.flclash["rule-sets"].import.$post({ json: body })
  )

export const fetchFlClashGeosite = async (options?: {
  signal?: AbortSignal
}): Promise<FlClashGeosite> =>
  unwrapResponse<FlClashGeosite>(
    await flclashApi.api.flclash.geosite.$get(
      undefined,
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const fetchFlClashGeoip = async (options?: {
  signal?: AbortSignal
}): Promise<FlClashGeoip> =>
  unwrapResponse<FlClashGeoip>(
    await flclashApi.api.flclash.geoip.$get(
      undefined,
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const fetchFlClashGeoipDb = async (options?: {
  signal?: AbortSignal
}): Promise<FlClashMmdb> =>
  unwrapResponse<FlClashMmdb>(
    await flclashApi.api.flclash["geoip-db"].$get(
      undefined,
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const fetchFlClashAsn = async (options?: {
  signal?: AbortSignal
}): Promise<FlClashMmdb> =>
  unwrapResponse<FlClashMmdb>(
    await flclashApi.api.flclash.asn.$get(
      undefined,
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const fetchFlClashLanSubscription = async (options?: {
  signal?: AbortSignal
}): Promise<FlClashLanSubscription> =>
  unwrapResponse<FlClashLanSubscription>(
    await flclashApi.api.flclash["lan-subscription"].$get(
      undefined,
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const updateFlClashLanSubscription = async (
  body: UpdateFlClashLanSubscriptionBody
): Promise<FlClashLanSubscription> =>
  unwrapResponse<FlClashLanSubscription>(
    await flclashApi.api.flclash["lan-subscription"].$post({ json: body })
  )

export const fetchFlClashBuilder = async (options?: {
  signal?: AbortSignal
}): Promise<FlClashBuilderOverview> =>
  unwrapResponse<FlClashBuilderOverview>(
    await flclashApi.api.flclash.builder.$get(
      undefined,
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const importFlClashBuilderRuntime =
  async (): Promise<FlClashBuilderImportResponse> =>
    unwrapResponse<FlClashBuilderImportResponse>(
      await flclashApi.api.flclash.builder["import-runtime"].$post()
    )

export const upsertFlClashSubscription = async (
  body: UpsertFlClashSubscriptionBody
): Promise<FlClashSubscription> =>
  unwrapResponse<FlClashSubscription>(
    await flclashApi.api.flclash.subscriptions.$put({ json: body })
  )

export const deleteFlClashSubscription = async (
  id: string
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await flclashApi.api.flclash.subscriptions.$delete({ query: { id } })
  )

export const upsertFlClashProxyGroup = async (
  body: UpsertFlClashProxyGroupBody
): Promise<FlClashProxyGroup> =>
  unwrapResponse<FlClashProxyGroup>(
    await flclashApi.api.flclash["proxy-groups"].$put({ json: body })
  )

export const deleteFlClashProxyGroup = async (
  name: string
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await flclashApi.api.flclash["proxy-groups"].$delete({ query: { name } })
  )

export const upsertFlClashProfile = async (
  id: string,
  body: UpsertFlClashProfileBody
): Promise<FlClashProfile> =>
  unwrapResponse<FlClashProfile>(
    await flclashApi.api.flclash.profiles[":id"].$put({
      param: { id },
      json: body,
    })
  )

export const deleteFlClashProfile = async (
  id: string
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await flclashApi.api.flclash.profiles[":id"].$delete({ param: { id } })
  )

export const previewFlClashProfile = async (
  id: string
): Promise<FlClashProfilePreview> =>
  unwrapResponse<FlClashProfilePreview>(
    await flclashApi.api.flclash.profiles[":id"].preview.$post({
      param: { id },
    })
  )

export const applyFlClashProfile = async (
  id: string
): Promise<FlClashProfileApplyResponse> =>
  unwrapResponse<FlClashProfileApplyResponse>(
    await flclashApi.api.flclash.profiles[":id"].apply.$post({
      param: { id },
    })
  )
