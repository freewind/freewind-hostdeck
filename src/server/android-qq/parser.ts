import type {
  AndroidQqBounds,
  AndroidQqChatItem,
  AndroidQqMessage,
  AndroidQqScreenKind,
} from "@shared/api-contract"

export type UiNode = {
  text: string
  contentDesc: string
  resourceId: string
  className: string
  bounds: AndroidQqBounds | null
}

const decodeXmlEntities = (value: string): string =>
  value
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) =>
      String.fromCodePoint(Number.parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_m, dec) =>
      String.fromCodePoint(Number.parseInt(dec, 10))
    )

const getAttr = (attrs: string, name: string): string => {
  const match = attrs.match(new RegExp(`${name}="([^"]*)"`))
  return match ? decodeXmlEntities(match[1]) : ""
}

export const parseBounds = (raw: string): AndroidQqBounds | null => {
  const match = raw.match(/^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/)
  if (!match) return null
  const left = Number(match[1])
  const top = Number(match[2])
  const right = Number(match[3])
  const bottom = Number(match[4])
  return {
    left,
    top,
    right,
    bottom,
    cx: Math.round((left + right) / 2),
    cy: Math.round((top + bottom) / 2),
  }
}

/** 轻量正则解析 uiautomator XML 节点，无额外 XML 依赖。 */
export const parseUiNodes = (rawXml: string): UiNode[] => {
  const start = rawXml.indexOf("<?xml")
  const xml = start >= 0 ? rawXml.slice(start) : rawXml
  const nodes: UiNode[] = []
  const regex = /<node\s+([^>]*?)\/?>/g
  let match = regex.exec(xml)
  while (match !== null) {
    const attrs = match[1]
    nodes.push({
      text: getAttr(attrs, "text"),
      contentDesc: getAttr(attrs, "content-desc"),
      resourceId: getAttr(attrs, "resource-id"),
      className: getAttr(attrs, "class"),
      bounds: parseBounds(getAttr(attrs, "bounds")),
    })
    match = regex.exec(xml)
  }
  return nodes
}

export const findNodeById = (
  nodes: UiNode[],
  resourceId: string
): UiNode | null =>
  nodes.find((node) => node.resourceId === resourceId && node.bounds) ?? null

export const findNodeByText = (
  nodes: UiNode[],
  text: string,
  resourceId?: string
): UiNode | null =>
  nodes.find(
    (node) =>
      node.text === text &&
      (!resourceId || node.resourceId === resourceId) &&
      node.bounds
  ) ?? null

export const detectScreen = (nodes: UiNode[]): AndroidQqScreenKind => {
  if (
    nodes.some(
      (n) =>
        n.resourceId === "com.tencent.mobileqq:id/input" ||
        n.resourceId === "com.tencent.mobileqq:id/send_btn"
    )
  ) {
    return "chat"
  }
  const hasTabBar = nodes.some(
    (n) => n.resourceId === "com.tencent.mobileqq:id/kbi" && n.text === "联系人"
  )
  if (hasTabBar) {
    const inContacts = nodes.some(
      (n) =>
        n.resourceId === "com.tencent.mobileqq:id/ivTitleName" &&
        n.text === "联系人"
    )
    return inContacts ? "home_contacts" : "home_messages"
  }
  if (
    nodes.some(
      (n) =>
        n.resourceId === "com.tencent.mobileqq:id/title" &&
        (n.text === "联系人" || n.text.includes("搜索综合结果"))
    )
  ) {
    return "search"
  }
  return "other"
}

export const parseChatTitle = (nodes: UiNode[]): string | null => {
  const titleNode = findNodeById(nodes, "com.tencent.mobileqq:id/1u_")
  return titleNode?.text.trim() || null
}

