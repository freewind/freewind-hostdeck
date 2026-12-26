import type {
  GlobalFeaturesResponse,
  GlobalFsIndexResponse,
  GlobalHardwareResponse,
  GlobalNetworkResponse,
  GlobalOverview,
  GlobalPortsResponse,
  GlobalServicesResponse,
  GlobalSpeedtestBody,
  GlobalSpeedtestResult,
  GlobalToolsResponse,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const globalApi = createDomainClient<"global">()

export const fetchGlobalOverview = async (): Promise<GlobalOverview> =>
  unwrapResponse<GlobalOverview>(await globalApi.api.global.overview.$get())

export const fetchGlobalHardware = async (): Promise<GlobalHardwareResponse> =>
  unwrapResponse<GlobalHardwareResponse>(
    await globalApi.api.global.hardware.$get()
  )

export const fetchGlobalPorts = async (): Promise<GlobalPortsResponse> =>
  unwrapResponse<GlobalPortsResponse>(await globalApi.api.global.ports.$get())

export const fetchGlobalServices = async (): Promise<GlobalServicesResponse> =>
  unwrapResponse<GlobalServicesResponse>(
    await globalApi.api.global.services.$get()
  )

export const fetchGlobalNetwork = async (): Promise<GlobalNetworkResponse> =>
  unwrapResponse<GlobalNetworkResponse>(
    await globalApi.api.global.network.$get()
  )

export const fetchGlobalFeatures = async (): Promise<GlobalFeaturesResponse> =>
  unwrapResponse<GlobalFeaturesResponse>(
    await globalApi.api.global.features.$get()
  )

export const fetchGlobalFsIndex = async (): Promise<GlobalFsIndexResponse> =>
  unwrapResponse<GlobalFsIndexResponse>(
    await globalApi.api.global["fs-index"].$get()
  )

export const fetchGlobalTools = async (): Promise<GlobalToolsResponse> =>
  unwrapResponse<GlobalToolsResponse>(await globalApi.api.global.tools.$get())

export const runGlobalSpeedtest = async (
  body: GlobalSpeedtestBody,
  signal?: AbortSignal
): Promise<GlobalSpeedtestResult> =>
  unwrapResponse<GlobalSpeedtestResult>(
    await globalApi.api.global.speedtest.$post(
      { json: body },
      signal ? { init: { signal } } : undefined
    )
  )
