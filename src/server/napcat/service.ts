import { logduck } from "@server/common/logduck/client"
import { PublicOperationError } from "@server/common/public-error"
import type {
  NapcatAutoLoginResponse,
  NapcatContactsResponse,
  NapcatFriend,
  NapcatGroup,
  NapcatGroupInfoResponse,
  NapcatGroupMember,
  NapcatGroupMemberRole,
  NapcatGroupMembersResponse,
  NapcatGroupNotice,
  NapcatMessage,
  NapcatMessagesQuery,
  NapcatMessagesResponse,
  NapcatOnlineStatusCode,
  NapcatProfileResponse,
  NapcatSendMessageBody,
  NapcatSendMessageResponse,
  NapcatSettings,
  NapcatStatusResponse,
  NapcatUpdateProfileBody,
} from "@shared/api-contract"
import { napcatWsListener } from "./listener"
import {
  getNapcatStore,
  type NapcatStore,
  normalizeNapcatInstance,
  readWebUiAutoLoginAccount,
  writeWebUiAutoLoginAccount,
} from "./store"

const REQUEST_TIMEOUT_MS = 10_000

type OnebotEnvelope<T> = {
  status?: string
  retcode?: number
  data?: T
  message?: string
  wording?: string
}

type RawLoginInfo = {
  user_id?: number | string
  nickname?: string
}

type RawStatus = {
  online?: boolean
  good?: boolean
}

type RawFriend = {
  user_id?: number | string
  nickname?: string
  remark?: string
}

type RawGroup = {
  group_id?: number | string
  group_name?: string
  member_count?: number
  max_member_count?: number
}

type RawMessageSegment = {
  type?: string
  data?: Record<string, unknown>
}

type RawHistoryMessage = {
  message_id?: number | string
  time?: number
  user_id?: number | string
  sender?: {
    user_id?: number | string
    nickname?: string
    card?: string
  }
  raw_message?: string
  message?: string | RawMessageSegment[]
}

export const extractMessageText = (
  message: string | RawMessageSegment[] | undefined,
  rawMessage?: string
): string => {
  if (Array.isArray(message)) {
    const parts: string[] = []
    for (const seg of message) {
      if (seg.type === "text" && typeof seg.data?.text === "string") {
        parts.push(seg.data.text)
      } else if (seg.type === "image") {
        parts.push("[图片]")
      } else if (seg.type === "face") {
        parts.push("[表情]")
      } else if (seg.type === "record") {
        parts.push("[语音]")
      } else if (seg.type === "video") {
        parts.push("[视频]")
      } else if (seg.type === "at") {
        const qq = seg.data?.qq
        parts.push(qq === "all" ? "@全体成员" : `@${String(qq ?? "")}`)
      } else if (seg.type === "reply") {
        parts.push("[回复] ")
      } else if (seg.type === "file") {
        parts.push(
          typeof seg.data?.file === "string"
            ? `[文件: ${seg.data.file}]`
            : "[文件]"
        )
      } else if (seg.type) {
        parts.push(`[${seg.type}]`)
      }
    }
    const joined = parts.join("").trim()
    if (joined) return joined
  }
  if (typeof message === "string" && message.trim()) return message.trim()
  if (typeof rawMessage === "string" && rawMessage.trim()) {
    return rawMessage.trim()
  }
  return "[空消息]"
}

export const callOnebotApi = async <T>(
  settings: NapcatSettings,
  action: string,
  params: Record<string, unknown> = {}
): Promise<T> => {
  const url = `${settings.baseUrl}/${action}`
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  }
  if (settings.accessToken) {
    headers.Authorization = `Bearer ${settings.accessToken}`
  }

  let response: Response
  try {
    response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(params),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new PublicOperationError(
      409,
      `无法连接 NapCat OneBot11 接口（${settings.baseUrl}）：${detail}`
    )
  }

  if (response.status === 401 || response.status === 403) {
    throw new PublicOperationError(
      409,
      "NapCat OneBot11 鉴权失败，请检查 Access Token 是否一致"
    )
  }
  if (!response.ok) {
    throw new PublicOperationError(
      409,
      `NapCat OneBot11 请求失败（HTTP ${response.status}）`
    )
  }

  const envelope = (await response.json()) as OnebotEnvelope<T>
  if (envelope.status === "failed" || (envelope.retcode ?? 0) !== 0) {
    const reason =
      envelope.wording || envelope.message || `retcode=${envelope.retcode}`
    throw new PublicOperationError(409, `NapCat 接口返回错误：${reason}`)
  }
  return envelope.data as T
}

