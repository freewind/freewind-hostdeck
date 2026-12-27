import type {
  AddDownloadResourcesBody,
  AddDownloadResourcesResponse,
  CreateDownloadGroupBody,
  DownloadEngineInfo,
  DownloadGroup,
  DownloadOverviewResponse,
  DownloadResource,
  DownloadResourceListQuery,
  DownloadSettings,
  DownloadTask,
  ImportDouyinManifestResponse,
  UpdateDownloadGroupBody,
  UpdateDownloadResourceBody,
  UpdateDownloadSettingsBody,
  UploadTorrentsResponse,
} from "@shared/api-contract/schemas/downloads"
import { ApiPath } from "@shared/api-path"
import {
  assertWriteOnline,
  createDomainClient,
  loggedFetch,
  unwrapResponse,
} from "./client"

const downloadsApi = createDomainClient<"downloads">()

export const fetchDownloadsOverview =
  async (): Promise<DownloadOverviewResponse> =>
    unwrapResponse<DownloadOverviewResponse>(
      await downloadsApi.api.downloads.overview.$get()
    )

export const fetchDownloadEngines = async (): Promise<DownloadEngineInfo[]> => {
  const data = await unwrapResponse<{ engines: DownloadEngineInfo[] }>(
    await downloadsApi.api.downloads.engines.$get()
  )
  return data.engines
}

export const fetchDownloadSettings = async (): Promise<DownloadSettings> =>
  unwrapResponse<DownloadSettings>(
    await downloadsApi.api.downloads.settings.$get()
  )

export const updateDownloadSettings = async (
  body: UpdateDownloadSettingsBody
): Promise<DownloadSettings> =>
  unwrapResponse<DownloadSettings>(
    await downloadsApi.api.downloads.settings.$put({ json: body })
  )

export const fetchDownloadGroups = async (): Promise<DownloadGroup[]> => {
  const data = await unwrapResponse<{ groups: DownloadGroup[] }>(
    await downloadsApi.api.downloads.groups.$get()
  )
  return data.groups
}

export const createDownloadGroup = async (
  body: CreateDownloadGroupBody
): Promise<DownloadGroup> =>
  unwrapResponse<DownloadGroup>(
    await downloadsApi.api.downloads.groups.$post({ json: body })
  )

export const updateDownloadGroup = async (
  id: string,
  body: UpdateDownloadGroupBody
): Promise<DownloadGroup> =>
  unwrapResponse<DownloadGroup>(
    await downloadsApi.api.downloads.groups[":id"].$patch({
      param: { id },
      json: body,
    })
  )

export const deleteDownloadGroup = async (
  id: string
): Promise<{ message: string }> =>
  unwrapResponse<{ message: string }>(
    await downloadsApi.api.downloads.groups[":id"].$delete({
      param: { id },
    })
  )

export const syncDownloadGroup = async (id: string): Promise<DownloadTask> =>
  unwrapResponse<DownloadTask>(
    await downloadsApi.api.downloads.groups[":id"].sync.$post({
      param: { id },
    })
  )

export const fetchDownloadResources = async (
  query: DownloadResourceListQuery = {}
): Promise<{ items: DownloadResource[]; total: number }> => {
  const params: Record<string, string> = {}
  if (query.q?.trim()) params.q = query.q.trim()
  if (query.platform && query.platform !== "all") {
    params.platform = query.platform
  }
  if (query.status && query.status !== "all") params.status = query.status
  if (query.groupId && query.groupId !== "all") params.groupId = query.groupId
  if (query.limit !== undefined) params.limit = String(query.limit)
  if (query.offset !== undefined) params.offset = String(query.offset)
  return unwrapResponse<{ items: DownloadResource[]; total: number }>(
    await downloadsApi.api.downloads.resources.$get({ query: params })
  )
}

export const addDownloadResources = async (
  body: AddDownloadResourcesBody
): Promise<AddDownloadResourcesResponse> =>
  unwrapResponse<AddDownloadResourcesResponse>(
    await downloadsApi.api.downloads.resources.$post({ json: body })
  )

export const uploadDownloadTorrents = async (
  form: FormData
): Promise<UploadTorrentsResponse> => {
  assertWriteOnline()
  const response = await loggedFetch(
    ApiPath.downloadsResourceTorrentUpload,
    {
      method: "POST",
      body: form,
    },
    { skipSlowLog: true, rawPath: ApiPath.downloadsResourceTorrentUpload }
  )
  return unwrapResponse<UploadTorrentsResponse>(response)
}

export const getDownloadTorrentUrl = (id: string): string =>
  ApiPath.downloadsResourceTorrentFile.replace(":id", encodeURIComponent(id))

export const updateDownloadResource = async (
  id: string,
  body: UpdateDownloadResourceBody
): Promise<DownloadResource> =>
  unwrapResponse<DownloadResource>(
    await downloadsApi.api.downloads.resources[":id"].$patch({
      param: { id },
      json: body,
    })
  )

export const deleteDownloadResource = async (
  id: string,
  deleteFile = false
): Promise<{ message: string; deletedFile: boolean }> =>
  unwrapResponse<{ message: string; deletedFile: boolean }>(
    await downloadsApi.api.downloads.resources[":id"].$delete({
      param: { id },
      query: deleteFile ? { deleteFile: "1" } : {},
    })
  )

export const startDownloadResource = async (
  id: string
): Promise<DownloadTask> =>
  unwrapResponse<DownloadTask>(
    await downloadsApi.api.downloads.resources[":id"].download.$post({
      param: { id },
    })
  )

export const importDouyinManifest = async (
  groupId?: string | null
): Promise<ImportDouyinManifestResponse> =>
  unwrapResponse<ImportDouyinManifestResponse>(
    await downloadsApi.api.downloads.douyin["import-manifest"].$post({
      json: { groupId: groupId ?? null },
    })
  )

export const fetchDownloadTasks = async (
  limit = 100
): Promise<DownloadTask[]> => {
  const data = await unwrapResponse<{ tasks: DownloadTask[] }>(
    await downloadsApi.api.downloads.tasks.$get({
      query: { limit: String(limit) },
    })
  )
  return data.tasks
}

export const cancelDownloadTask = async (id: string): Promise<DownloadTask> =>
  unwrapResponse<DownloadTask>(
    await downloadsApi.api.downloads.tasks[":id"].cancel.$post({
      param: { id },
    })
  )

export const clearFinishedDownloadTasks = async (): Promise<{
  message: string
  count: number
}> =>
  unwrapResponse<{ message: string; count: number }>(
    await downloadsApi.api.downloads.tasks.finished.$delete()
  )
