import type {
  ActionResponse,
  MediaExportConnectBody,
  MediaExportConnectResponse,
  MediaExportCreateEgoProfileBody,
  MediaExportCreateEgoProfileResponse,
  MediaExportDeleteSodaPlaylistsBody,
  MediaExportDeleteSodaPlaylistsResponse,
  MediaExportDouyinAddLinksBody,
  MediaExportDouyinAddLinksResponse,
  MediaExportDouyinBrowserCheckResponse,
  MediaExportDouyinBrowserOpenResponse,
  MediaExportDouyinBrowserStatus,
  MediaExportDouyinExportBody,
  MediaExportDouyinItemsQuery,
  MediaExportDouyinItemsResponse,
  MediaExportDouyinScanBody,
  MediaExportJob,
  MediaExportJobsResponse,
  MediaExportSettings,
  MediaExportSodaExportBody,
  MediaExportSodaPlaylistsResponse,
  MediaExportSodaScanBody,
  MediaExportSodaTracksQuery,
  MediaExportSodaTracksResponse,
  MediaExportStatus,
  MediaExportSyncLocalResponse,
  UpdateMediaExportSettingsBody,
} from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import { createDomainClient, unwrapResponse } from "./client"
import { resolveTargetApiPath } from "./host-target"

const mediaExportApi = createDomainClient<"mediaExport">()

export const fetchMediaExportStatus = async (): Promise<MediaExportStatus> =>
  unwrapResponse<MediaExportStatus>(
    await mediaExportApi.api["media-export"].status.$get()
  )

export const connectMediaExportDevice = async (
  body: MediaExportConnectBody
): Promise<MediaExportConnectResponse> =>
  unwrapResponse<MediaExportConnectResponse>(
    await mediaExportApi.api["media-export"].devices.connect.$post({
      json: body,
    })
  )

export const updateMediaExportSettings = async (
  body: UpdateMediaExportSettingsBody
): Promise<MediaExportSettings> =>
  unwrapResponse<MediaExportSettings>(
    await mediaExportApi.api["media-export"].settings.$put({ json: body })
  )

export const syncMediaExportLocal =
  async (): Promise<MediaExportSyncLocalResponse> =>
    unwrapResponse<MediaExportSyncLocalResponse>(
      await mediaExportApi.api["media-export"]["sync-local"].$post()
    )

export const fetchMediaExportSodaPlaylists =
  async (): Promise<MediaExportSodaPlaylistsResponse> =>
    unwrapResponse<MediaExportSodaPlaylistsResponse>(
      await mediaExportApi.api["media-export"].soda.playlists.$get()
    )

export const deleteMediaExportSodaPlaylists = async (
  body: MediaExportDeleteSodaPlaylistsBody
): Promise<MediaExportDeleteSodaPlaylistsResponse> =>
  unwrapResponse<MediaExportDeleteSodaPlaylistsResponse>(
    await mediaExportApi.api["media-export"].soda.playlists.delete.$post({
      json: body,
    })
  )

export const fetchMediaExportSodaTracks = async (
  query: MediaExportSodaTracksQuery = {}
): Promise<MediaExportSodaTracksResponse> =>
  unwrapResponse<MediaExportSodaTracksResponse>(
    await mediaExportApi.api["media-export"].soda.tracks.$get({ query })
  )

export const scanMediaExportSoda = async (
  body: MediaExportSodaScanBody = {}
): Promise<MediaExportJob> =>
  unwrapResponse<MediaExportJob>(
    await mediaExportApi.api["media-export"].soda.scan.$post({ json: body })
  )

export const exportMediaExportSoda = async (
  body: MediaExportSodaExportBody
): Promise<MediaExportJob> =>
  unwrapResponse<MediaExportJob>(
    await mediaExportApi.api["media-export"].soda.export.$post({ json: body })
  )

export const fetchDouyinBrowserStatus =
  async (): Promise<MediaExportDouyinBrowserStatus> =>
    unwrapResponse<MediaExportDouyinBrowserStatus>(
      await mediaExportApi.api["media-export"].douyin.browser.$get()
    )

export const createDouyinEgoProfile = async (
  body: MediaExportCreateEgoProfileBody
): Promise<MediaExportCreateEgoProfileResponse> =>
  unwrapResponse<MediaExportCreateEgoProfileResponse>(
    await mediaExportApi.api["media-export"].douyin.browser.profiles.$post({
      json: body,
    })
  )

export const openDouyinBrowser =
  async (): Promise<MediaExportDouyinBrowserOpenResponse> =>
    unwrapResponse<MediaExportDouyinBrowserOpenResponse>(
      await mediaExportApi.api["media-export"].douyin.browser.open.$post()
    )

export const checkDouyinBrowser =
  async (): Promise<MediaExportDouyinBrowserCheckResponse> =>
    unwrapResponse<MediaExportDouyinBrowserCheckResponse>(
      await mediaExportApi.api["media-export"].douyin.browser.check.$post()
    )

export const fetchMediaExportDouyinItems = async (
  query: MediaExportDouyinItemsQuery = {}
): Promise<MediaExportDouyinItemsResponse> =>
  unwrapResponse<MediaExportDouyinItemsResponse>(
    await mediaExportApi.api["media-export"].douyin.items.$get({ query })
  )

export const scanMediaExportDouyin = async (
  body: MediaExportDouyinScanBody
): Promise<MediaExportJob> =>
  unwrapResponse<MediaExportJob>(
    await mediaExportApi.api["media-export"].douyin.scan.$post({ json: body })
  )

export const addMediaExportDouyinLinks = async (
  body: MediaExportDouyinAddLinksBody
): Promise<MediaExportDouyinAddLinksResponse> =>
  unwrapResponse<MediaExportDouyinAddLinksResponse>(
    await mediaExportApi.api["media-export"].douyin["add-links"].$post({
      json: body,
    })
  )

export const exportMediaExportDouyin = async (
  body: MediaExportDouyinExportBody
): Promise<MediaExportJob> =>
  unwrapResponse<MediaExportJob>(
    await mediaExportApi.api["media-export"].douyin.export.$post({ json: body })
  )

export const deleteMediaExportDouyinItem = async (
  awemeId: string,
  deleteFile = false
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await mediaExportApi.api["media-export"].douyin.items[":awemeId"].$delete({
      param: { awemeId },
      query: { deleteFile: deleteFile ? "1" : "0" },
    })
  )

export const fetchMediaExportJobs =
  async (): Promise<MediaExportJobsResponse> =>
    unwrapResponse<MediaExportJobsResponse>(
      await mediaExportApi.api["media-export"].jobs.$get()
    )

export const cancelMediaExportJob = async (
  id: string
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await mediaExportApi.api["media-export"].jobs[":id"].cancel.$post({
      param: { id },
    })
  )

export const getMediaExportFileUrl = (filePath: string): string => {
  const query = new URLSearchParams({ path: filePath }).toString()
  return resolveTargetApiPath(`${ApiPath.mediaExportFile}?${query}`)
}

export const getMediaExportJobScreenshotUrl = (jobId: string): string =>
  resolveTargetApiPath(
    ApiPath.mediaExportJobScreenshot.replace(":id", encodeURIComponent(jobId))
  )