export const readNapcatStatus = async (
  store: NapcatStore = getNapcatStore(),
  rawInstance?: string | null
): Promise<NapcatStatusResponse> => {
  const instance = normalizeNapcatInstance(rawInstance)
  const container = await store.resolveContainer(instance)
  const settings = store.getSettings(instance, container)
  const runtime = store.getRuntimeInfo(instance, container)
  const autoLoginAccount = readWebUiAutoLoginAccount(runtime.instanceDir)
  const wsStatus = napcatWsListener.getStatus(instance)
  try {
    const loginInfo = await callOnebotApi<RawLoginInfo>(
      settings,
      "get_login_info"
    )
    let status: RawStatus | null = null
    let statusError: string | null = null
    try {
      status = await callOnebotApi<RawStatus>(settings, "get_status")
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      statusError = `get_status 查询失败：${detail}`
      logduck.warn(`NapCat(${instance}) get_status 失败：${detail}`, {
        tag: "napcat",
        extra: { instance },
      })
    }
    return {
      instance,
      sampledAt: Date.now(),
      baseUrl: settings.baseUrl,
      source: settings.source,
      connected: true,
      wsConnected: wsStatus.wsConnected,
      wsError: wsStatus.wsError,
      selfId:
        loginInfo.user_id !== undefined ? String(loginInfo.user_id) : null,
      nickname: loginInfo.nickname ?? null,
      online: typeof status?.online === "boolean" ? status.online : null,
      good: typeof status?.good === "boolean" ? status.good : null,
      error: statusError,
      instanceDir: runtime.instanceDir,
      webUiUrl: runtime.webUiUrl,
      autoLoginAccount,
    }
  } catch (error) {
    return {
      instance,
      sampledAt: Date.now(),
      baseUrl: settings.baseUrl,
      source: settings.source,
      connected: false,
      wsConnected: wsStatus.wsConnected,
      wsError: wsStatus.wsError,
      selfId: null,
      nickname: null,
      online: null,
      good: null,
      error: error instanceof Error ? error.message : String(error),
      instanceDir: runtime.instanceDir,
      webUiUrl: runtime.webUiUrl,
      autoLoginAccount,
    }
  }
}

export const enableNapcatAutoLogin = async (
  store: NapcatStore = getNapcatStore(),
  rawInstance?: string | null
): Promise<NapcatAutoLoginResponse> => {
  const instance = normalizeNapcatInstance(rawInstance)
  const container = await store.resolveContainer(instance)
  const settings = store.getSettings(instance, container)
  const runtime = store.getRuntimeInfo(instance, container)
  if (!runtime.instanceDir) {
    throw new PublicOperationError(
      409,
      `未定位到 ${instance} 的配置目录，无法写入 webui.json`
    )
  }
  const loginInfo = await callOnebotApi<RawLoginInfo>(
    settings,
    "get_login_info"
  )
  const selfId =
    loginInfo.user_id !== undefined ? String(loginInfo.user_id).trim() : ""
  if (!/^\d+$/.test(selfId)) {
    throw new PublicOperationError(409, "未获取到有效的在线 QQ 号")
  }
  writeWebUiAutoLoginAccount(runtime.instanceDir, selfId)
  return {
    instance,
    autoLoginAccount: selfId,
    message: `已为 QQ ${selfId} 启用重启自动登录（下次容器重启生效）`,
  }
}

export const readNapcatContacts = async (
  store: NapcatStore = getNapcatStore(),
  rawInstance?: string | null
): Promise<NapcatContactsResponse> => {
  const instance = normalizeNapcatInstance(rawInstance)
  const container = await store.resolveContainer(instance)
  const settings = store.getSettings(instance, container)
  const [rawFriends, rawGroups] = await Promise.all([
    callOnebotApi<RawFriend[]>(settings, "get_friend_list"),
    callOnebotApi<RawGroup[]>(settings, "get_group_list"),
  ])

  const friends: NapcatFriend[] = (Array.isArray(rawFriends) ? rawFriends : [])
    .filter((item) => item.user_id !== undefined)
    .map((item) => ({
      userId: String(item.user_id),
      nickname: item.nickname ?? "",
      remark: item.remark ?? "",
    }))

  const groups: NapcatGroup[] = (Array.isArray(rawGroups) ? rawGroups : [])
    .filter((item) => item.group_id !== undefined)
    .map((item) => ({
      groupId: String(item.group_id),
      groupName: item.group_name ?? "",
      memberCount:
        typeof item.member_count === "number" ? item.member_count : null,
      maxMemberCount:
        typeof item.max_member_count === "number"
          ? item.max_member_count
          : null,
    }))

  return {
    sampledAt: Date.now(),
    friends,
    groups,
  }
}

