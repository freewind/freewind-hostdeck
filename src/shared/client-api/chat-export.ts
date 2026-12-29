import type {
  ActionResponse,
  ChatExportFormat,
  ChatExportMode,
  ChatExportQqGroupsQuery,
  ChatExportQqGroupsResponse,
  ChatExportQqJob,
  ChatExportQqJobsResponse,
  ChatExportQqMessagesQuery,
  ChatExportQqMessagesResponse,
  ChatExportQqScrollBody,
  ChatExportQqStatus,
  ChatExportQqSyncBody,
  ChatExportQqSyncResponse,
} from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import {
  ApiRequestError,
  createDomainClient,
  loggedFetch,
  unwrapResponse,
} from "./client"
import { resolveTargetApiPath } from "./host-target"

const chatExportApi = createDomainClient<"chatExport">()

export const fetchChatExportQqStatus = async (): Promise<ChatExportQqStatus> =>
  unwrapResponse<ChatExportQqStatus>(
    await chatExportApi.api["chat-export"].qq.status.$get()
  )

export const syncChatExportQq = async (
  body: ChatExportQqSyncBody = {}
): Promise<ChatExportQqSyncResponse> =>
  unwrapResponse<ChatExportQqSyncResponse>(
    await chatExportApi.api["chat-export"].qq.sync.$post({ json: body })
  )

export const fetchChatExportQqGroups = async (
  query: ChatExportQqGroupsQuery = {}
): Promise<ChatExportQqGroupsResponse> =>
  unwrapResponse<ChatExportQqGroupsResponse>(
    await chatExportApi.api["chat-export"].qq.groups.$get({ query })
  )

export const fetchChatExportQqMessages = async (
  groupCode: string,
  query: Partial<ChatExportQqMessagesQuery> = {}
): Promise<ChatExportQqMessagesResponse> =>
  unwrapResponse<ChatExportQqMessagesResponse>(
    await chatExportApi.api["chat-export"].qq.groups[
      ":groupCode"
    ].messages.$get({
      param: { groupCode },
      query: {
        q: query.q,
        limit: query.limit !== undefined ? String(query.limit) : undefined,
        offset: query.offset !== undefined ? String(query.offset) : undefined,
        order: query.order,
        onlyNew: query.onlyNew,
      },
    })
  )

export const startChatExportQqScroll = async (
  groupCode: string,
  body: Partial<ChatExportQqScrollBody> = {}
): Promise<ChatExportQqJob> =>
  unwrapResponse<ChatExportQqJob>(
    await chatExportApi.api["chat-export"].qq.groups[":groupCode"].scroll.$post(
      {
        param: { groupCode },
        json: {
          deviceSerial: body.deviceSerial,
          mode: body.mode ?? "full",
          maxRounds: body.maxRounds ?? 80,
          staleStopRounds: body.staleStopRounds ?? 5,
          openGroupChat: body.openGroupChat ?? true,
        },
      }
    )
  )

export const resetChatExportQqCursor = async (
  groupCode: string
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await chatExportApi.api["chat-export"].qq.groups[
      ":groupCode"
    ].cursor.$delete({
      param: { groupCode },
    })
  )

export const fetchChatExportQqJobs =
  async (): Promise<ChatExportQqJobsResponse> =>
    unwrapResponse<ChatExportQqJobsResponse>(
      await chatExportApi.api["chat-export"].qq.jobs.$get()
    )

export const cancelChatExportQqJob = async (
  id: string
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await chatExportApi.api["chat-export"].qq.jobs[":id"].cancel.$post({
      param: { id },
    })
  )

export const getChatExportQqDownloadUrl = (
  groupCode: string,
  format: ChatExportFormat,
  options: { mode?: ChatExportMode; q?: string } = {}
): string => {
  const params = new URLSearchParams({ format })
  if (options.mode) params.set("mode", options.mode)
  if (options.q?.trim()) params.set("q", options.q.trim())
  return resolveTargetApiPath(
    `${ApiPath.chatExportQqDownload.replace(":groupCode", encodeURIComponent(groupCode))}?${params.toString()}`
  )
}

const parseFilenameFromDisposition = (
  header: string | null,
  fallback: string
): string => {
  if (!header) return fallback
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(header)
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim())
    } catch {
      return fallback
    }
  }
  const simpleMatch = /filename="?([^";]+)"?/i.exec(header)
  return simpleMatch?.[1]?.trim() || fallback
}

export type DownloadChatExportQqResult = {
  filename: string
  exportedCount: number
  cursorUpdated: boolean
}

/** 通过 fetch 下载导出文件，并返回导出条数与游标是否已更新，便于前端及时提示与刷新。 */
export const downloadChatExportQqGroup = async (
  groupCode: string,
  format: ChatExportFormat,
  options: { mode?: ChatExportMode; q?: string } = {}
): Promise<DownloadChatExportQqResult> => {
  const url = getChatExportQqDownloadUrl(groupCode, format, options)
  const response = await loggedFetch(url, { method: "GET" })
  if (!response.ok) {
    let message = `导出失败（HTTP ${response.status}）`
    try {
      const payload = (await response.json()) as { message?: string }
      if (payload?.message) message = payload.message
    } catch {
      // 保留状态码提示
    }
    throw new ApiRequestError(
      message,
      response.status,
      undefined,
      undefined,
      false,
      null,
      url,
      "GET"
    )
  }

  const blob = await response.blob()
  const filename = parseFilenameFromDisposition(
    response.headers.get("content-disposition"),
    `qq-${groupCode}.${format}`
  )
  const exportedCount =
    Number.parseInt(response.headers.get("x-exported-count") ?? "0", 10) || 0
  const cursorUpdated = response.headers.get("x-cursor-updated") === "1"

  const objectUrl = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = objectUrl
  link.download = filename
  link.rel = "noopener"
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)

  return { filename, exportedCount, cursorUpdated }
}
