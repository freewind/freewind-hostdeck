import type {
  NapcatAiReplyBody,
  NapcatAiReplyResponse,
  NapcatContactsResponse,
  NapcatMessagesQuery,
  NapcatMessagesResponse,
  NapcatSendMessageBody,
  NapcatSendMessageResponse,
  NapcatSettings,
  NapcatSettingsUpdateBody,
  NapcatStatusResponse,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const napcatApi = createDomainClient<"napcat">()

export const fetchNapcatStatus = async (): Promise<NapcatStatusResponse> =>
  unwrapResponse<NapcatStatusResponse>(await napcatApi.api.napcat.status.$get())

export const fetchNapcatSettings = async (): Promise<NapcatSettings> =>
  unwrapResponse<NapcatSettings>(await napcatApi.api.napcat.settings.$get())

export const updateNapcatSettings = async (
  body: NapcatSettingsUpdateBody
): Promise<NapcatSettings> =>
  unwrapResponse<NapcatSettings>(
    await napcatApi.api.napcat.settings.$put({ json: body })
  )

export const fetchNapcatContacts = async (): Promise<NapcatContactsResponse> =>
  unwrapResponse<NapcatContactsResponse>(
    await napcatApi.api.napcat.contacts.$get()
  )

export const fetchNapcatMessages = async (
  query: NapcatMessagesQuery
): Promise<NapcatMessagesResponse> =>
  unwrapResponse<NapcatMessagesResponse>(
    await napcatApi.api.napcat.messages.$get({
      query: {
        type: query.type,
        targetId: query.targetId,
        count: String(query.count),
      },
    })
  )

export const sendNapcatMessage = async (
  body: NapcatSendMessageBody
): Promise<NapcatSendMessageResponse> =>
  unwrapResponse<NapcatSendMessageResponse>(
    await napcatApi.api.napcat.messages.$post({ json: body })
  )

export const generateNapcatAiReply = async (
  body: NapcatAiReplyBody
): Promise<NapcatAiReplyResponse> =>
  unwrapResponse<NapcatAiReplyResponse>(
    await napcatApi.api.napcat["ai-reply"].$post({ json: body })
  )