const normalizeHistoryMessages = (
  rawMessages: RawHistoryMessage[],
  selfId: string | null
): NapcatMessage[] =>
  rawMessages
    .map((item, idx) => {
      const senderId = String(item.sender?.user_id ?? item.user_id ?? "")
      const senderName =
        item.sender?.card?.trim() || item.sender?.nickname?.trim() || senderId
      const rawTime = typeof item.time === "number" ? item.time : 0
      const timeMs = rawTime > 10_000_000_000 ? rawTime : rawTime * 1000
      return {
        messageId:
          item.message_id !== undefined
            ? String(item.message_id)
            : `idx-${idx}`,
        time: timeMs,
        senderId,
        senderName,
        isSelf: selfId !== null && senderId === selfId,
        text: extractMessageText(item.message, item.raw_message),
      }
    })
    .sort((a, b) => a.time - b.time)

export const readNapcatMessages = async (
  query: NapcatMessagesQuery,
  store: NapcatStore = getNapcatStore(),
  rawInstance?: string | null
): Promise<NapcatMessagesResponse> => {
  const instance = normalizeNapcatInstance(rawInstance ?? query.instance)
  const container = await store.resolveContainer(instance)
  const settings = store.getSettings(instance, container)
  const loginInfo = await callOnebotApi<RawLoginInfo>(
    settings,
    "get_login_info"
  )
  const selfId =
    loginInfo.user_id !== undefined ? String(loginInfo.user_id) : null

  try {
    const data =
      query.type === "private"
        ? await callOnebotApi<{ messages?: RawHistoryMessage[] }>(
            settings,
            "get_friend_msg_history",
            {
              user_id: Number(query.targetId),
              count: query.count,
            }
          )
        : await callOnebotApi<{ messages?: RawHistoryMessage[] }>(
            settings,
            "get_group_msg_history",
            {
              group_id: Number(query.targetId),
              count: query.count,
            }
          )
    const list = Array.isArray(data?.messages) ? data.messages : []
    return {
      sampledAt: Date.now(),
      type: query.type,
      targetId: query.targetId,
      messages: normalizeHistoryMessages(list, selfId),
      note: null,
    }
  } catch (error) {
    return {
      sampledAt: Date.now(),
      type: query.type,
      targetId: query.targetId,
      messages: [],
      note:
        error instanceof Error
          ? `暂无法读取历史消息：${error.message}`
          : "暂无法读取历史消息",
    }
  }
}

type RawGroupInfo = {
  group_id?: number | string
  group_name?: string
  member_count?: number
  max_member_count?: number
}

type RawGroupNotice = {
  notice_id?: string | number
  sender_id?: string | number
  publish_time?: number
  message?: {
    text?: string
  }
}

type RawGroupMember = {
  user_id?: number | string
  nickname?: string
  card?: string
  role?: string
  title?: string
  join_time?: number
  last_sent_time?: number
  shut_up_timestamp?: number
}

type RawStrangerInfo = {
  user_id?: number | string
  nickname?: string
  long_nick?: string
  personal_note?: string
  sign?: string
  sex?: string | number
  age?: number
  qid?: string
  level?: number
  qqLevel?: number
}

const toTimeMs = (rawTime: number | undefined): number | null => {
  if (typeof rawTime !== "number" || rawTime <= 0) return null
  return rawTime > 10_000_000_000 ? rawTime : rawTime * 1000
}

const normalizeSex = (
  sex: string | number | undefined
): "unknown" | "male" | "female" => {
  if (sex === 1 || sex === "male") return "male"
  if (sex === 2 || sex === "female") return "female"
  return "unknown"
}

