import { PublicOperationError } from "@server/common/public-error"

const MOBILE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"

export type ParsedDouyinShare = {
  awemeId: string
  shareUrl: string
  author: string
  desc: string
  duration: number | null
  coverUrl: string | null
  width: number | null
  height: number | null
  playUrl: string
}

type RawBitRateEntry = {
  bit_rate?: number
  play_addr?: {
    url_list?: string[]
    width?: number
    height?: number
  }
}

type RawAwemeItem = {
  aweme_id?: string
  desc?: string
  duration?: number
  author?: { nickname?: string }
  share_info?: { share_url?: string }
  video?: {
    duration?: number
    width?: number
    height?: number
    cover?: { url_list?: string[] }
    play_addr?: { url_list?: string[]; width?: number; height?: number }
    bit_rate?: RawBitRateEntry[]
  }
}

const normalizeDurationSec = (raw: unknown): number | null => {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) {
    return null
  }
  return raw > 1000 ? raw / 1000 : raw
}

const pickBestPlayUrl = (
  video: RawAwemeItem["video"]
): { playUrl: string; width: number | null; height: number | null } => {
  const candidates = (video?.bit_rate ?? [])
    .filter((b) => (b.play_addr?.url_list?.length ?? 0) > 0)
    .sort((a, b) => (b.bit_rate ?? 0) - (a.bit_rate ?? 0))

  const best = candidates[0]
  const rawUrl =
    best?.play_addr?.url_list?.[0] ?? video?.play_addr?.url_list?.[0] ?? ""
  const width =
    typeof best?.play_addr?.width === "number"
      ? best.play_addr.width
      : typeof video?.width === "number"
        ? video.width
        : null
  const height =
    typeof best?.play_addr?.height === "number"
      ? best.play_addr.height
      : typeof video?.height === "number"
        ? video.height
        : null
  return {
    playUrl: rawUrl ? rawUrl.replace("/playwm/", "/play/") : "",
    width,
    height,
  }
}

/** 解析抖音 Web API 返回的单条 aweme 对象（收藏列表 / 作品详情通用）。 */
export const parseDouyinWebAwemeItem = (
  raw: unknown
): ParsedDouyinShare | null => {
  if (!raw || typeof raw !== "object") return null
  const item = raw as RawAwemeItem
  const awemeId = typeof item.aweme_id === "string" ? item.aweme_id.trim() : ""
  if (!awemeId) return null

  const { playUrl, width, height } = pickBestPlayUrl(item.video)
  const duration = normalizeDurationSec(item.video?.duration ?? item.duration)
  return {
    awemeId,
    shareUrl:
      item.share_info?.share_url?.trim() ||
      `https://www.douyin.com/video/${awemeId}`,
    author: item.author?.nickname?.trim() || "未知作者",
    desc: item.desc?.trim() || awemeId,
    duration,
    coverUrl: item.video?.cover?.url_list?.[0] ?? null,
    width,
    height,
    playUrl,
  }
}

/** 解析抖音 Web 收藏接口 JSON 响应（支持 listcollection 与 collects/video/list）。 */
export const parseDouyinCollectionResponse = (
  rawJson: string
): { items: ParsedDouyinShare[]; hasMore: boolean | null } => {
  let parsed: {
    aweme_list?: unknown[]
    has_more?: number | boolean
  }
  try {
    parsed = JSON.parse(rawJson) as {
      aweme_list?: unknown[]
      has_more?: number | boolean
    }
  } catch {
    return { items: [], hasMore: null }
  }
  const items: ParsedDouyinShare[] = []
  for (const entry of parsed.aweme_list ?? []) {
    const item = parseDouyinWebAwemeItem(entry)
    if (item) items.push(item)
  }
  const hasMore =
    typeof parsed.has_more === "boolean"
      ? parsed.has_more
      : typeof parsed.has_more === "number"
        ? parsed.has_more !== 0
        : null
  return { items, hasMore }
}

