import type {
  ActionResponse,
  LinuxQqActionBody,
  LinuxQqAiSuggestBody,
  LinuxQqAiSuggestResponse,
  LinuxQqClipboardBody,
  LinuxQqCreateBody,
  LinuxQqInputBody,
  LinuxQqInstance,
  LinuxQqInstancesResponse,
  LinuxQqLogsResponse,
  LinuxQqMetaUpdateBody,
  LinuxQqOcrResponse,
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

export const buildLinuxQqScreenUrl = (name: string, nonce: number): string => {
  const raw = ApiPath.linuxQqScreen.replace(":name", encodeURIComponent(name))
  return `${resolveTargetApiPath(raw)}?t=${nonce}`
}

export const buildLinuxQqVncWsUrl = (name: string): string => {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:"
  const path = ApiPath.linuxQqVncWs.replace(":name", encodeURIComponent(name))
  return `${protocol}//${window.location.host}${resolveTargetApiPath(path)}`
}