const normalizeGroupRole = (
  role: string | undefined
): NapcatGroupMemberRole => {
  if (role === "owner") return "owner"
  if (role === "admin") return "admin"
  return "member"
}

export const buildOutgoingMessagePayload = (
  body: NapcatSendMessageBody
): string | RawMessageSegment[] => {
  const hasReply = Boolean(body.replyToMessageId)
  const atIds =
    body.type === "group" && body.atUserIds
      ? Array.from(new Set(body.atUserIds.filter(Boolean)))
      : []
  const hasImage = Boolean(body.image)

  if (!hasReply && atIds.length === 0 && !hasImage) {
    return body.message
  }

  const segments: RawMessageSegment[] = []
  if (body.replyToMessageId) {
    segments.push({ type: "reply", data: { id: body.replyToMessageId } })
  }
  for (const qq of atIds) {
    segments.push({ type: "at", data: { qq } })
  }
  if (body.message) {
    segments.push({
      type: "text",
      data: { text: atIds.length > 0 ? ` ${body.message}` : body.message },
    })
  }
  if (body.image) {
    segments.push({ type: "image", data: { file: body.image } })
  }
  return segments
}

const resolveNapcatSettings = async (
  store: NapcatStore,
  rawInstance?: string | null
): Promise<NapcatSettings> => {
  const instance = normalizeNapcatInstance(rawInstance)
  const container = await store.resolveContainer(instance)
  return store.getSettings(instance, container)
}

export const sendNapcatChatMessage = async (
  body: NapcatSendMessageBody,
  store: NapcatStore = getNapcatStore(),
  rawInstance?: string | null
): Promise<NapcatSendMessageResponse> => {
  const settings = await resolveNapcatSettings(store, rawInstance)
  const payload = buildOutgoingMessagePayload(body)
  const res =
    body.type === "private"
      ? await callOnebotApi<{ message_id?: number | string }>(
          settings,
          "send_private_msg",
          {
            user_id: Number(body.targetId),
            message: payload,
          }
        )
      : await callOnebotApi<{ message_id?: number | string }>(
          settings,
          "send_group_msg",
          {
            group_id: Number(body.targetId),
            message: payload,
          }
        )

  const summary = body.message || (body.image ? "[图片]" : "")
  return {
    messageId: res?.message_id !== undefined ? String(res.message_id) : null,
    type: body.type,
    targetId: body.targetId,
    sentAt: Date.now(),
    text: summary,
  }
}

export const recallNapcatMessage = async (
  messageId: string,
  store: NapcatStore = getNapcatStore(),
  rawInstance?: string | null
): Promise<{ message: string }> => {
  const settings = await resolveNapcatSettings(store, rawInstance)
  await callOnebotApi(settings, "delete_msg", {
    message_id: Number(messageId),
  })
  return { message: "消息已撤回" }
}

export const readNapcatProfile = async (
  userId?: string,
  store: NapcatStore = getNapcatStore(),
  rawInstance?: string | null
): Promise<NapcatProfileResponse> => {
  const settings = await resolveNapcatSettings(store, rawInstance)
  let targetId = userId?.trim() ?? ""
  if (!targetId) {
    const loginInfo = await callOnebotApi<RawLoginInfo>(
      settings,
      "get_login_info"
    )
    targetId =
      loginInfo.user_id !== undefined ? String(loginInfo.user_id).trim() : ""
  }
  if (!/^\d+$/.test(targetId)) {
    throw new PublicOperationError(409, "未获取到有效的 QQ 号")
  }
  const info = await callOnebotApi<RawStrangerInfo>(
    settings,
    "get_stranger_info",
    {
      user_id: Number(targetId),
      no_cache: true,
    }
  )
  const levelRaw = info.level ?? info.qqLevel
  return {
    sampledAt: Date.now(),
    userId: String(info.user_id ?? targetId),
    nickname: info.nickname ?? "",
    personalNote: info.long_nick ?? info.personal_note ?? info.sign ?? "",
    sex: normalizeSex(info.sex),
    age: typeof info.age === "number" ? info.age : null,
    qid: info.qid?.trim() ? info.qid.trim() : null,
    level: typeof levelRaw === "number" ? levelRaw : null,
  }
}

