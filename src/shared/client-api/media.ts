import type {
  ActionResponse,
  AddMediaFolderBody,
  DeleteMediaItemsResponse,
  MediaDiscoverResponse,
  MediaFolder,
  MediaItem,
  MediaLibraryResponse,
  MediaScanResponse,
} from "@shared/api-contract"
import { MediaItemSchema } from "@shared/api-contract/schemas/media"
import { ApiPath } from "@shared/api-path"
import type { MediaKind } from "@shared/media"
import { buildAuthorizationHeader } from "./access-password"
import {
  ApiRequestError,
  assertWriteOnline,
  createDomainClient,
  dispatchUnauthorized,
  unwrapResponse,
} from "./client"
import {
  isGlobalUnauthorizedResponse,
  resolveTargetApiPath,
} from "./host-target"
import { beginWrite } from "./write-activity"

const mediaApi = createDomainClient<"media">()

export const fetchMediaLibrary = async (
  kind: MediaKind,
  options?: { signal?: AbortSignal }
): Promise<MediaLibraryResponse> =>
  unwrapResponse<MediaLibraryResponse>(
    await mediaApi.api.media[":kind"].$get(
      { param: { kind } },
      options?.signal ? { init: { signal: options.signal } } : undefined
    )
  )

export const addMediaFolder = async (
  kind: MediaKind,
  body: AddMediaFolderBody
): Promise<MediaFolder> =>
  unwrapResponse<MediaFolder>(
    await mediaApi.api.media[":kind"].folders.$post({
      param: { kind },
      json: body,
    })
  )

export const deleteMediaFolder = async (
  kind: MediaKind,
  folderId: string
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await mediaApi.api.media[":kind"].folders[":folderId"].$delete({
      param: { kind, folderId },
    })
  )

export type MediaDiscoverProgress = {
  stage: "scanning" | "aggregating"
  scannedNodes: number
  totalNodes: number
  matchedFiles: number
  percent: number
}

