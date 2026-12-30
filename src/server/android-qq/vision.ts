import {
  computeTextSimilarity,
  isItemInRegion,
  normalizeOcrText,
} from "@server/ocr/utils"
import type { OcrRegion, OcrTextItem } from "@shared/api-contract"

const SEARCH_SKIP_LABELS = new Set([
  "联系人",
  "群聊",
  "最常使用",
  "全部",
  "用户",
  "网络查找",
  "搜索综合结果",
  "聊天记录",
  "查看更多",
  "更多",
  "更多联系人",
  "更多群聊",
  "功能",
  "公众号",
  "频道",
  "小程序",
  "表情",
  "机器人",
  "ai搜索",
  "al搜索",
  "已添加",
  "取消",
  "搜索",
  "语音输入",
  "按住说话",
])

const HEADER_REGION: OcrRegion = {
  left: 0.1,
  top: 0.025,
  right: 0.88,
  bottom: 0.12,
}

const BOTTOM_REGION: OcrRegion = {
  left: 0,
  top: 0.55,
  right: 1,
  bottom: 1,
}

const HOME_CHAT_LIST_REGION: OcrRegion = {
  left: 0.12,
  top: 0.18,
  right: 0.82,
  bottom: 0.87,
}

const isPureClockOrStatus = (text: string): boolean => {
  const t = text.trim()
  if (!t) return true
  if (/^\d{1,2}:\d{2}$/.test(t)) return true
  if (/^\d{1,3}%$/.test(t)) return true
  if (/^[<>〈〉≤≥|•·\-—_+]+$/.test(t)) return true
  if (/^(在线|离线|wifi|WiFi|4G|5G)[〉>]*$/i.test(t)) return true
  return false
}

const isSearchNoiseLine = (raw: string): boolean => {
  const trimmed = raw.trim()
  if (!trimmed) return true
  const norm = normalizeOcrText(trimmed)
  if (!norm || SEARCH_SKIP_LABELS.has(norm)) return true
  if (trimmed.includes("搜索综合结果")) return true
  if (/^(搜索[:：]|找人\/找群|找人\/群)/.test(trimmed)) return true
  // Apple Vision 常把放大镜/AI 图标误识为开头的 Q / © / O
  if (/^[qQ©○◯●◎]\s+/.test(trimmed)) return true
  // QQ 号搜索的分组标题形如「23246779- 用户」「123456- 群聊」
  if (/[-—]\s*(用户|群聊|频道|小程序|表情|机器人|联系人)$/.test(trimmed)) {
    return true
  }
  if (/^更多[〉>]*$/.test(trimmed)) return true
  return false
}

/** 从屏幕顶部标题栏提取聊天对象名称（去掉时间/电量/单字符图标噪声）。 */
export const extractHeaderTitle = (
  items: OcrTextItem[],
  width: number,
  height: number
): string | null => {
  const headerItems = items
    .filter((item) => isItemInRegion(item, width, height, HEADER_REGION))
    .filter((item) => !isPureClockOrStatus(item.text))
    .filter((item) => !item.text.trim().includes("搜索综合结果"))
    .sort((a, b) => a.bounds.cy - b.bounds.cy || a.bounds.left - b.bounds.left)

  if (headerItems.length === 0) return null
  // 同一水平行优先选状态栏之下的标题行（避免把顶部时间/运营商拼进来）。
  const lowerHeader = headerItems.filter(
    (item) => item.bounds.cy >= height * 0.055
  )
  const pool = lowerHeader.length > 0 ? lowerHeader : headerItems
  const mainY = pool[0].bounds.cy
  const sameRow = pool
    .filter(
      (item) => Math.abs(item.bounds.cy - mainY) <= Math.max(24, height * 0.02)
    )
    .sort((a, b) => a.bounds.left - b.bounds.left)
  const joined = sameRow
    .map((item) => item.text.trim())
    .join(" ")
    .trim()
  return joined || null
}

/** 基于底部区域 OCR 文字判断当前是否处于 QQ 聊天页（不把资料页「发消息」误判为聊天页）。 */
export const isChatScreenByOcr = (
  items: OcrTextItem[],
  width: number,
  height: number
): boolean => {
  const bottomTexts = items
    .filter((item) => isItemInRegion(item, width, height, BOTTOM_REGION))
    .map((item) => normalizeOcrText(item.text))
  return bottomTexts.some(
    (text) =>
      text === "发送" ||
      text.includes("按住说话") ||
      text.includes("请输入消息") ||
      text.includes("发送消息")
  )
}

