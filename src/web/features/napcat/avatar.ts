import type { NapcatChatType } from "@shared/api-contract"

export type QqAvatarSize = 40 | 100 | 140 | 640

const DIGITS_ONLY = /^\d+$/

/**
 * 构造腾讯官方 qlogo 头像直链。
 * OneBot11 的 get_login_info / get_friend_list / get_group_list 通常不返回头像 URL，
 * 直接按 QQ 号或群号拼接官方 CDN 地址即可加载真实头像。
 */
export const getQqAvatarUrl = (
  type: NapcatChatType,
  id: string | null | undefined,
  size: QqAvatarSize = 100
): string | null => {
  const trimmed = id?.trim() ?? ""
  if (!DIGITS_ONLY.test(trimmed)) return null
  if (type === "group") {
    return `https://p.qlogo.cn/gh/${trimmed}/${trimmed}/${size}`
  }
  return `https://q1.qlogo.cn/g?b=qq&nk=${trimmed}&s=${size}`
}

/** 判断指定会话条目是否为当前机器人实例自身登录的 QQ 号。 */
export const isSelfAccount = (
  type: NapcatChatType,
  targetId: string | null | undefined,
  selfId: string | null | undefined
): boolean => {
  if (type !== "private") return false
  const normalizedTarget = targetId?.trim() ?? ""
  const normalizedSelf = selfId?.trim() ?? ""
  return (
    DIGITS_ONLY.test(normalizedTarget) &&
    DIGITS_ONLY.test(normalizedSelf) &&
    normalizedTarget === normalizedSelf
  )
}

/** 头像加载前或失败时的兜底文本（优先取显示名首字）。 */
export const getAvatarFallbackText = (
  name: string,
  id?: string | null
): string => {
  const trimmedName = name.trim()
  if (trimmedName) {
    return Array.from(trimmedName)[0]?.toUpperCase() ?? "?"
  }
  const trimmedId = id?.trim() ?? ""
  if (trimmedId) {
    return trimmedId.slice(-2)
  }
  return "?"
}
