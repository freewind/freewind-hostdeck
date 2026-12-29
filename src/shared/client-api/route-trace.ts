import type {
  ProbeRouteTraceExitBody,
  ProbeRouteTraceExitResponse,
  RouteTraceHistoryResponse,
  RouteTraceOverview,
  RouteTraceResult,
  RouteTraceRunBody,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const routeTraceApi = createDomainClient<"routeTrace">()

const clientFor = (hostId?: string) =>
  hostId ? createDomainClient<"routeTrace">(hostId) : routeTraceApi

export const fetchRouteTraceOverview = async (options?: {
  hostId?: string
  signal?: AbortSignal
}): Promise<RouteTraceOverview> =>
  unwrapResponse(
    await clientFor(options?.hostId).api["route-trace"].overview.$get(
      undefined,
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const runRouteTrace = async (
  body: RouteTraceRunBody,
  options?: { hostId?: string; signal?: AbortSignal }
): Promise<RouteTraceResult> =>
  unwrapResponse(
    await clientFor(options?.hostId).api["route-trace"].run.$post(
      { json: body },
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const probeRouteTraceExit = async (
  body: ProbeRouteTraceExitBody = { refresh: true },
  options?: { hostId?: string }
): Promise<ProbeRouteTraceExitResponse> =>
  unwrapResponse(
    await clientFor(options?.hostId).api["route-trace"].exit.$post({
      json: body,
    })
  )

export const fetchRouteTraceHistory = async (options?: {
  hostId?: string
  signal?: AbortSignal
}): Promise<RouteTraceHistoryResponse> =>
  unwrapResponse(
    await clientFor(options?.hostId).api["route-trace"].history.$get(
      undefined,
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const clearRouteTraceHistory = async (options?: {
  hostId?: string
}): Promise<{ message: string }> =>
  unwrapResponse(
    await clientFor(options?.hostId).api["route-trace"].history.$delete()
  )
