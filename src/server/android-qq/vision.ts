import {
  computeTextSimilarity,
  isItemInRegion,
  normalizeOcrText,
} from "@server/ocr/utils"
import type { OcrRegion, OcrTextItem } from "@shared/api-contract"

const SEARCH_SKIP_LABELS = new Set([
  "联系人",
  "群聊",
  "网络查找",
  "搜索综合结果",
  "聊天记录",
  "查看更多",
  "更多联系人",
  "更多群聊",
  "功能",
  "公众号",
  "取消",
  "搜索",
])

const HEADER_REGION: OcrRegion = {
  left: 0.12,
  top: 0.025,
  right: 0.88,
  bottom: 0.13,
}

const BOTTOM_REGION: OcrRegion = {
  left: 0,
  top: 0.55,
  right: 1,
  bottom: 1,
}

const isPureClockOrStatus = (text: string): boolean => {
  const t = text.trim()
  if (!t) return true
  if (/^\d{1,2}:\d{2}$/.test(t)) return true
  if (/^\d{1,3}%$/.test(t)) return true
  if (/^[<>≤≥|•·\-—_]+$/.test(t)) return true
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
    .sort((a, b) => a.bounds.cy - b.bounds.cy || a.bounds.left - b.bounds.left)

  if (headerItems.length === 0) return null
  // 同一水平行优先选最靠中间且字数最像标题的一行（跳过状态栏顶部小字）。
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

/** 基于底部区域 OCR 文字判断当前是否处于 QQ 聊天页。 */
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
      text.includes("发消息") ||
      text.includes("请输入")
  )
}

/** 在指定归一化区域内按标签精确/包含匹配按钮并返像素坐标。 */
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

/** 在搜索结果页中按关键词匹配目标联系人/群聊行（跳过输入框与分组标题）。 */
export const findSearchResultByOcr = (
  items: OcrTextItem[],
  _width: number,
  height: number,
  query: string
): { item: OcrTextItem; score: number } | null => {
  const normQuery = normalizeOcrText(query)
  if (!normQuery) return null

  // 找到「联系人」或「群聊」分组标题的下界，避免误点顶部的搜索输入框文本。
  let minTop = Math.round(height * 0.13)
  const sectionHeader = items.find((item) => {
    const t = normalizeOcrText(item.text)
    return (
      item.bounds.top >= height * 0.1 &&
      item.bounds.top <= height * 0.4 &&
      (t === "联系人" || t === "群聊")
    )
  })
  if (sectionHeader) {
    minTop = sectionHeader.bounds.bottom + 4
  }

  let best: OcrTextItem | null = null
  let bestScore = 0
  for (const item of items) {
    if (item.bounds.top < minTop || item.bounds.bottom > height * 0.88) continue
    const normText = normalizeOcrText(item.text)
    if (!normText || SEARCH_SKIP_LABELS.has(normText)) continue
    if (normText.startsWith("搜索:") || normText.startsWith("找人/找群")) {
      continue
    }
    const sim = computeTextSimilarity(item.text, query)
    // 稍微偏爱靠上方的匹配项（通常第一条最相关）。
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
