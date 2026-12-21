import type {
  MihomoErrorOverview,
  MihomoErrorRecentResponse,
  MihomoTrafficFiltersResponse,
  MihomoTrafficHealth,
  MihomoTrafficOverview,
  MihomoTrafficRecordsResponse,
  MihomoTrafficSettings,
  MihomoTrafficStatus,
  MihomoTrafficTargetDetailResponse,
  MihomoTrafficTargetsResponse,
  PurgeMihomoTrafficBody,
  PurgeMihomoTrafficResponse,
  UpdateMihomoTrafficSettingsBody,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const mihomoTrafficApi = createDomainClient<"mihomoTraffic">()

export type MihomoTrafficQueryParams = {
  from?: string
  to?: string
  sourceIp?: string
  target?: string
  rule?: string
  provider?: string[]
  chain?: string[]
  q?: string
  sort?: string
  limit?: string
  offset?: string
}

const cleanQuery = (params: MihomoTrafficQueryParams) =>
  Object.fromEntries(
    Object.entries(params).filter(([, value]) => {
      if (value === undefined || value === "") return false
      if (Array.isArray(value)) return value.length > 0
      return true
    })
  ) as MihomoTrafficQueryParams

export const fetchMihomoTrafficStatus =
  async (): Promise<MihomoTrafficStatus> =>
    unwrapResponse<MihomoTrafficStatus>(
      await mihomoTrafficApi.api["mihomo-traffic"].status.$get()
    )

export const updateMihomoTrafficServiceUrl = async (
  serviceUrl: string
): Promise<MihomoTrafficStatus> =>
  unwrapResponse<MihomoTrafficStatus>(
    await mihomoTrafficApi.api["mihomo-traffic"]["service-url"].$put({
      json: { serviceUrl },
    })
  )

export const fetchMihomoTrafficOverview = async (
  params: MihomoTrafficQueryParams
): Promise<MihomoTrafficOverview> =>
  unwrapResponse<MihomoTrafficOverview>(
    await mihomoTrafficApi.api["mihomo-traffic"].overview.$get({
      query: cleanQuery(params),
    })
  )

export const fetchMihomoTrafficTargets = async (
  params: MihomoTrafficQueryParams
): Promise<MihomoTrafficTargetsResponse> =>
  unwrapResponse<MihomoTrafficTargetsResponse>(
    await mihomoTrafficApi.api["mihomo-traffic"].targets.$get({
      query: cleanQuery(params),
    })
  )

export const fetchMihomoTrafficTargetDetail = async (params: {
  target: string
  from?: string
  to?: string
}): Promise<MihomoTrafficTargetDetailResponse> =>
  unwrapResponse<MihomoTrafficTargetDetailResponse>(
    await mihomoTrafficApi.api["mihomo-traffic"]["target-detail"].$get({
      query: {
        target: params.target,
        ...(params.from ? { from: params.from } : {}),
        ...(params.to ? { to: params.to } : {}),
      },
    })
  )

export const fetchMihomoTrafficRecords = async (
  params: MihomoTrafficQueryParams
): Promise<MihomoTrafficRecordsResponse> =>
  unwrapResponse<MihomoTrafficRecordsResponse>(
    await mihomoTrafficApi.api["mihomo-traffic"].records.$get({
      query: cleanQuery(params),
    })
  )

export const fetchMihomoTrafficFilters = async (params: {
  from?: string
  to?: string
}): Promise<MihomoTrafficFiltersResponse> =>
  unwrapResponse<MihomoTrafficFiltersResponse>(
    await mihomoTrafficApi.api["mihomo-traffic"].filters.$get({
      query: {
        ...(params.from ? { from: params.from } : {}),
        ...(params.to ? { to: params.to } : {}),
      },
    })
  )

export const updateMihomoTrafficSettings = async (
  body: UpdateMihomoTrafficSettingsBody
): Promise<MihomoTrafficSettings> =>
  unwrapResponse<MihomoTrafficSettings>(
    await mihomoTrafficApi.api["mihomo-traffic"].settings.$patch({
      json: body,
    })
  )

export const flushMihomoTraffic = async (): Promise<MihomoTrafficHealth> =>
  unwrapResponse<MihomoTrafficHealth>(
    await mihomoTrafficApi.api["mihomo-traffic"].flush.$post()
  )

export const purgeMihomoTraffic = async (
  body: PurgeMihomoTrafficBody
): Promise<PurgeMihomoTrafficResponse> =>
  unwrapResponse<PurgeMihomoTrafficResponse>(
    await mihomoTrafficApi.api["mihomo-traffic"].purge.$post({
      json: body,
    })
  )

export type MihomoErrorQueryParams = {
  from?: string
  to?: string
  chain?: string
  target?: string
  kind?: string
  limit?: string
  offset?: string
}

export const fetchMihomoErrorsOverview = async (
  params: MihomoErrorQueryParams
): Promise<MihomoErrorOverview> =>
  unwrapResponse<MihomoErrorOverview>(
    await mihomoTrafficApi.api["mihomo-traffic"].errors.overview.$get({
      query: params,
    })
  )

export const fetchMihomoErrorsRecent = async (
  params: MihomoErrorQueryParams
): Promise<MihomoErrorRecentResponse> =>
  unwrapResponse<MihomoErrorRecentResponse>(
    await mihomoTrafficApi.api["mihomo-traffic"].errors.recent.$get({
      query: params,
    })
  )
