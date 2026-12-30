import type { OcrRegion, OcrTextItem } from "@shared/api-contract"

/** 统一规范化待匹配文本：去空白、去末尾省略号、去括号人数后缀与零宽字符。 */
export const normalizeOcrText = (raw: string): string =>
  raw
    .replaceAll(/[\u200b-\u200f\ufeff]/g, "")
    .replaceAll(/\(\d{1,4}\)|（\d{1,4}）/g, "")
    .replaceAll(/[.…·•\-—_]+$/g, "")
    .replaceAll(/\s+/g, "")
    .toLowerCase()
    .trim()

/** 判断某个 OCR 文字块中心点是否落在归一化区域 [0,1] 内。 */
export const isItemInRegion = (
  item: OcrTextItem,
  width: number,
  height: number,
  region: OcrRegion
): boolean => {
  if (width <= 0 || height <= 0) return false
  const nx = item.bounds.cx / width
  const ny = item.bounds.cy / height
  return (
    nx >= region.left &&
    nx <= region.right &&
    ny >= region.top &&
    ny <= region.bottom
  )
}

export const filterOcrItemsByRegion = (
  items: OcrTextItem[],
  width: number,
  height: number,
  region?: OcrRegion
): OcrTextItem[] => {
  if (!region) return items
  return items.filter((item) => isItemInRegion(item, width, height, region))
}

/** 计算两个规范化文本的字符重合度（用于应对 Emoji/花体字被漏识的局部匹配）。 */
export const computeTextSimilarity = (a: string, b: string): number => {
  const na = normalizeOcrText(a)
  const nb = normalizeOcrText(b)
  if (!na || !nb) return 0
  if (na === nb) return 1
  if (na.includes(nb) || nb.includes(na)) {
    const shorter = Math.min(na.length, nb.length)
    const longer = Math.max(na.length, nb.length)
    return shorter >= 2 ? Math.max(0.82, shorter / longer) : 0.7
  }
  const charsA = [...na]
  const counts = new Map<string, number>()
  for (const ch of nb) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1)
  }
  let hits = 0
  for (const ch of charsA) {
    const left = counts.get(ch) ?? 0
    if (left > 0) {
      hits += 1
      counts.set(ch, left - 1)
    }
  }
  return (2 * hits) / (na.length + nb.length)
}

export const stripDataUrlPrefix = (raw: string): string => {
  const trimmed = raw.trim()
  const idx = trimmed.indexOf(",")
  if (trimmed.startsWith("data:") && idx !== -1) {
    return trimmed.slice(idx + 1).trim()
  }
  return trimmed
}

export const decodeImageBase64 = (raw: string): Buffer => {
  const payload = stripDataUrlPrefix(raw)
  return Buffer.from(payload, "base64")
}
