import type {
  ApplyProxyLinesResponse,
  CheckProxyLinesBody,
  CheckProxyLinesResponse,
  ProbeProxyLinesBody,
  ProbeProxyLinesResponse,
  ProxyLine,
  ProxyLinesOverview,
  UpsertProxyLineBody,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const proxyLinesApi = createDomainClient<"proxyLines">()

export const fetchProxyLines = async (options?: {
  hostId?: string
  signal?: AbortSignal
}): Promise<ProxyLinesOverview> => {
  const client = options?.hostId
    ? createDomainClient<"proxyLines">(options.hostId)
    : proxyLinesApi
  return unwrapResponse(
    await client.api["proxy-lines"].$get(
      undefined,
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )
}

export const upsertProxyLine = async (
  body: UpsertProxyLineBody,
  options?: { hostId?: string }
): Promise<ProxyLine> => {
  const client = options?.hostId
    ? createDomainClient<"proxyLines">(options.hostId)
    : proxyLinesApi
  return unwrapResponse(await client.api["proxy-lines"].$post({ json: body }))
}

export const deleteProxyLine = async (
  id: string,
  options?: { hostId?: string }
): Promise<{ message: string }> => {
  const client = options?.hostId
    ? createDomainClient<"proxyLines">(options.hostId)
    : proxyLinesApi
  return unwrapResponse(
    await client.api["proxy-lines"][":id"].$delete({ param: { id } })
  )
}

export const probeProxyLines = async (
  body: ProbeProxyLinesBody,
  options?: { hostId?: string }
): Promise<ProbeProxyLinesResponse> => {
  const client = options?.hostId
    ? createDomainClient<"proxyLines">(options.hostId)
    : proxyLinesApi
  return unwrapResponse(
    await client.api["proxy-lines"].probe.$post({ json: body })
  )
}

export const checkProxyLines = async (
  body: CheckProxyLinesBody,
  options?: { hostId?: string }
): Promise<CheckProxyLinesResponse> => {
  const client = options?.hostId
    ? createDomainClient<"proxyLines">(options.hostId)
    : proxyLinesApi
  return unwrapResponse(
    await client.api["proxy-lines"].check.$post({ json: body })
  )
}

export const applyProxyLines = async (options?: {
  hostId?: string
}): Promise<ApplyProxyLinesResponse> => {
  const client = options?.hostId
    ? createDomainClient<"proxyLines">(options.hostId)
    : proxyLinesApi
  return unwrapResponse(await client.api["proxy-lines"].apply.$post())
}
