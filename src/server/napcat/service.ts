import { PublicOperationError } from "@server/common/public-error"
import type {
  NapcatAutoLoginResponse,
  NapcatContactsResponse,
  NapcatFriend,
  NapcatGroup,
  NapcatMessage,
  NapcatMessagesQuery,
  NapcatMessagesResponse,
  NapcatSendMessageBody,
  NapcatSendMessageResponse,
  NapcatSettings,
  NapcatStatusResponse,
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
    try {
      status = await callOnebotApi<RawStatus>(settings, "get_status")
    } catch {
      // 忽略 get_status 失败，只要 get_login_info 成功即视为连通。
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
      online: typeof status?.online === "boolean" ? status.online : true,
      good: typeof status?.good === "boolean" ? status.good : true,
      error: null,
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

export const sendNapcatChatMessage = async (
  body: NapcatSendMessageBody,
  store: NapcatStore = getNapcatStore(),
  rawInstance?: string | null
): Promise<NapcatSendMessageResponse> => {
  const instance = normalizeNapcatInstance(rawInstance)
  const container = await store.resolveContainer(instance)
  const settings = store.getSettings(instance, container)
  const res =
    body.type === "private"
      ? await callOnebotApi<{ message_id?: number | string }>(
          settings,
          "send_private_msg",
          {
            user_id: Number(body.targetId),
            message: body.message,
          }
        )
      : await callOnebotApi<{ message_id?: number | string }>(
          settings,
          "send_group_msg",
          {
            group_id: Number(body.targetId),
            message: body.message,
          }
        )

  return {
    messageId: res?.message_id !== undefined ? String(res.message_id) : null,
    type: body.type,
    targetId: body.targetId,
    sentAt: Date.now(),
    text: body.message,
  }
}
