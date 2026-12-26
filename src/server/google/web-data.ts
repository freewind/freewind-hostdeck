import type {
  GoogleConnectedAppItem,
  GoogleOneStorageData,
  GoogleStorageBreakdownItem,
  GoogleSubscriptionItem,
} from "@shared/api-contract"

const WEB_FETCH_TIMEOUT_MS = 12_000
const CHROME_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

const asString = (value: unknown): string | null =>
  typeof value === "string" && value.trim().length > 0 ? value.trim() : null

const parseByteNumber = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim())
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

const parsePercent = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value.trim())
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

/** 从 Google 页面 HTML 中提取指定 `AF_initDataCallback` 的 JSON 数据块。 */
export const extractAfInitDataChunk = (
  html: string,
  key: string
): unknown | null => {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const regex = new RegExp(
    `AF_initDataCallback\\(\\{key:\\s*'${escapedKey}',\\s*hash:\\s*'[^']*',\\s*data:([\\s\\S]*?),\\s*sideChannel:`
  )
  const match = html.match(regex)
  if (!match?.[1]) return null
  try {
    return JSON.parse(match[1]) as unknown
  } catch {
    return null
  }
}

export const parseGoogleOneStorageHtml = (
  html: string
): GoogleOneStorageData | null => {
  const ds1 = extractAfInitDataChunk(html, "ds:1")
  const ds0 = extractAfInitDataChunk(html, "ds:0")
  if (!Array.isArray(ds1)) return null

  const totalPair = Array.isArray(ds1[0]) ? ds1[0] : null
  const usedPair = Array.isArray(ds1[4]) ? ds1[4] : null
  const freePair = Array.isArray(ds1[13]) ? ds1[13] : null
  const totalBytes = totalPair ? parseByteNumber(totalPair[0]) : null
  const totalLabel = totalPair ? asString(totalPair[1]) : null
  const usedBytes = usedPair ? parseByteNumber(usedPair[0]) : null
  const usedLabel = usedPair ? asString(usedPair[1]) : null
  const freeBytes = freePair ? parseByteNumber(freePair[0]) : null
  const freeLabel = freePair ? asString(freePair[1]) : null
  const usedPercent = parsePercent(ds1[8])

  let planSku: string | null = null
  let planLabel: string | null = null
  if (Array.isArray(ds0) && Array.isArray(ds0[0]) && Array.isArray(ds0[0][0])) {
    planSku = asString(ds0[0][0][0])
    planLabel = asString(ds0[0][0][8])
  }

  const breakdown: GoogleStorageBreakdownItem[] = []
  if (Array.isArray(ds1[2])) {
    for (const raw of ds1[2]) {
      if (!Array.isArray(raw)) continue
      const label = asString(raw[2])
      if (!label) continue
      const sizePair = Array.isArray(raw[1]) ? raw[1] : null
      const linkHolder = Array.isArray(raw[7]) ? raw[7] : null
      const iconHolder = Array.isArray(raw[9]) ? raw[9] : null
      breakdown.push({
        label,
        description: asString(raw[3]),
        usedBytes: sizePair ? parseByteNumber(sizePair[0]) : null,
        usedLabel: sizePair ? asString(sizePair[1]) : null,
        percent: parsePercent(raw[5]),
        url: linkHolder ? asString(linkHolder[2]) : null,
        iconUrl: iconHolder ? asString(iconHolder[2]) : null,
      })
    }
  }

  const summaryMatch = html.match(
    /已使用\s*[\d.,]+\s*(?:KB|MB|GB|TB)[^<]{0,24}/
  )
  return {
    planSku,
    planLabel,
    totalBytes,
    totalLabel,
    usedBytes,
    usedLabel,
    freeBytes,
    freeLabel,
    usedPercent,
    summaryText: summaryMatch ? summaryMatch[0].trim() : null,
    breakdown,
  }
}

const parseSubscriptionGroup = (
  group: unknown,
  active: boolean
): GoogleSubscriptionItem[] => {
  if (!Array.isArray(group)) return []
  const items: GoogleSubscriptionItem[] = []
  for (const raw of group) {
    if (!Array.isArray(raw)) continue
    const appName = asString(raw[1])
    if (!appName) continue
    const details = Array.isArray(raw[2]) ? raw[2] : []
    const iconHolder = Array.isArray(raw[4]) ? raw[4] : null
    const linkHolder = Array.isArray(raw[5]) ? raw[5] : null
    items.push({
      appName,
      planName: asString(details[0]),
      statusText: asString(details[1]),
      iconUrl: iconHolder ? asString(iconHolder[2]) : null,
      manageUrl: linkHolder ? asString(linkHolder[2]) : null,
      active,
    })
  }
  return items
}

