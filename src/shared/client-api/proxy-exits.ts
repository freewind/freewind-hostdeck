import type {
  ApplyProxyExitsResponse,
  ProbeProxyExitsBody,
  ProbeProxyExitsResponse,
  ProxyExit,
  ProxyExitsOverview,
  UpsertProxyExitBody,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const proxyExitsApi = createDomainClient<"proxyExits">()

export const fetchProxyExits = async (options?: {
  hostId?: string
  signal?: AbortSignal
}): Promise<ProxyExitsOverview> => {
  const client = options?.hostId
    ? createDomainClient<"proxyExits">(options.hostId)
    : proxyExitsApi
  return unwrapResponse(
    await client.api["proxy-exits"].$get(
      undefined,
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )
}

export const upsertProxyExit = async (
  body: UpsertProxyExitBody,
  options?: { hostId?: string }
): Promise<ProxyExit> => {
  const client = options?.hostId
    ? createDomainClient<"proxyExits">(options.hostId)
    : proxyExitsApi
  return unwrapResponse(await client.api["proxy-exits"].$post({ json: body }))
}

export const deleteProxyExit = async (
  id: string,
  options?: { hostId?: string }
): Promise<{ message: string }> => {
  const client = options?.hostId
    ? createDomainClient<"proxyExits">(options.hostId)
    : proxyExitsApi
  return unwrapResponse(
    await client.api["proxy-exits"][":id"].$delete({ param: { id } })
  )
}

export const probeProxyExits = async (
  body: ProbeProxyExitsBody,
  options?: { hostId?: string }
): Promise<ProbeProxyExitsResponse> => {
  const client = options?.hostId
    ? createDomainClient<"proxyExits">(options.hostId)
    : proxyExitsApi
  return unwrapResponse(
    await client.api["proxy-exits"].probe.$post({ json: body })
  )
}

export const applyProxyExits = async (options?: {
  hostId?: string
}): Promise<ApplyProxyExitsResponse> => {
  const client = options?.hostId
    ? createDomainClient<"proxyExits">(options.hostId)
    : proxyExitsApi
  return unwrapResponse(await client.api["proxy-exits"].apply.$post())
}