/** 从任意粘贴文本中提取全部抖音链接或视频 ID。 */
export const extractDouyinLinks = (text: string): string[] => {
  const results = new Set<string>()
  const urlMatches = text.match(
    /https?:\/\/(?:v\.douyin\.com|www\.iesdouyin\.com|www\.douyin\.com)\/[^\s"'<>，。；！）)]+/gi
  )
  for (const raw of urlMatches ?? []) {
    results.add(raw.trim())
  }
  if (results.size === 0) {
    const idMatches = text.match(/\b\d{18,20}\b/g)
    for (const id of idMatches ?? []) {
      results.add(`https://www.iesdouyin.com/share/video/${id}/`)
    }
  }
  return [...results]
}

/** 从分享页 HTML 的 `_ROUTER_DATA` 解析视频元数据与无水印直链。 */
export const parseDouyinRouterData = (
  html: string,
  fallbackAwemeId: string,
  shareUrl: string
): ParsedDouyinShare => {
  const match = html.match(/_ROUTER_DATA\s*=\s*(\{.*?\});?\s*<\/script>/s)
  if (!match) {
    throw new PublicOperationError(500, "未能解析抖音分享页 _ROUTER_DATA")
  }
  const root = JSON.parse(match[1]) as {
    loaderData?: Record<
      string,
      {
        videoInfoRes?: {
          item_list?: RawAwemeItem[]
        }
      }
    >
  }
  const loader = root.loaderData ?? {}
  let item: RawAwemeItem | null = null
  for (const entry of Object.values(loader)) {
    const first = entry?.videoInfoRes?.item_list?.[0]
    if (first) {
      item = first
      break
    }
  }
  if (!item) {
    throw new PublicOperationError(
      404,
      "抖音分享页未返回视频详情（可能已删除或为私密）"
    )
  }
  const awemeId = String(item.aweme_id || fallbackAwemeId)
  const urls = item.video?.play_addr?.url_list ?? []
  const rawPlayUrl = urls[0] ?? ""
  if (!rawPlayUrl) {
    throw new PublicOperationError(
      404,
      "未提取到视频播放地址（可能是图集作品）"
    )
  }
  const playUrl = rawPlayUrl.replace("/playwm/", "/play/")
  const duration = normalizeDurationSec(item.video?.duration ?? item.duration)
  return {
    awemeId,
    shareUrl: shareUrl || `https://www.iesdouyin.com/share/video/${awemeId}/`,
    author: item.author?.nickname?.trim() || "未知作者",
    desc: item.desc?.trim() || awemeId,
    duration,
    coverUrl: item.video?.cover?.url_list?.[0] ?? null,
    width: typeof item.video?.width === "number" ? item.video.width : null,
    height: typeof item.video?.height === "number" ? item.video.height : null,
    playUrl,
  }
}

export const resolveDouyinShareLink = async (
  rawInput: string
): Promise<ParsedDouyinShare> => {
  const input = rawInput.trim()
  let awemeId = ""
  const directIdMatch = input.match(/\/(?:video|note)\/(\d{15,22})/)
  if (directIdMatch) {
    awemeId = directIdMatch[1]
  } else if (/^\d{15,22}$/.test(input)) {
    awemeId = input
  }

  let canonicalShareUrl = input
  if (!awemeId) {
    const resp = await fetch(input, {
      redirect: "follow",
      headers: { "User-Agent": MOBILE_UA },
      signal: AbortSignal.timeout(20_000),
    })
    const finalUrl = resp.url || input
    const idMatch = finalUrl.match(/\/(?:video|note)\/(\d{15,22})/)
    if (!idMatch) {
      throw new PublicOperationError(400, `无法从链接解析视频 ID：${input}`)
    }
    awemeId = idMatch[1]
    canonicalShareUrl = input
  }

  const pageUrl = `https://www.iesdouyin.com/share/video/${awemeId}/`
  const pageResp = await fetch(pageUrl, {
    headers: { "User-Agent": MOBILE_UA },
    signal: AbortSignal.timeout(20_000),
  })
  if (!pageResp.ok) {
    throw new PublicOperationError(
      500,
      `请求抖音分享页失败（HTTP ${pageResp.status}）`
    )
  }
  const html = await pageResp.text()
  return parseDouyinRouterData(html, awemeId, canonicalShareUrl)
}
