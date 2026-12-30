import type {
  ActionResponse,
  LinuxQqActionBody,
  LinuxQqAiSuggestBody,
  LinuxQqAiSuggestResponse,
  LinuxQqClipboardBody,
  LinuxQqContactsResponse,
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
const scopedLinuxQqApis = new Map<string, typeof linuxQqApi>()

const getLinuxQqApi = (hostId?: string) => {
  if (!hostId) return linuxQqApi
  let client = scopedLinuxQqApis.get(hostId)
  if (!client) {
    client = createDomainClient<"linuxQq">(hostId)
    scopedLinuxQqApis.set(hostId, client)
  }
  return client
}

export const fetchLinuxQqInstances = async (
  hostId?: string
): Promise<LinuxQqInstancesResponse> =>
  unwrapResponse(await getLinuxQqApi(hostId).api["linux-qq"].instances.$get())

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
  name: string,
  hostId?: string
): Promise<LinuxQqSessionsResponse> =>
  unwrapResponse(
    await getLinuxQqApi(hostId).api["linux-qq"].instances[
      ":name"
    ].sessions.$get({
      param: { name },
    })
  )

export const fetchLinuxQqContacts = async (
  name: string,
  hostId?: string
): Promise<LinuxQqContactsResponse> =>
  unwrapResponse(
    await getLinuxQqApi(hostId).api["linux-qq"].instances[
      ":name"
    ].contacts.$get({
      param: { name },
    })
  )

export const searchLinuxQqContacts = async (
  name: string,
  body: LinuxQqSearchBody,
  hostId?: string
): Promise<LinuxQqSearchResponse> =>
  unwrapResponse(
    await getLinuxQqApi(hostId).api["linux-qq"].instances[":name"].search.$post(
      {
        param: { name },
        json: body,
      }
    )
  )

export const openLinuxQqChat = async (
  name: string,
  body: LinuxQqOpenChatBody,
  hostId?: string
): Promise<LinuxQqOpenChatResponse> =>
  unwrapResponse(
    await getLinuxQqApi(hostId).api["linux-qq"].instances[":name"].open.$post({
      param: { name },
      json: body,
    })
  )

export const sendLinuxQqMessage = async (
  name: string,
  body: LinuxQqSendBody,
  hostId?: string
): Promise<LinuxQqSendResponse> =>
  unwrapResponse(
    await getLinuxQqApi(hostId).api["linux-qq"].instances[":name"].send.$post({
      param: { name },
      json: body,
    })
  )

export const syncLinuxQqHistory = async (
  name: string,
  body: LinuxQqHistorySyncBody,
  hostId?: string
): Promise<LinuxQqHistorySyncResponse> =>
  unwrapResponse(
    await getLinuxQqApi(hostId).api["linux-qq"].instances[
      ":name"
    ].history.sync.$post({
      param: { name },
      json: body,
    })
  )

export const fetchLinuxQqHistory = async (
  name: string,
  query: Partial<LinuxQqHistoryQuery> = {},
  hostId?: string
): Promise<LinuxQqHistoryResponse> =>
  unwrapResponse(
    await getLinuxQqApi(hostId).api["linux-qq"].instances[":name"].history.$get(
      {
        param: { name },
        query: {
          ...(query.chatName ? { chatName: query.chatName } : {}),
          ...(query.q ? { q: query.q } : {}),
          ...(query.limit !== undefined ? { limit: String(query.limit) } : {}),
          ...(query.offset !== undefined
            ? { offset: String(query.offset) }
            : {}),
        },
      }
    )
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