export const discoverMediaFoldersStream = async (
  kind: MediaKind,
  options?: {
    signal?: AbortSignal
    onProgress?: (progress: MediaDiscoverProgress) => void
  }
): Promise<MediaDiscoverResponse> => {
  const streamPath = ApiPath.mediaDiscoverStream.replace(
    ":kind",
    encodeURIComponent(kind)
  )
  const response = await fetch(resolveTargetApiPath(streamPath), {
    method: "GET",
    headers: {
      ...buildAuthorizationHeader(),
      Accept: "text/event-stream",
    },
    signal: options?.signal,
  })
  if (
    isGlobalUnauthorizedResponse({
      status: response.status,
      path: streamPath,
      hasUpstreamProxyHeader:
        response.headers.get("x-host-proxy-upstream") !== null,
    })
  ) {
    dispatchUnauthorized()
  }
  if (!response.ok || !response.body) {
    let message = `查找失败（HTTP ${response.status}）`
    try {
      const body = (await response.json()) as { message?: unknown }
      if (typeof body?.message === "string" && body.message) {
        message = body.message
      }
    } catch {
      // ignore
    }
    throw new ApiRequestError(message, response.status)
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  let finalResult: MediaDiscoverResponse | null = null

  const processBlock = (block: string) => {
    let eventName = "message"
    const dataLines: string[] = []
    for (const rawLine of block.split(/\r?\n/)) {
      if (rawLine.startsWith("event:")) {
        eventName = rawLine.slice(6).trim()
      } else if (rawLine.startsWith("data:")) {
        dataLines.push(rawLine.slice(5).trimStart())
      }
    }
    if (dataLines.length === 0) return
    const payload = JSON.parse(dataLines.join("\n")) as unknown
    if (eventName === "progress") {
      options?.onProgress?.(payload as MediaDiscoverProgress)
    } else if (eventName === "result") {
      finalResult = payload as MediaDiscoverResponse
    } else if (eventName === "error") {
      const msg =
        typeof payload === "object" &&
        payload !== null &&
        "message" in payload &&
        typeof (payload as { message: unknown }).message === "string"
          ? (payload as { message: string }).message
          : "全盘索引查找失败"
      throw new ApiRequestError(msg, null, payload)
    }
  }

  while (true) {
    const { done, value } = await reader.read()
    if (value) {
      buffer += decoder.decode(value, { stream: true })
      const parts = buffer.split(/\r?\n\r?\n/)
      buffer = parts.pop() ?? ""
      for (const part of parts) {
        if (part.trim()) processBlock(part)
      }
    }
    if (done) break
  }
  buffer += decoder.decode()
  if (buffer.trim()) processBlock(buffer)

  if (!finalResult) {
    throw new ApiRequestError("查找连接中断，未收到完整结果", null)
  }
  return finalResult
}

export const discoverMediaFolders = async (
  kind: MediaKind
): Promise<MediaDiscoverResponse> =>
  unwrapResponse<MediaDiscoverResponse>(
    await mediaApi.api.media[":kind"].discover.$get({ param: { kind } })
  )

export const scanMediaLibrary = async (
  kind: MediaKind
): Promise<MediaScanResponse> =>
  unwrapResponse<MediaScanResponse>(
    await mediaApi.api.media[":kind"].scan.$post({ param: { kind } })
  )

export const deleteMediaItems = async (
  kind: MediaKind,
  ids: string[]
): Promise<DeleteMediaItemsResponse> =>
  unwrapResponse<DeleteMediaItemsResponse>(
    await mediaApi.api.media[":kind"].items.delete.$post({
      param: { kind },
      json: { ids },
    })
  )

export const mediaThumbUrl = (kind: MediaKind, itemId: string): string =>
  resolveTargetApiPath(
    ApiPath.mediaThumb
      .replace(":kind", encodeURIComponent(kind))
      .replace(":itemId", encodeURIComponent(itemId))
  )

export const mediaStreamUrl = (
  kind: MediaKind,
  itemId: string,
  download = false
): string => {
  const base = ApiPath.mediaStream
    .replace(":kind", encodeURIComponent(kind))
    .replace(":itemId", encodeURIComponent(itemId))
  return resolveTargetApiPath(download ? `${base}?download=1` : base)
}

export const mediaBatchDownloadUrl = (
  kind: MediaKind,
  ids: readonly string[]
): string => {
  const base = ApiPath.mediaDownload.replace(":kind", encodeURIComponent(kind))
  const query = new URLSearchParams({ ids: ids.join(",") })
  return resolveTargetApiPath(`${base}?${query}`)
}

export const uploadMediaFile = (
  kind: MediaKind,
  folderId: string,
  file: File,
  options?: { onProgress?: (percent: number) => void }
): Promise<MediaItem> =>
  new Promise((resolve, reject) => {
    assertWriteOnline()
    const endWrite = beginWrite()
    const base = ApiPath.mediaUpload.replace(":kind", encodeURIComponent(kind))
    const query = new URLSearchParams({
      folderId,
      fileName: file.name,
    })
    const uploadPath = `${base}?${query}`
    const request = new XMLHttpRequest()
    request.open("POST", resolveTargetApiPath(uploadPath))
    for (const [key, value] of Object.entries(buildAuthorizationHeader())) {
      request.setRequestHeader(key, value)
    }
    request.setRequestHeader("content-type", "application/octet-stream")
    request.timeout = 10 * 60 * 1000

    request.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable && event.total > 0) {
        options?.onProgress?.(Math.round((event.loaded / event.total) * 100))
      }
    })
    request.addEventListener("load", () => {
      endWrite()
      if (
        isGlobalUnauthorizedResponse({
          status: request.status,
          path: uploadPath,
          hasUpstreamProxyHeader:
            request.getResponseHeader("x-host-proxy-upstream") !== null,
        })
      ) {
        dispatchUnauthorized()
      }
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