/** 在指定归一化区域内按标签精确/包含匹配按钮并返回像素坐标。 */
export const findButtonByOcr = (
  items: OcrTextItem[],
  width: number,
  height: number,
  labels: readonly string[],
  region?: OcrRegion
): OcrTextItem | null => {
  const normalizedLabels = labels.map(normalizeOcrText).filter(Boolean)
  let best: OcrTextItem | null = null
  let bestScore = -1
  for (const item of items) {
    if (region && !isItemInRegion(item, width, height, region)) continue
    const norm = normalizeOcrText(item.text)
    if (!norm) continue
    for (const label of normalizedLabels) {
      if (norm === label) {
        const s = 2 + item.score
        if (s > bestScore) {
          best = item
          bestScore = s
        }
      } else if (norm.includes(label) && norm.length <= label.length + 3) {
        const s = 1 + item.score
        if (s > bestScore) {
          best = item
          bestScore = s
        }
      }
    }
  }
  return best
}

/** 在 QQ「消息」首页列表中直接查找可见的最近联系人/群聊（命中即可一步点击进入）。 */
export const findHomeRecentChatByOcr = (
  items: OcrTextItem[],
  width: number,
  height: number,
  query: string
): OcrTextItem | null => {
  const normQuery = normalizeOcrText(query)
  if (!normQuery || /^\d{5,15}$/.test(normQuery)) return null

  let best: OcrTextItem | null = null
  let bestScore = 0
  for (const item of items) {
    if (!isItemInRegion(item, width, height, HOME_CHAT_LIST_REGION)) continue
    const text = item.text.trim()
    if (isPureClockOrStatus(text) || isSearchNoiseLine(text)) continue
    const normText = normalizeOcrText(text)
    if (
      normText === normQuery ||
      (normText.startsWith(normQuery) &&
        normText.length <= normQuery.length + 6)
    ) {
      const score = computeTextSimilarity(text, query)
      if (score >= 0.8 && score > bestScore) {
        best = item
        bestScore = score
      }
    }
  }
  return best
}

/**
 * 在搜索结果页中按关键词匹配目标联系人/群聊行。
 * 注意：QQ 的「最常使用」列表里，「联系人」/「群聊」是名称下方的副标题，不能用作 minTop！
 */
export const findSearchResultByOcr = (
  items: OcrTextItem[],
  _width: number,
  height: number,
  query: string
): { item: OcrTextItem; score: number } | null => {
  const normQuery = normalizeOcrText(query)
  if (!normQuery) return null

  const minTop = Math.round(height * 0.12)
  // 若页面上有「搜索综合结果」或软键盘提示（「语音输入」「按住说话」），只在其上方查找真实联系人/群聊。
  let maxBottom = Math.round(height * 0.88)
  const stopLine = items.find((item) => {
    const t = item.text.trim()
    return (
      item.bounds.top > minTop &&
      (t.includes("搜索综合结果") ||
        t.includes("语音输入") ||
        t.includes("按住说话"))
    )
  })
  if (stopLine) {
    maxBottom = Math.min(maxBottom, stopLine.bounds.top - 4)
  }

  let best: OcrTextItem | null = null
  let bestScore = 0
  for (const item of items) {
    if (item.bounds.top < minTop || item.bounds.bottom > maxBottom) continue
    if (isSearchNoiseLine(item.text)) continue
    const sim = computeTextSimilarity(item.text, query)
    // 略偏爱靠上的结果（通常最相关）。
    const rankBoost = (1 - item.bounds.top / Math.max(1, height)) * 0.05
    const total = sim + rankBoost
    if (sim >= 0.55 && total > bestScore) {
      best = item
      bestScore = total
    }
  }

  return best ? { item: best, score: Math.min(1, bestScore) } : null
}

/** 校验聊天顶部标题是否与目标群名/联系人一致（兼容截断省略号与人数后缀）。 */
export const doesChatTitleMatch = (
  actualTitle: string | null | undefined,
  expectedTarget: string
): { matched: boolean; score: number } => {
  const expected = normalizeOcrText(expectedTarget)
  if (!expected) return { matched: true, score: 1 }
  if (!actualTitle?.trim()) return { matched: false, score: 0 }
  const score = computeTextSimilarity(actualTitle, expectedTarget)
  return { matched: score >= 0.6, score }
}
