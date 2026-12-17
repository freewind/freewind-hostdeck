import type {
  ActionResponse,
  AddMediaFolderBody,
  ClearMediaThumbsResponse,
  DeleteMediaDirectoryResponse,
  DeleteMediaItemsResponse,
  MediaCapabilitiesResponse,
  MediaDirectoriesQueryInput,
  MediaDirectoriesResponse,
  MediaDiscoverResponse,
  MediaFolder,
  MediaFoldersResponse,
  MediaItem,
  MediaItemDetailResponse,
  MediaItemsBasicInput,
  MediaItemsBasicResponse,
  MediaItemsBatchBody,
  MediaItemsBatchResponse,
  MediaLibraryResponse,
  MediaScanResponse,
  MediaSettingsResponse,
  MediaThumbCacheListResponse,
  MediaThumbPrewarmStatus,
  MediaTrashResponse,
  MediaVideoSamplesBody,
  MediaVideoSamplesResult,
  UpdateMediaSettingsBody,
} from "@shared/api-contract"
import { MediaItemSchema } from "@shared/api-contract/schemas/media"
import { ApiPath } from "@shared/api-path"
import {
  ApiRequestError,
  assertWriteOnline,
  createDomainClient,
  taskRequestHeaders,
  unwrapResponse,
} from "./client"
import { type Execution, runExecution } from "./execution"
import { resolveTargetApiPath } from "./host-target"
import { beginWrite } from "./write-activity"

const mediaApi = createDomainClient<"media">()

