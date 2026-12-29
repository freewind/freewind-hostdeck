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
const scopedNapcatApis = new Map<string, typeof napcatApi>()

const getNapcatApi = (hostId?: string) => {
  if (!hostId) return napcatApi
  let client = scopedNapcatApis.get(hostId)
  if (!client) {
    client = createDomainClient<"napcat">(hostId)
    scopedNapcatApis.set(hostId, client)
  }
  return client
}

const instanceQuery = (instance?: string) => (instance ? { instance } : {})

export const fetchNapcatInstances = async (
  hostId?: string
): Promise<NapcatInstancesResponse> =>
  unwrapResponse<NapcatInstancesResponse>(
    await getNapcatApi(hostId).api.napcat.instances.$get()
  )

export const fetchNapcatStatus = async (
  instance?: string,
  hostId?: string
): Promise<NapcatStatusResponse> =>
  unwrapResponse<NapcatStatusResponse>(
    await getNapcatApi(hostId).api.napcat.status.$get({
      query: instanceQuery(instance),
    })
  )

export const enableNapcatAutoLogin = async (
  instance?: string,
  hostId?: string
): Promise<NapcatAutoLoginResponse> =>
  unwrapResponse<NapcatAutoLoginResponse>(
    await getNapcatApi(hostId).api.napcat["auto-login"].$post({
      query: instanceQuery(instance),
    })
  )

export const fetchNapcatSettings = async (
  instance?: string,
  hostId?: string
): Promise<NapcatSettings> =>
  unwrapResponse<NapcatSettings>(
    await getNapcatApi(hostId).api.napcat.settings.$get({
      query: instanceQuery(instance),
    })
  )

export const updateNapcatSettings = async (
  body: NapcatSettingsUpdateBody,
  instance?: string,
  hostId?: string
): Promise<NapcatSettings> =>
  unwrapResponse<NapcatSettings>(
    await getNapcatApi(hostId).api.napcat.settings.$put({
      query: instanceQuery(instance),
      json: body,
    })
  )

export const fetchNapcatContacts = async (
  instance?: string,
  hostId?: string
): Promise<NapcatContactsResponse> =>
  unwrapResponse<NapcatContactsResponse>(
    await getNapcatApi(hostId).api.napcat.contacts.$get({
      query: instanceQuery(instance),
    })
  )

export const fetchNapcatMessages = async (
  query: NapcatMessagesQuery,
  hostId?: string
): Promise<NapcatMessagesResponse> =>
  unwrapResponse<NapcatMessagesResponse>(
    await getNapcatApi(hostId).api.napcat.messages.$get({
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
  instance?: string,
  hostId?: string
): Promise<NapcatSendMessageResponse> =>
  unwrapResponse<NapcatSendMessageResponse>(
    await getNapcatApi(hostId).api.napcat.messages.$post({
      query: instanceQuery(instance),
      json: body,
    })
  )

export const generateNapcatAiReply = async (
  body: NapcatAiReplyBody,
  instance?: string,
  hostId?: string
): Promise<NapcatAiReplyResponse> =>
  unwrapResponse<NapcatAiReplyResponse>(
    await getNapcatApi(hostId).api.napcat["ai-reply"].$post({
      query: instanceQuery(instance),
      json: body,
    })
  )
