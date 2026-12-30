import type {
  ActionResponse,
  LinuxQqActionBody,
  LinuxQqAiSuggestBody,
  LinuxQqAiSuggestResponse,
  LinuxQqClipboardBody,
  LinuxQqCreateBody,
  LinuxQqHistoryQuery,
  LinuxQqHistoryResponse,
  LinuxQqHistorySyncBody,
  LinuxQqHistorySyncResponse,
  LinuxQqInputBody,
  LinuxQqInstance,
  LinuxQqInstancesResponse,
  LinuxQqLogsResponse,
  LinuxQqMetaUpdateBody,
  LinuxQqOcrResponse,
  LinuxQqOpenChatBody,
  LinuxQqOpenChatResponse,
  LinuxQqSearchBody,
  LinuxQqSearchResponse,
  LinuxQqSendBody,
  LinuxQqSendResponse,
  LinuxQqSessionsResponse,
} from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import { createDomainClient, unwrapResponse } from "./client"
import { resolveTargetApiPath } from "./host-target"

const linuxQqApi = createDomainClient<"linuxQq">()

export const fetchLinuxQqInstances =
  async (): Promise<LinuxQqInstancesResponse> =>
    unwrapResponse(await linuxQqApi.api["linux-qq"].instances.$get())

export const createLinuxQqInstance = async (
  body: LinuxQqCreateBody
): Promise<LinuxQqInstance> =>
  unwrapResponse(
    await linuxQqApi.api["linux-qq"].instances.$post({ json: body })
  )

export const runLinuxQqAction = async (
  name: string,
  body: LinuxQqActionBody
): Promise<ActionResponse> =>
  unwrapResponse(
    await linuxQqApi.api["linux-qq"].instances[":name"].action.$post({
      param: { name },
      json: body,
    })
  )

export const updateLinuxQqMeta = async (
  name: string,
  body: LinuxQqMetaUpdateBody
): Promise<LinuxQqInstance> =>
  unwrapResponse(
    await linuxQqApi.api["linux-qq"].instances[":name"].meta.$put({
      param: { name },
      json: body,
    })
  )

export const fetchLinuxQqLogs = async (
  name: string,
  tail = 150
): Promise<LinuxQqLogsResponse> =>
  unwrapResponse(
    await linuxQqApi.api["linux-qq"].instances[":name"].logs.$get({
      param: { name },
      query: { tail: String(tail) },
    })
  )

export const inspectLinuxQqOcr = async (
  name: string
): Promise<LinuxQqOcrResponse> =>
  unwrapResponse(
    await linuxQqApi.api["linux-qq"].instances[":name"].ocr.$get({
      param: { name },
    })
  )

export const sendLinuxQqClipboard = async (
  name: string,
  body: LinuxQqClipboardBody
): Promise<ActionResponse> =>
  unwrapResponse(
    await linuxQqApi.api["linux-qq"].instances[":name"].clipboard.$post({
      param: { name },
      json: body,
    })
  )

export const runLinuxQqInput = async (
  name: string,
  body: LinuxQqInputBody
): Promise<ActionResponse> =>
  unwrapResponse(
    await linuxQqApi.api["linux-qq"].instances[":name"].input.$post({
      param: { name },
      json: body,
    })
  )

export const suggestLinuxQqAiReply = async (
  name: string,
  body: LinuxQqAiSuggestBody
): Promise<LinuxQqAiSuggestResponse> =>
  unwrapResponse(
    await linuxQqApi.api["linux-qq"].instances[":name"]["ai-suggest"].$post({
      param: { name },
      json: body,
    })
  )

export const fetchLinuxQqSessions = async (
  name: string
): Promise<LinuxQqSessionsResponse> =>
  unwrapResponse(
    await linuxQqApi.api["linux-qq"].instances[":name"].sessions.$get({
      param: { name },
    })
  )

export const searchLinuxQqContacts = async (
  name: string,
  body: LinuxQqSearchBody
): Promise<LinuxQqSearchResponse> =>
  unwrapResponse(
    await linuxQqApi.api["linux-qq"].instances[":name"].search.$post({
      param: { name },
      json: body,
    })
  )

export const openLinuxQqChat = async (
  name: string,
  body: LinuxQqOpenChatBody
): Promise<LinuxQqOpenChatResponse> =>
  unwrapResponse(
    await linuxQqApi.api["linux-qq"].instances[":name"].open.$post({
      param: { name },
      json: body,
    })
  )

export const sendLinuxQqMessage = async (
  name: string,
  body: LinuxQqSendBody
): Promise<LinuxQqSendResponse> =>
  unwrapResponse(
    await linuxQqApi.api["linux-qq"].instances[":name"].send.$post({
      param: { name },
      json: body,
    })
  )

export const syncLinuxQqHistory = async (
  name: string,
  body: LinuxQqHistorySyncBody
): Promise<LinuxQqHistorySyncResponse> =>
  unwrapResponse(
    await linuxQqApi.api["linux-qq"].instances[":name"].history.sync.$post({
      param: { name },
      json: body,
    })
  )

export const fetchLinuxQqHistory = async (
  name: string,
  query: Partial<LinuxQqHistoryQuery> = {}
): Promise<LinuxQqHistoryResponse> =>
  unwrapResponse(
    await linuxQqApi.api["linux-qq"].instances[":name"].history.$get({
      param: { name },
      query: {
        ...(query.chatName ? { chatName: query.chatName } : {}),
        ...(query.q ? { q: query.q } : {}),
        ...(query.limit !== undefined ? { limit: String(query.limit) } : {}),
        ...(query.offset !== undefined ? { offset: String(query.offset) } : {}),
      },
    })
  )

export const buildLinuxQqScreenUrl = (name: string, nonce: number): string => {
  const raw = ApiPath.linuxQqScreen.replace(":name", encodeURIComponent(name))
  return `${resolveTargetApiPath(raw)}?t=${nonce}`
}

export const buildLinuxQqVncWsUrl = (name: string): string => {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:"
  const path = ApiPath.linuxQqVncWs.replace(":name", encodeURIComponent(name))
  return `${protocol}//${window.location.host}${resolveTargetApiPath(path)}`
}