export const fetchMediaLibrary = async (options?: {
  signal?: AbortSignal
}): Promise<MediaLibraryResponse> =>
  unwrapResponse<MediaLibraryResponse>(
    await mediaApi.api.media.$get(
      undefined,
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const fetchMediaTrash = async (options?: {
  signal?: AbortSignal
}): Promise<MediaTrashResponse> =>
  unwrapResponse<MediaTrashResponse>(
    await mediaApi.api.media.trash.$get(
      undefined,
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const fetchMediaCapabilities = async (options?: {
  signal?: AbortSignal
}): Promise<MediaCapabilitiesResponse> =>
  unwrapResponse<MediaCapabilitiesResponse>(
    await mediaApi.api.media.capabilities.$get(
      undefined,
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const fetchMediaFolders = async (options?: {
  signal?: AbortSignal
}): Promise<MediaFoldersResponse> =>
  unwrapResponse<MediaFoldersResponse>(
    await mediaApi.api.media.folders.$get(
      undefined,
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const fetchMediaDirectories = async (
  query?: MediaDirectoriesQueryInput,
  options?: { signal?: AbortSignal }
): Promise<MediaDirectoriesResponse> =>
  unwrapResponse<MediaDirectoriesResponse>(
    await mediaApi.api.media.directories.$get(
      {
        query: {
          ...(query?.folderId ? { folderId: query.folderId } : {}),
          ...(query?.parentPath ? { parentPath: query.parentPath } : {}),
          ...(query?.kind ? { kind: query.kind } : {}),
          ...(query?.flat !== undefined ? { flat: query.flat } : {}),
        },
      },
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const queryMediaItemsBasic = async (
  body: MediaItemsBasicInput = {},
  options?: { signal?: AbortSignal }
): Promise<MediaItemsBasicResponse> =>
  unwrapResponse<MediaItemsBasicResponse>(
    await mediaApi.api.media.items.basic.$post(
      { json: body },
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const queryMediaItemsBatch = async (
  body: MediaItemsBatchBody,
  options?: { signal?: AbortSignal }
): Promise<MediaItemsBatchResponse> =>
  unwrapResponse<MediaItemsBatchResponse>(
    await mediaApi.api.media.items.batch.$post(
      { json: body },
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const fetchMediaItem = async (
  itemId: string,
  options?: { probe?: boolean; signal?: AbortSignal }
): Promise<MediaItemDetailResponse> =>
  unwrapResponse<MediaItemDetailResponse>(
    await mediaApi.api.media.items[":itemId"].$get(
      {
        param: { itemId },
        query: options?.probe !== undefined ? { probe: options.probe } : {},
      },
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const addMediaFolder = async (
  body: AddMediaFolderBody
): Promise<MediaFolder> =>
  unwrapResponse<MediaFolder>(
    await mediaApi.api.media.folders.$post({
      json: body,
    })
  )

export const deleteMediaFolder = async (
  folderId: string
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await mediaApi.api.media.folders[":folderId"].$delete({
      param: { folderId },
    })
  )

export type MediaDiscoverProgress = {
  stage: "scanning" | "aggregating"
  scannedNodes: number
  totalNodes: number
  matchedFiles: number
  percent: number
}

export type MediaScanProgress = {
  stage: "indexing" | "scanning" | "probing"
  scannedCount: number
  probedCount: number
  probeTotal: number
  currentPath?: string | null
  counts: {
    photos: number
    videos: number
    music: number
  }
}

export type MediaScanStreamResult = Omit<MediaScanResponse, "items">

const consumeSseStream = async (
  body: ReadableStream<Uint8Array>,
  onEvent: (eventName: string, parsed: unknown) => void
): Promise<void> => {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""

  const handleBlock = (rawBlock: string) => {
    const lines = rawBlock.split("\n")
    let eventName = "message"
    const dataLines: string[] = []
    for (const line of lines) {
      if (line.startsWith("event:")) {
        eventName = line.slice("event:".length).trim()
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice("data:".length).trimStart())
      }
    }
    const rawData = dataLines.join("\n").trim()
    if (!rawData) return
    onEvent(eventName, JSON.parse(rawData) as unknown)
  }

  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let boundary = buffer.indexOf("\n\n")
    while (boundary !== -1) {
      const block = buffer.slice(0, boundary)
      buffer = buffer.slice(boundary + 2)
      if (block.trim()) handleBlock(block)
      boundary = buffer.indexOf("\n\n")
    }
  }
  const tail = buffer.trim()
  if (tail) handleBlock(tail)
}

export const discoverMediaFoldersStream = async (options?: {
  signal?: AbortSignal
  onProgress?: (progress: MediaDiscoverProgress) => void
}): Promise<MediaDiscoverResponse> => {
  const response = await fetch(
    resolveTargetApiPath(ApiPath.mediaDiscoverStream),
    {
      method: "GET",
      headers: {
        Accept: "text/event-stream",
      },
      signal: options?.signal,
    }
  )
  if (!response.ok || !response.body) {
    let message = `查找失败（HTTP ${response.status}）`
    try {
      const payload = (await response.json()) as { message?: unknown }
      if (typeof payload.message === "string" && payload.message.trim()) {
        message = payload.message
      }
    } catch {
      // 忽略非 JSON 错误体
    }
    throw new ApiRequestError(message, response.status)
  }

  let result: MediaDiscoverResponse | null = null
  await consumeSseStream(response.body, (eventName, parsed) => {
    if (eventName === "progress") {
      options?.onProgress?.(parsed as MediaDiscoverProgress)
    } else if (eventName === "result") {
      result = parsed as MediaDiscoverResponse
    } else if (eventName === "error") {
      const msg =
        typeof parsed === "object" &&
        parsed !== null &&
        "message" in parsed &&
        typeof (parsed as { message: unknown }).message === "string"
          ? (parsed as { message: string }).message
          : "全盘索引查找失败"
      throw new ApiRequestError(msg, 500, parsed)
    }
  })
  if (!result) {
    throw new ApiRequestError("未收到全盘索引结果", 500)
  }
  return result
}

export type ScanMediaOptions = {
  dirPath?: string
  forceProbe?: boolean
}

export const scanMediaLibrary = async (
  options?: ScanMediaOptions
): Promise<MediaScanResponse> => {
  if (!options?.dirPath && !options?.forceProbe) {
    return unwrapResponse<MediaScanResponse>(
      await mediaApi.api.media.scan.$post()
    )
  }
  assertWriteOnline()
  const endWrite = beginWrite()
  try {
    const response = await fetch(resolveTargetApiPath(ApiPath.mediaScan), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(options),
    })
    return await unwrapResponse<MediaScanResponse>(response)
  } finally {
    endWrite()
  }
}

export const scanMediaLibraryStream = async (options?: {
  dirPath?: string
  forceProbe?: boolean
  signal?: AbortSignal
  onBatch?: (items: MediaItem[], progress: MediaScanProgress) => void
  onUpdate?: (items: MediaItem[], progress: MediaScanProgress) => void
  onProgress?: (progress: MediaScanProgress) => void
}): Promise<MediaScanStreamResult> => {
  assertWriteOnline()
  const endWrite = beginWrite()
  try {
    const hasBody = Boolean(options?.dirPath || options?.forceProbe)
    const response = await fetch(
      resolveTargetApiPath(ApiPath.mediaScanStream),
      {
        method: "POST",
        headers: {
          Accept: "text/event-stream",
          ...(hasBody ? { "Content-Type": "application/json" } : {}),
        },
        ...(hasBody
          ? {
              body: JSON.stringify({
                ...(options?.dirPath ? { dirPath: options.dirPath } : {}),
                ...(options?.forceProbe ? { forceProbe: true } : {}),
              }),
            }
          : {}),
        signal: options?.signal,
      }
    )
    if (!response.ok || !response.body) {
      let message = `扫描失败（HTTP ${response.status}）`
      try {
        const payload = (await response.json()) as { message?: unknown }
        if (typeof payload.message === "string" && payload.message.trim()) {
          message = payload.message
        }
      } catch {
        // 忽略非 JSON 错误体
      }
      throw new ApiRequestError(message, response.status)
    }

    let result: MediaScanStreamResult | null = null
    await consumeSseStream(response.body, (eventName, parsed) => {
      if (eventName === "batch") {
        const payload = parsed as {
          items: MediaItem[]
          progress: MediaScanProgress
        }
        options?.onBatch?.(payload.items, payload.progress)
      } else if (eventName === "update") {
        const payload = parsed as {
          items: MediaItem[]
          progress: MediaScanProgress
        }
        options?.onUpdate?.(payload.items, payload.progress)
      } else if (eventName === "progress") {
        options?.onProgress?.(parsed as MediaScanProgress)
      } else if (eventName === "result") {
        result = parsed as MediaScanStreamResult
      } else if (eventName === "error") {
        const payload =
          typeof parsed === "object" && parsed !== null
            ? (parsed as { message?: unknown; status?: unknown })
            : null
        const msg =
          typeof payload?.message === "string" && payload.message.trim()
            ? payload.message
            : "媒体库扫描失败"
        const status =
          typeof payload?.status === "number" ? payload.status : 500
        throw new ApiRequestError(msg, status, parsed)
      }
    })
    if (!result) {
      throw new ApiRequestError(
        "扫描连接中断，未收到完成结果",
        null,
        undefined,
        undefined,
        true
      )
    }
    return result
  } finally {
    endWrite()
  }
}

export const setMediaFavorites = async (
  ids: string[],
  favorite: boolean
): Promise<{ updatedIds: string[]; favorite: boolean }> =>
  unwrapResponse<{ updatedIds: string[]; favorite: boolean }>(
    await mediaApi.api.media.items.favorite.$post({
      json: { ids, favorite },
    })
  )

export const deleteMediaItems = async (
  ids: string[],
  options?: { permanent?: boolean }
): Promise<DeleteMediaItemsResponse> =>
  unwrapResponse<DeleteMediaItemsResponse>(
    await mediaApi.api.media.items.delete.$post({
      json: { ids, permanent: options?.permanent ?? false },
    })
  )

export const deleteMediaDirectory = async (
  dirPath: string,
  options?: { permanent?: boolean }
): Promise<DeleteMediaDirectoryResponse> =>
  unwrapResponse<DeleteMediaDirectoryResponse>(
    await mediaApi.api.media.directories.delete.$post({
      json: { dirPath, permanent: options?.permanent ?? false },
    })
  )

/** 递归为指定目录内的视频生成等分点 PNG 样图（多视频目录先建同名子目录并移入）。 */
export const generateMediaVideoSamples = async (
  requestId: string,
  body: MediaVideoSamplesBody
): Promise<Execution<MediaVideoSamplesResult>> =>
  runExecution<MediaVideoSamplesResult>(() =>
    mediaApi.api.media.directories["video-samples"].$post({
      json: body,
      header: taskRequestHeaders(requestId),
    })
  )

export const fetchMediaSettings = async (): Promise<MediaSettingsResponse> =>
  unwrapResponse<MediaSettingsResponse>(
    await mediaApi.api.media.settings.$get()
  )

export const updateMediaSettings = async (
  body: UpdateMediaSettingsBody
): Promise<MediaSettingsResponse> => {
  assertWriteOnline()
  return unwrapResponse<MediaSettingsResponse>(
    await mediaApi.api.media.settings.$patch({ json: body })
  )
}

export const fetchMediaThumbs =
  async (): Promise<MediaThumbCacheListResponse> =>
    unwrapResponse<MediaThumbCacheListResponse>(
      await mediaApi.api.media.thumbs.$get()
    )

export const clearMediaThumbs = async (): Promise<ClearMediaThumbsResponse> => {
  assertWriteOnline()
  return unwrapResponse<ClearMediaThumbsResponse>(
    await mediaApi.api.media.thumbs.$delete()
  )
}

export const deleteMediaThumbFile = async (
  fileName: string
): Promise<ClearMediaThumbsResponse> => {
  assertWriteOnline()
  return unwrapResponse<ClearMediaThumbsResponse>(
    await mediaApi.api.media.thumbs[":fileName"].$delete({
      param: { fileName },
    })
  )
}

export const startMediaThumbsPrewarm =
  async (): Promise<MediaThumbPrewarmStatus> => {
    assertWriteOnline()
    return unwrapResponse<MediaThumbPrewarmStatus>(
      await mediaApi.api.media.thumbs.prewarm.$post()
    )
  }

export const stopMediaThumbsPrewarm =
  async (): Promise<MediaThumbPrewarmStatus> => {
    assertWriteOnline()
    return unwrapResponse<MediaThumbPrewarmStatus>(
      await mediaApi.api.media.thumbs.prewarm.stop.$post()
    )
  }

export const mediaThumbCacheFileUrl = (fileName: string): string =>
  resolveTargetApiPath(
    ApiPath.mediaThumbRawFile.replace(":fileName", encodeURIComponent(fileName))
  )

export const mediaThumbUrl = (itemId: string, timeSec?: number): string => {
  const base = ApiPath.mediaThumb.replace(":itemId", encodeURIComponent(itemId))
  if (typeof timeSec === "number" && Number.isFinite(timeSec) && timeSec >= 0) {
    return resolveTargetApiPath(`${base}?t=${Math.round(timeSec)}`)
  }
  return resolveTargetApiPath(base)
}

export const mediaStreamUrl = (itemId: string, download = false): string => {
  const base = ApiPath.mediaStream.replace(
    ":itemId",
    encodeURIComponent(itemId)
  )
  return resolveTargetApiPath(download ? `${base}?download=1` : base)
}

export const mediaBatchDownloadUrl = (ids: readonly string[]): string => {
  const query = new URLSearchParams({ ids: ids.join(",") })
  return resolveTargetApiPath(`${ApiPath.mediaDownload}?${query}`)
}

export const uploadMediaFile = (
  folderId: string,
  file: File,
  options?: { onProgress?: (percent: number) => void }
): Promise<MediaItem> =>
  new Promise((resolve, reject) => {
    assertWriteOnline()
    const endWrite = beginWrite()
    const query = new URLSearchParams({
      folderId,
      fileName: file.name,
    })
    const uploadPath = `${ApiPath.mediaUpload}?${query}`
    const request = new XMLHttpRequest()
    request.open("POST", resolveTargetApiPath(uploadPath))
    request.setRequestHeader("content-type", "application/octet-stream")
    request.timeout = 10 * 60 * 1000

    request.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable && event.total > 0) {
        options?.onProgress?.(Math.round((event.loaded / event.total) * 100))
      }
    })
    request.addEventListener("load", () => {
      endWrite()
      let body: unknown = null
      try {
        body = JSON.parse(request.responseText)
      } catch {
        body = null
      }
      const parsed = MediaItemSchema.safeParse(body)
      if (request.status >= 200 && request.status < 300 && parsed.success) {
        resolve(parsed.data)
        return
      }
      const message =
        typeof body === "object" &&
        body !== null &&
        "message" in body &&
        typeof (body as { message: unknown }).message === "string"
          ? (body as { message: string }).message
          : `上传失败（HTTP ${request.status}）`
      reject(new ApiRequestError(message, request.status, body))
    })
    request.addEventListener("error", () => {
      endWrite()
      reject(
        new ApiRequestError(
          "上传失败或连接中断",
          null,
          undefined,
          undefined,
          true
        )
      )
    })
    request.addEventListener("timeout", () => {
      endWrite()
      reject(
        new ApiRequestError(
          "上传超时，结果未知",
          null,
          undefined,
          undefined,
          true
        )
      )
    })
    request.send(file)
  })