export const parseRecentChats = (nodes: UiNode[]): AndroidQqChatItem[] => {
  const items: AndroidQqChatItem[] = []
  for (const node of nodes) {
    if (
      node.resourceId !== "com.tencent.mobileqq:id/aua" ||
      !node.contentDesc ||
      !node.bounds
    ) {
      continue
    }
    const raw = node.contentDesc
    const pinned = raw.includes("置顶聊天")
    const muted = raw.includes("消息免打扰")
    const unreadMatch = raw.match(/有(\d+)条未读/)
    const parts = raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
    const title = parts[0] ?? ""
    if (!title) continue
    // 剔除标题、状态标记与未读描述后，取最后一段像时间的文本和剩余预览。
    const body = parts
      .slice(1)
      .filter(
        (s) =>
          s !== "置顶聊天" && s !== "消息免打扰" && !/^有\d+条未读$/.test(s)
      )
    const time =
      [...body]
        .reverse()
        .find((s) => /\d{1,2}:\d{2}|昨天|前天|\d{1,2}\/\d{1,2}/.test(s)) ?? ""
    const preview = body.filter((s) => s !== time).join(" ")
    items.push({
      title,
      preview,
      time,
      unread: unreadMatch ? unreadMatch[1] : null,
      pinned,
      muted,
      bounds: node.bounds,
    })
  }
  return items
}

export const parseGroups = (nodes: UiNode[]): string[] => {
  const seen = new Set<string>()
  const groups: string[] = []
  for (const node of nodes) {
    if (node.resourceId !== "com.tencent.mobileqq:id/text1") continue
    const name = node.text.trim()
    if (!name || seen.has(name)) continue
    seen.add(name)
    groups.push(name)
  }
  return groups
}

const isTimestampText = (text: string): boolean =>
  /^(今天|昨天|前天)?\s*\d{1,2}:\d{2}$/.test(text.trim()) ||
  /^\d{1,2}月\d{1,2}日/.test(text.trim())

export const parseMessages = (nodes: UiNode[]): AndroidQqMessage[] => {
  const avatars = nodes.filter(
    (n) => n.bounds && n.contentDesc.endsWith("资料卡")
  )
  const timestamps = nodes.filter(
    (n) =>
      n.bounds &&
      !n.resourceId &&
      n.text &&
      isTimestampText(n.text) &&
      n.bounds.cx > 300 &&
      n.bounds.cx < 780
  )
  const bubbles = nodes.filter(
    (n) =>
      n.resourceId === "com.tencent.mobileqq:id/mio" &&
      n.bounds &&
      n.text.trim().length > 0
  )

  return bubbles.map((bubble, index) => {
    const b = bubble.bounds as AndroidQqBounds
    // 找与气泡 Y 范围最接近的头像（决定发送者及左右方向）。
    let bestAvatar: UiNode | null = null
    let bestDist = 180
    for (const av of avatars) {
      const ab = av.bounds as AndroidQqBounds
      const dist = Math.abs(ab.cy - b.cy)
      const topDist = Math.abs(ab.top - b.top)
      const effective = Math.min(dist, topDist)
      if (effective < bestDist) {
        bestDist = effective
        bestAvatar = av
      }
    }
    const isSelf = bestAvatar
      ? bestAvatar.contentDesc === "我的资料卡"
      : b.right >= 900 && b.left > 180
    const sender = bestAvatar
      ? isSelf
        ? "我"
        : bestAvatar.contentDesc.replace(/的资料卡$/, "") || "对方"
      : isSelf
        ? "我"
        : "对方"

    const nearestTime = timestamps
      .filter((t) => (t.bounds as AndroidQqBounds).bottom <= b.top + 10)
      .sort(
        (a, c) =>
          (c.bounds as AndroidQqBounds).bottom -
          (a.bounds as AndroidQqBounds).bottom
      )[0]

    return {
      index,
      sender,
      isSelf,
      time: nearestTime ? nearestTime.text.trim() : null,
      text: bubble.text.replace(/\n+$/, ""),
      bounds: b,
    }
  })
}

/** 从搜索结果页找出第一条联系人/群聊结果中心坐标。 */
export const findFirstSearchResultBounds = (
  nodes: UiNode[]
): AndroidQqBounds | null => {
  const header = nodes.find(
    (n) =>
      n.resourceId === "com.tencent.mobileqq:id/title" &&
      (n.text === "联系人" || n.text === "群聊") &&
      n.bounds
  )
  const minTop = header?.bounds ? header.bounds.bottom : 240
  const candidate = nodes.find(
    (n) =>
      n.resourceId === "com.tencent.mobileqq:id/title" &&
      n.bounds &&
      n.bounds.top >= minTop &&
      n.bounds.top < 1100 &&
      n.text &&
      !n.text.includes("搜索综合结果") &&
      n.text !== "联系人" &&
      n.text !== "群聊"
  )
  return candidate?.bounds ?? null
}