export const updateNapcatProfile = async (
  body: NapcatUpdateProfileBody,
  store: NapcatStore = getNapcatStore(),
  rawInstance?: string | null
): Promise<{ message: string }> => {
  const settings = await resolveNapcatSettings(store, rawInstance)
  await callOnebotApi(settings, "set_qq_profile", {
    nickname: body.nickname,
    personal_note: body.personalNote,
    sex: body.sex,
  })
  return { message: "个人资料已更新" }
}

export const updateNapcatAvatar = async (
  file: string,
  store: NapcatStore = getNapcatStore(),
  rawInstance?: string | null
): Promise<{ message: string }> => {
  const settings = await resolveNapcatSettings(store, rawInstance)
  await callOnebotApi(settings, "set_qq_avatar", { file })
  return { message: "QQ 头像已更新" }
}

export const setNapcatOnlineStatus = async (
  status: NapcatOnlineStatusCode,
  store: NapcatStore = getNapcatStore(),
  rawInstance?: string | null
): Promise<{ message: string }> => {
  const settings = await resolveNapcatSettings(store, rawInstance)
  await callOnebotApi(settings, "set_online_status", {
    status,
    ext_status: 0,
  })
  return { message: "在线状态已更新" }
}

export const setNapcatFriendRemark = async (
  userId: string,
  remark: string,
  store: NapcatStore = getNapcatStore(),
  rawInstance?: string | null
): Promise<{ message: string }> => {
  const settings = await resolveNapcatSettings(store, rawInstance)
  await callOnebotApi(settings, "set_friend_remark", {
    user_id: Number(userId),
    remark,
  })
  return { message: remark ? "好友备注已更新" : "好友备注已清除" }
}

export const readNapcatGroupInfo = async (
  groupId: string,
  store: NapcatStore = getNapcatStore(),
  rawInstance?: string | null
): Promise<NapcatGroupInfoResponse> => {
  const settings = await resolveNapcatSettings(store, rawInstance)
  const info = await callOnebotApi<RawGroupInfo>(settings, "get_group_info", {
    group_id: Number(groupId),
    no_cache: true,
  })
  let notices: NapcatGroupNotice[] = []
  let noticesNote: string | null = null
  try {
    const rawNotices = await callOnebotApi<RawGroupNotice[]>(
      settings,
      "_get_group_notice",
      { group_id: Number(groupId) }
    )
    notices = (Array.isArray(rawNotices) ? rawNotices : [])
      .map((item, idx) => ({
        noticeId:
          item.notice_id !== undefined ? String(item.notice_id) : `n-${idx}`,
        senderId: item.sender_id !== undefined ? String(item.sender_id) : "",
        publishTime: toTimeMs(item.publish_time) ?? 0,
        text: item.message?.text?.trim() ?? "",
      }))
      .sort((a, b) => b.publishTime - a.publishTime)
  } catch (error) {
    noticesNote =
      error instanceof Error
        ? `暂无法读取群公告：${error.message}`
        : "暂无法读取群公告"
  }
  return {
    sampledAt: Date.now(),
    groupId: String(info.group_id ?? groupId),
    groupName: info.group_name ?? "",
    memberCount:
      typeof info.member_count === "number" ? info.member_count : null,
    maxMemberCount:
      typeof info.max_member_count === "number" ? info.max_member_count : null,
    notices,
    noticesNote,
  }
}

export const setNapcatGroupName = async (
  groupId: string,
  groupName: string,
  store: NapcatStore = getNapcatStore(),
  rawInstance?: string | null
): Promise<{ message: string }> => {
  const settings = await resolveNapcatSettings(store, rawInstance)
  await callOnebotApi(settings, "set_group_name", {
    group_id: Number(groupId),
    group_name: groupName,
  })
  return { message: "群名已修改" }
}

export const setNapcatGroupWholeBan = async (
  groupId: string,
  enable: boolean,
  store: NapcatStore = getNapcatStore(),
  rawInstance?: string | null
): Promise<{ message: string }> => {
  const settings = await resolveNapcatSettings(store, rawInstance)
  await callOnebotApi(settings, "set_group_whole_ban", {
    group_id: Number(groupId),
    enable,
  })
  return { message: enable ? "已开启全员禁言" : "已关闭全员禁言" }
}

