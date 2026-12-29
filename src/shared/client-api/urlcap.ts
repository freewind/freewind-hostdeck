import type {
  ActionResponse,
  UpdateUrlcapConfigBody,
  UrlcapCertFormat,
  UrlcapClearUrlsBody,
  UrlcapClearUrlsResponse,
  UrlcapConfig,
  UrlcapDownloadsListResponse,
  UrlcapDownloadUrlBody,
  UrlcapDownloadUrlResponse,
  UrlcapExportFormat,
  UrlcapStatsQuery,
  UrlcapStatsResponse,
  UrlcapStatus,
  UrlcapUpdateConfigResponse,
  UrlcapUrlDetail,
  UrlcapUrlsQuery,
  UrlcapUrlsResponse,
} from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import { createDomainClient, unwrapResponse } from "./client"
import { resolveTargetApiPath } from "./host-target"

const urlcapApi = createDomainClient<"urlcap">()

export const fetchUrlcapStatus = async (): Promise<UrlcapStatus> =>
  unwrapResponse<UrlcapStatus>(await urlcapApi.api.urlcap.status.$get())

export const fetchUrlcapConfig = async (): Promise<UrlcapConfig> =>
  unwrapResponse<UrlcapConfig>(await urlcapApi.api.urlcap.config.$get())

export const updateUrlcapConfig = async (
  body: UpdateUrlcapConfigBody
): Promise<UrlcapUpdateConfigResponse> =>
  unwrapResponse<UrlcapUpdateConfigResponse>(
    await urlcapApi.api.urlcap.config.$put({ json: body })
  )

export const fetchUrlcapStats = async (
  query: UrlcapStatsQuery = {}
): Promise<UrlcapStatsResponse> =>
  unwrapResponse<UrlcapStatsResponse>(
    await urlcapApi.api.urlcap.stats.$get({ query })
  )

export const fetchUrlcapUrls = async (
  query: UrlcapUrlsQuery = {}
): Promise<UrlcapUrlsResponse> =>
  unwrapResponse<UrlcapUrlsResponse>(
    await urlcapApi.api.urlcap.urls.$get({ query })
  )

export const fetchUrlcapUrlDetail = async (
  id: number
): Promise<UrlcapUrlDetail> =>
  unwrapResponse<UrlcapUrlDetail>(
    await urlcapApi.api.urlcap.urls[":id"].$get({
      param: { id: String(id) },
    })
  )

export const clearUrlcapUrls = async (
  body: UrlcapClearUrlsBody = {}
): Promise<UrlcapClearUrlsResponse> =>
  unwrapResponse<UrlcapClearUrlsResponse>(
    await urlcapApi.api.urlcap.urls.clear.$post({ json: body })
  )

export const downloadUrlcapUrl = async (
  body: UrlcapDownloadUrlBody
): Promise<UrlcapDownloadUrlResponse> =>
  unwrapResponse<UrlcapDownloadUrlResponse>(
    await urlcapApi.api.urlcap.urls.download.$post({ json: body })
  )

export const fetchUrlcapDownloads =
  async (): Promise<UrlcapDownloadsListResponse> =>
    unwrapResponse<UrlcapDownloadsListResponse>(
      await urlcapApi.api.urlcap.downloads.$get()
    )

export const deleteUrlcapDownload = async (
  filePath: string
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await urlcapApi.api.urlcap.downloads.$delete({ query: { path: filePath } })
  )

export const getUrlcapCertDownloadUrl = (format: UrlcapCertFormat): string =>
  resolveTargetApiPath(`${ApiPath.urlcapCert}?format=${format}`)

export const getUrlcapFileDownloadUrl = (filePath: string): string => {
  const query = new URLSearchParams({ path: filePath }).toString()
  return resolveTargetApiPath(`${ApiPath.urlcapDownloadFile}?${query}`)
}

export const getUrlcapExportUrl = (
  format: UrlcapExportFormat,
  query: UrlcapUrlsQuery = {}
): string => {
  const params = new URLSearchParams({ format })
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== "") {
      params.set(key, value)
    }
  }
  return resolveTargetApiPath(
    `${ApiPath.urlcapUrlsExport}?${params.toString()}`
  )
}
