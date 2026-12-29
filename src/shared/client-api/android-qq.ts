import type {
  AndroidQqActionBody,
  AndroidQqChatsResponse,
  AndroidQqGroupsResponse,
  AndroidQqMessagesResponse,
  AndroidQqOcrResponse,
  AndroidQqOpenBody,
  AndroidQqSendBody,
  AndroidQqStatusResponse,
} from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import { createDomainClient, unwrapResponse } from "./client"

const androidQqApi = createDomainClient<"androidQq">()

export const fetchAndroidQqStatus = async (
  serial?: string
): Promise<AndroidQqStatusResponse> =>
  unwrapResponse<AndroidQqStatusResponse>(
    await androidQqApi.api["android-qq"].status.$get({
      query: serial ? { serial } : {},
    })
  )

export const fetchAndroidQqChats = async (
  serial?: string
): Promise<AndroidQqChatsResponse> =>
  unwrapResponse<AndroidQqChatsResponse>(
    await androidQqApi.api["android-qq"].chats.$get({
      query: serial ? { serial } : {},
    })
  )

export const fetchAndroidQqGroups = async (
  params: { serial?: string; scrolls?: number } = {}
): Promise<AndroidQqGroupsResponse> =>
  unwrapResponse<AndroidQqGroupsResponse>(
    await androidQqApi.api["android-qq"].groups.$get({
      query: {
        ...(params.serial ? { serial: params.serial } : {}),
        scrolls: String(params.scrolls ?? 2),
      },
    })
  )

export const openAndroidQqChat = async (
  body: AndroidQqOpenBody
): Promise<AndroidQqMessagesResponse> =>
  unwrapResponse<AndroidQqMessagesResponse>(
    await androidQqApi.api["android-qq"].open.$post({ json: body })
  )

export const fetchAndroidQqMessages = async (
  params: { serial?: string; scrollUp?: boolean } = {}
): Promise<AndroidQqMessagesResponse> =>
  unwrapResponse<AndroidQqMessagesResponse>(
    await androidQqApi.api["android-qq"].messages.$get({
      query: {
        ...(params.serial ? { serial: params.serial } : {}),
        ...(params.scrollUp ? { scrollUp: "1" } : {}),
      },
    })
  )

export const sendAndroidQqMessage = async (
  body: AndroidQqSendBody
): Promise<AndroidQqMessagesResponse> =>
  unwrapResponse<AndroidQqMessagesResponse>(
    await androidQqApi.api["android-qq"].send.$post({ json: body })
  )

export const runAndroidQqAction = async (
  body: AndroidQqActionBody
): Promise<AndroidQqStatusResponse> =>
  unwrapResponse<AndroidQqStatusResponse>(
    await androidQqApi.api["android-qq"].action.$post({ json: body })
  )

export const fetchAndroidQqOcr = async (
  serial?: string
): Promise<AndroidQqOcrResponse> =>
  unwrapResponse<AndroidQqOcrResponse>(
    await androidQqApi.api["android-qq"].ocr.$get({
      query: serial ? { serial } : {},
    })
  )

export const buildAndroidQqScreenUrl = (
  serial: string | undefined,
  nonce: number
): string => {
  const sp = new URLSearchParams()
  if (serial) sp.set("serial", serial)
  sp.set("t", String(nonce))
  return `${ApiPath.androidQqScreen}?${sp.toString()}`
}