export const sendNapcatGroupNotice = async (
  groupId: string,
  content: string,
  store: NapcatStore = getNapcatStore(),
  rawInstance?: string | null
): Promise<{ message: string }> => {
  const settings = await resolveNapcatSettings(store, rawInstance)
  await callOnebotApi(settings, "_send_group_notice", {
    group_id: Number(groupId),
    content,
  })
  return { message: "群公告已发布" }
}

export const leaveNapcatGroup = async (
  groupId: string,
  isDismiss: boolean,
  store: NapcatStore = getNapcatStore(),
  rawInstance?: string | null
): Promise<{ message: string }> => {
  const settings = await resolveNapcatSettings(store, rawInstance)
  await callOnebotApi(settings, "set_group_leave", {
    group_id: Number(groupId),
    is_dismiss: isDismiss,
  })
  return { message: isDismiss ? "群聊已解散" : "已退出群聊" }
}

export const readNapcatGroupMembers = async (
  groupId: string,
  store: NapcatStore = getNapcatStore(),
  rawInstance?: string | null
): Promise<NapcatGroupMembersResponse> => {
  const settings = await resolveNapcatSettings(store, rawInstance)
  const rawMembers = await callOnebotApi<RawGroupMember[]>(
    settings,
    "get_group_member_list",
    {
      group_id: Number(groupId),
      no_cache: true,
    }
  )
  const roleWeight: Record<NapcatGroupMemberRole, number> = {
    owner: 0,
    admin: 1,
    member: 2,
  }
  const members: NapcatGroupMember[] = (
    Array.isArray(rawMembers) ? rawMembers : []
  )
    .filter((item) => item.user_id !== undefined)
    .map((item) => ({
      userId: String(item.user_id),
      nickname: item.nickname ?? "",
      card: item.card ?? "",
      role: normalizeGroupRole(item.role),
      title: item.title ?? "",
      joinTime: toTimeMs(item.join_time),
      lastSentTime: toTimeMs(item.last_sent_time),
      shutUpTimestamp: toTimeMs(item.shut_up_timestamp),
    }))
    .sort((a, b) => {
      const diff = roleWeight[a.role] - roleWeight[b.role]
      if (diff !== 0) return diff
      return (a.card || a.nickname || a.userId).localeCompare(
        b.card || b.nickname || b.userId,
        "zh-CN"
      )
    })

  return {
    sampledAt: Date.now(),
    groupId,
    members,
  }
}

export const setNapcatGroupCard = async (
  groupId: string,
  userId: string,
  card: string,
  store: NapcatStore = getNapcatStore(),
  rawInstance?: string | null
): Promise<{ message: string }> => {
  const settings = await resolveNapcatSettings(store, rawInstance)
  await callOnebotApi(settings, "set_group_card", {
    group_id: Number(groupId),
    user_id: Number(userId),
    card,
  })
  return { message: card ? "群名片已更新" : "群名片已清除" }
}

export const setNapcatGroupBan = async (
  groupId: string,
  userId: string,
  duration: number,
  store: NapcatStore = getNapcatStore(),
  rawInstance?: string | null
): Promise<{ message: string }> => {
  const settings = await resolveNapcatSettings(store, rawInstance)
  await callOnebotApi(settings, "set_group_ban", {
    group_id: Number(groupId),
    user_id: Number(userId),
    duration,
  })
  return { message: duration === 0 ? "已解除禁言" : "已禁言该成员" }
}

export const setNapcatGroupAdmin = async (
  groupId: string,
  userId: string,
  enable: boolean,
  store: NapcatStore = getNapcatStore(),
  rawInstance?: string | null
): Promise<{ message: string }> => {
  const settings = await resolveNapcatSettings(store, rawInstance)
  await callOnebotApi(settings, "set_group_admin", {
    group_id: Number(groupId),
    user_id: Number(userId),
    enable,
  })
  return { message: enable ? "已设为管理员" : "已取消管理员" }
}

export const kickNapcatGroupMember = async (
  groupId: string,
  userId: string,
  rejectAddRequest: boolean,
  store: NapcatStore = getNapcatStore(),
  rawInstance?: string | null
): Promise<{ message: string }> => {
  const settings = await resolveNapcatSettings(store, rawInstance)
  await callOnebotApi(settings, "set_group_kick", {
    group_id: Number(groupId),
    user_id: Number(userId),
    reject_add_request: rejectAddRequest,
  })
  return { message: "已将该成员移出群聊" }
}