export const parseGoogleSubscriptionsHtml = (
  html: string
): GoogleSubscriptionItem[] | null => {
  const ds1 = extractAfInitDataChunk(html, "ds:1")
  if (!Array.isArray(ds1)) return null
  // ds:1[2] 为当前/续费中订阅，ds:1[1] 为已过期订阅
  const active = parseSubscriptionGroup(ds1[2], true)
  const inactive = parseSubscriptionGroup(ds1[1], false)
  return [...active, ...inactive]
}

export const parseGoogleConnectionsHtml = (
  html: string
): GoogleConnectedAppItem[] | null => {
  const ds0 = extractAfInitDataChunk(html, "ds:0")
  if (!Array.isArray(ds0) || !Array.isArray(ds0[0])) return null
  const apps: GoogleConnectedAppItem[] = []
  for (const raw of ds0[0]) {
    if (!Array.isArray(raw)) continue
    const name = asString(raw[0])
    if (!name) continue
    apps.push({
      name,
      iconUrl: asString(raw[1]),
    })
  }
  return apps
}

type WebFetchResult<T> = {
  ok: boolean
  status: number | null
  error: string | null
  url: string
  data: T | null
}

const fetchGoogleHtml = async <T>(
  fetchFn: typeof fetch,
  url: string,
  cookieHeader: string,
  parser: (html: string) => T | null,
  label: string
): Promise<WebFetchResult<T>> => {
  try {
    const response = await fetchFn(url, {
      headers: {
        Cookie: cookieHeader,
        "User-Agent": CHROME_USER_AGENT,
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(WEB_FETCH_TIMEOUT_MS),
    })
    if (response.status >= 300 && response.status < 400) {
      return {
        ok: false,
        status: response.status,
        error: `${label} 重定向到登录页，当前会话可能无权访问或已过期`,
        url,
        data: null,
      }
    }
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error: `${label} 返回 HTTP ${response.status}`,
        url,
        data: null,
      }
    }
    const html = await response.text()
    const data = parser(html)
    if (data === null) {
      return {
        ok: false,
        status: response.status,
        error: `未能从 ${label} 页面解析出结构化数据`,
        url,
        data: null,
      }
    }
    return {
      ok: true,
      status: response.status,
      error: null,
      url,
      data,
    }
  } catch (error) {
    return {
      ok: false,
      status: null,
      error:
        error instanceof Error && error.name === "TimeoutError"
          ? `请求 ${label} 超时`
          : `请求 ${label} 失败`,
      url,
      data: null,
    }
  }
}

export const fetchGoogleOneStorage = (
  fetchFn: typeof fetch,
  sessionIndex: number,
  cookieHeader: string
): Promise<WebFetchResult<GoogleOneStorageData>> =>
  fetchGoogleHtml(
    fetchFn,
    `https://one.google.com/u/${sessionIndex}/storage?hl=zh-CN`,
    cookieHeader,
    parseGoogleOneStorageHtml,
    "Google One 存储空间"
  )

export const fetchGoogleSubscriptions = (
  fetchFn: typeof fetch,
  sessionIndex: number,
  cookieHeader: string
): Promise<WebFetchResult<GoogleSubscriptionItem[]>> =>
  fetchGoogleHtml(
    fetchFn,
    `https://myaccount.google.com/u/${sessionIndex}/subscriptions?hl=zh-CN`,
    cookieHeader,
    parseGoogleSubscriptionsHtml,
    "Google 订阅"
  )

export const fetchGoogleConnections = (
  fetchFn: typeof fetch,
  sessionIndex: number,
  cookieHeader: string
): Promise<WebFetchResult<GoogleConnectedAppItem[]>> =>
  fetchGoogleHtml(
    fetchFn,
    `https://myaccount.google.com/u/${sessionIndex}/connections?hl=zh-CN`,
    cookieHeader,
    parseGoogleConnectionsHtml,
    "第三方关联应用"
  )
