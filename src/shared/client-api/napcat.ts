import type {
  NapcatAiReplyBody,
  NapcatAiReplyResponse,
  NapcatAutoLoginResponse,
  NapcatContactsResponse,
  NapcatInstancesResponse,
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

const instanceQuery = (instance?: string) => (instance ? { instance } : {})

export const fetchNapcatInstances =
  async (): Promise<NapcatInstancesResponse> =>
    unwrapResponse<NapcatInstancesResponse>(
      await napcatApi.api.napcat.instances.$get()
    )

export const fetchNapcatStatus = async (
  instance?: string
): Promise<NapcatStatusResponse> =>
  unwrapResponse<NapcatStatusResponse>(
    await napcatApi.api.napcat.status.$get({ query: instanceQuery(instance) })
  )

export const enableNapcatAutoLogin = async (
  instance?: string
): Promise<NapcatAutoLoginResponse> =>
  unwrapResponse<NapcatAutoLoginResponse>(
    await napcatApi.api.napcat["auto-login"].$post({
      query: instanceQuery(instance),
    })
  )

export const fetchNapcatSettings = async (
  instance?: string
): Promise<NapcatSettings> =>
  unwrapResponse<NapcatSettings>(
    await napcatApi.api.napcat.settings.$get({
      query: instanceQuery(instance),
    })
  )

export const updateNapcatSettings = async (
  body: NapcatSettingsUpdateBody,
  instance?: string
): Promise<NapcatSettings> =>
  unwrapResponse<NapcatSettings>(
    await napcatApi.api.napcat.settings.$put({
      query: instanceQuery(instance),
      json: body,
    })
  )

export const fetchNapcatContacts = async (
  instance?: string
): Promise<NapcatContactsResponse> =>
  unwrapResponse<NapcatContactsResponse>(
    await napcatApi.api.napcat.contacts.$get({
      query: instanceQuery(instance),
    })
  )

export const fetchNapcatMessages = async (
  query: NapcatMessagesQuery
): Promise<NapcatMessagesResponse> =>
  unwrapResponse<NapcatMessagesResponse>(
    await napcatApi.api.napcat.messages.$get({
      query: {
        ...instanceQuery(query.instance),
        type: query.type,
        targetId: query.targetId,
        count: String(query.count),
      },
    })
  )

export const sendNapcatMessage = async (
  body: NapcatSendMessageBody,
  instance?: string
): Promise<NapcatSendMessageResponse> =>
  unwrapResponse<NapcatSendMessageResponse>(
    await napcatApi.api.napcat.messages.$post({
      query: instanceQuery(instance),
      json: body,
    })
  )

export const generateNapcatAiReply = async (
  body: NapcatAiReplyBody,
  instance?: string
): Promise<NapcatAiReplyResponse> =>
  unwrapResponse<NapcatAiReplyResponse>(
    await napcatApi.api.napcat["ai-reply"].$post({
      query: instanceQuery(instance),
      json: body,
    })
  )
