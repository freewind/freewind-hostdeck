import type {
  ActionResponse,
  CreateHostBody,
  HostsDiscoverResponse,
  HostsOverviewResponse,
  HostTestResult,
  LocalHostInfo,
  RemoteHostSummary,
  TestHostBody,
  UpdateHostBody,
  UpdateLocalHostBody,
} from "@shared/api-contract"
import { apiClient, unwrap } from "./client"

export const fetchHosts = async (options?: {
  signal?: AbortSignal
}): Promise<HostsOverviewResponse> =>
  unwrap<HostsOverviewResponse>(
    await apiClient.listHosts({
      fetchOptions: options?.signal ? { signal: options.signal } : undefined,
    })
  )

export const updateLocalHostSettings = async (
  body: UpdateLocalHostBody
): Promise<LocalHostInfo> =>
  unwrap<LocalHostInfo>(await apiClient.updateLocalHost({ body }))

export const discoverLanHosts = async (): Promise<HostsDiscoverResponse> =>
  unwrap<HostsDiscoverResponse>(await apiClient.discoverHosts())

export const createRemoteHost = async (
  body: CreateHostBody
): Promise<RemoteHostSummary> =>
  unwrap<RemoteHostSummary>(await apiClient.createHost({ body }))

export const updateRemoteHost = async (
  hostId: string,
  body: UpdateHostBody
): Promise<RemoteHostSummary> =>
  unwrap<RemoteHostSummary>(
    await apiClient.updateHost({ params: { hostId }, body })
  )

export const deleteRemoteHost = async (
  hostId: string
): Promise<ActionResponse> =>
  unwrap<ActionResponse>(await apiClient.deleteHost({ params: { hostId } }))

export const testRemoteHostConnection = async (
  body: TestHostBody
): Promise<HostTestResult> =>
  unwrap<HostTestResult>(await apiClient.testHostConnection({ body }))
