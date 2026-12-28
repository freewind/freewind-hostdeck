import type {
  ActionResponse,
  CreateHostBody,
  HostsDiscoverResponse,
  HostsOverviewResponse,
  HostsStatusResponse,
  HostTestResult,
  LocalHostInfo,
  RemoteHostSummary,
  TestHostBody,
  UpdateHostBody,
  UpdateHostOrderBody,
  UpdateHostOrderResponse,
  UpdateLocalHostBody,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const hostsApi = createDomainClient<"hosts">()

export const fetchHosts = async (options?: {
  signal?: AbortSignal
}): Promise<HostsOverviewResponse> =>
  unwrapResponse<HostsOverviewResponse>(
    await hostsApi.api.hosts.$get(
      undefined,
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const fetchHostsStatus = async (options?: {
  signal?: AbortSignal
}): Promise<HostsStatusResponse> =>
  unwrapResponse<HostsStatusResponse>(
    await hostsApi.api.hosts.status.$get(
      undefined,
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const updateLocalHostSettings = async (
  body: UpdateLocalHostBody
): Promise<LocalHostInfo> =>
  unwrapResponse<LocalHostInfo>(
    await hostsApi.api.hosts.local.$patch({ json: body })
  )

export const discoverLanHosts = async (): Promise<HostsDiscoverResponse> =>
  unwrapResponse<HostsDiscoverResponse>(
    await hostsApi.api.hosts.discover.$post()
  )

export const createRemoteHost = async (
  body: CreateHostBody
): Promise<RemoteHostSummary> =>
  unwrapResponse<RemoteHostSummary>(
    await hostsApi.api.hosts.$post({ json: body })
  )

export const updateRemoteHost = async (
  hostId: string,
  body: UpdateHostBody
): Promise<RemoteHostSummary> =>
  unwrapResponse<RemoteHostSummary>(
    await hostsApi.api.hosts[":hostId"].$patch({
      param: { hostId },
      json: body,
    })
  )

export const deleteRemoteHost = async (
  hostId: string
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await hostsApi.api.hosts[":hostId"].$delete({ param: { hostId } })
  )

export const testRemoteHostConnection = async (
  body: TestHostBody
): Promise<HostTestResult> =>
  unwrapResponse<HostTestResult>(
    await hostsApi.api.hosts.test.$post({ json: body })
  )

export const updateHostOrder = async (
  body: UpdateHostOrderBody
): Promise<UpdateHostOrderResponse> =>
  unwrapResponse<UpdateHostOrderResponse>(
    await hostsApi.api.hosts.order.$put({ json: body })
  )
