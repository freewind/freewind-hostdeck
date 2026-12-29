import type {
  NapcatAiReplyBody,
  NapcatAiReplyResponse,
  NapcatAutoLoginResponse,
  NapcatContactsResponse,
  NapcatGroupInfoResponse,
  NapcatGroupMembersResponse,
  NapcatInstancesResponse,
  NapcatMessagesQuery,
  NapcatMessagesResponse,
  NapcatOnlineStatusCode,
  NapcatProfileResponse,
  NapcatSendMessageBody,
  NapcatSendMessageResponse,
  NapcatSettings,
  NapcatSettingsUpdateBody,
  NapcatStatusResponse,
  NapcatUpdateProfileBody,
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

export const recallNapcatMessage = async (
  messageId: string,
  instance?: string,
  hostId?: string
): Promise<{ message: string }> =>
  unwrapResponse<{ message: string }>(
    await getNapcatApi(hostId).api.napcat.messages.recall.$post({
      query: instanceQuery(instance),
      json: { messageId },
    })
  )

export const fetchNapcatProfile = async (
  userId?: string,
  instance?: string,
  hostId?: string
): Promise<NapcatProfileResponse> =>
  unwrapResponse<NapcatProfileResponse>(
    await getNapcatApi(hostId).api.napcat.profile.$get({
      query: {
        ...instanceQuery(instance),
        ...(userId ? { userId } : {}),
      },
    })
  )

export const updateNapcatProfile = async (
  body: NapcatUpdateProfileBody,
  instance?: string,
  hostId?: string
): Promise<{ message: string }> =>
  unwrapResponse<{ message: string }>(
    await getNapcatApi(hostId).api.napcat.profile.$put({
      query: instanceQuery(instance),
      json: body,
    })
  )

export const updateNapcatAvatar = async (
  file: string,
  instance?: string,
  hostId?: string
): Promise<{ message: string }> =>
  unwrapResponse<{ message: string }>(
    await getNapcatApi(hostId).api.napcat.profile.avatar.$post({
      query: instanceQuery(instance),
      json: { file },
    })
  )

export const setNapcatOnlineStatus = async (
  status: NapcatOnlineStatusCode,
  instance?: string,
  hostId?: string
): Promise<{ message: string }> =>
  unwrapResponse<{ message: string }>(
    await getNapcatApi(hostId).api.napcat.profile["online-status"].$post({
      query: instanceQuery(instance),
      json: { status },
    })
  )

export const setNapcatFriendRemark = async (
  userId: string,
  remark: string,
  instance?: string,
  hostId?: string
): Promise<{ message: string }> =>
  unwrapResponse<{ message: string }>(
    await getNapcatApi(hostId).api.napcat.friends.remark.$put({
      query: instanceQuery(instance),
      json: { userId, remark },
    })
  )

export const fetchNapcatGroupInfo = async (
  groupId: string,
  instance?: string,
  hostId?: string
): Promise<NapcatGroupInfoResponse> =>
  unwrapResponse<NapcatGroupInfoResponse>(
    await getNapcatApi(hostId).api.napcat.groups[":groupId"].$get({
      param: { groupId },
      query: instanceQuery(instance),
    })
  )

export const setNapcatGroupName = async (
  groupId: string,
  groupName: string,
  instance?: string,
  hostId?: string
): Promise<{ message: string }> =>
  unwrapResponse<{ message: string }>(
    await getNapcatApi(hostId).api.napcat.groups[":groupId"].name.$put({
      param: { groupId },
      query: instanceQuery(instance),
      json: { groupName },
    })
  )

export const setNapcatGroupWholeBan = async (
  groupId: string,
  enable: boolean,
  instance?: string,
  hostId?: string
): Promise<{ message: string }> =>
  unwrapResponse<{ message: string }>(
    await getNapcatApi(hostId).api.napcat.groups[":groupId"]["whole-ban"].$put({
      param: { groupId },
      query: instanceQuery(instance),
      json: { enable },
    })
  )

export const sendNapcatGroupNotice = async (
  groupId: string,
  content: string,
  instance?: string,
  hostId?: string
): Promise<{ message: string }> =>
  unwrapResponse<{ message: string }>(
    await getNapcatApi(hostId).api.napcat.groups[":groupId"].notices.$post({
      param: { groupId },
      query: instanceQuery(instance),
      json: { content },
    })
  )

export const leaveNapcatGroup = async (
  groupId: string,
  isDismiss = false,
  instance?: string,
  hostId?: string
): Promise<{ message: string }> =>
  unwrapResponse<{ message: string }>(
    await getNapcatApi(hostId).api.napcat.groups[":groupId"].leave.$post({
      param: { groupId },
      query: instanceQuery(instance),
      json: { isDismiss },
    })
  )

export const fetchNapcatGroupMembers = async (
  groupId: string,
  instance?: string,
  hostId?: string
): Promise<NapcatGroupMembersResponse> =>
  unwrapResponse<NapcatGroupMembersResponse>(
    await getNapcatApi(hostId).api.napcat.groups[":groupId"].members.$get({
      param: { groupId },
      query: instanceQuery(instance),
    })
  )

export const setNapcatGroupCard = async (
  groupId: string,
  userId: string,
  card: string,
  instance?: string,
  hostId?: string
): Promise<{ message: string }> =>
  unwrapResponse<{ message: string }>(
    await getNapcatApi(hostId).api.napcat.groups[":groupId"].members[
      ":userId"
    ].card.$put({
      param: { groupId, userId },
      query: instanceQuery(instance),
      json: { card },
    })
  )

export const setNapcatGroupBan = async (
  groupId: string,
  userId: string,
  duration: number,
  instance?: string,
  hostId?: string
): Promise<{ message: string }> =>
  unwrapResponse<{ message: string }>(
    await getNapcatApi(hostId).api.napcat.groups[":groupId"].members[
      ":userId"
    ].ban.$post({
      param: { groupId, userId },
      query: instanceQuery(instance),
      json: { duration },
    })
  )

export const setNapcatGroupAdmin = async (
  groupId: string,
  userId: string,
  enable: boolean,
  instance?: string,
  hostId?: string
): Promise<{ message: string }> =>
  unwrapResponse<{ message: string }>(
    await getNapcatApi(hostId).api.napcat.groups[":groupId"].members[
      ":userId"
    ].admin.$put({
      param: { groupId, userId },
      query: instanceQuery(instance),
      json: { enable },
    })
  )

export const kickNapcatGroupMember = async (
  groupId: string,
  userId: string,
  rejectAddRequest = false,
  instance?: string,
  hostId?: string
): Promise<{ message: string }> =>
  unwrapResponse<{ message: string }>(
    await getNapcatApi(hostId).api.napcat.groups[":groupId"].members[
      ":userId"
    ].kick.$post({
      param: { groupId, userId },
      query: instanceQuery(instance),
      json: { rejectAddRequest },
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
