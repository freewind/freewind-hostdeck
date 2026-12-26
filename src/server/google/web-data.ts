import type {
  GoogleConnectedAppItem,
  GoogleLocationLanguageData,
  GoogleOneStorageData,
  GooglePaymentsCardGroup,
  GooglePaymentsData,
  GoogleProfileFieldItem,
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

const readNested = (root: unknown, indices: readonly number[]): unknown => {
  let cursor: unknown = root
  for (const idx of indices) {
    if (!Array.isArray(cursor)) return undefined
    cursor = cursor[idx]
  }
  return cursor
}

const KNOWN_PROFILE_ROUTES = [
  "profile/name",
  "gender",
  "phone",
  "birthday",
  "language",
  "address/home",
  "address/work",
  "email",
  "signinoptions/password",
] as const

export const parseGooglePersonalInfoHtml = (
  html: string
): GoogleProfileFieldItem[] | null => {
  const ds0 = extractAfInitDataChunk(html, "ds:0")
  if (!ds0) return null
  const list = readNested(ds0, [0, 1, 2, 0, 3, 4, 0, 0])
  if (!Array.isArray(list)) return null

  const fields: GoogleProfileFieldItem[] = []
  for (const row of list) {
    if (!Array.isArray(row)) continue
    const title = asString(row[0]) ?? asString(readNested(row, [4, 0, 0]))
    const value = asString(readNested(row, [4, 0, 2, 0, 0, 0]))
    if (!title || !value) continue
    const serialized = JSON.stringify(row)
    const route =
      KNOWN_PROFILE_ROUTES.find((key) => serialized.includes(`"${key}"`)) ??
      null
    fields.push({ label: title, value, route })
  }
  return fields
}

export const parseGoogleCountryAssociationHtml = (
  html: string
): {
  associatedCountry: string | null
  detectedCountry: string | null
} | null => {
  const ds0 = extractAfInitDataChunk(html, "ds:0")
  if (!Array.isArray(ds0)) return null
  return {
    associatedCountry: asString(ds0[1]),
    detectedCountry: asString(ds0[4]),
  }
}

export const parseGoogleLanguagesHtml = (
  html: string
): GoogleLocationLanguageData["languages"] | null => {
  const ds2 = extractAfInitDataChunk(html, "ds:2")
  if (!Array.isArray(ds2)) return null
  const list = ds2[15]
  if (!Array.isArray(list)) return []
  const languages: GoogleLocationLanguageData["languages"] = []
  for (const entry of list) {
    if (!Array.isArray(entry) || !Array.isArray(entry[0])) continue
    const langInfo = entry[0]
    const name = asString(langInfo[1])
    if (!name) continue
    const regionInfo = Array.isArray(entry[2]) ? entry[2] : null
    languages.push({
      name,
      code: asString(langInfo[2]),
      region: regionInfo ? asString(regionInfo[1]) : null,
    })
  }
  return languages
}

const collectShortStrings = (
  node: unknown,
  depth: number,
  out: string[]
): void => {
  if (depth > 5 || out.length >= 24) return
  if (typeof node === "string") {
    const trimmed = node.trim()
    if (
      trimmed.length > 0 &&
      trimmed.length < 100 &&
      !/^https?:/.test(trimmed) &&
      !/^\/\//.test(trimmed) &&
      !/^\d+$/.test(trimmed) &&
      !/^profile\//.test(trimmed)
    ) {
      if (!out.includes(trimmed)) out.push(trimmed)
    }
    return
  }
  if (Array.isArray(node)) {
    for (const child of node) collectShortStrings(child, depth + 1, out)
  }
}

const IGNORED_PAYMENT_LABELS = new Set([
  "添加付款方式",
  "管理付款方式",
  "管理订阅",
  "查看全部",
  "Google Play 余额",
])

export const parseGooglePaymentsHtml = (
  html: string,
  sessionIndex: number
): GooglePaymentsData | null => {
  const ds0 = extractAfInitDataChunk(html, "ds:0")
  if (!ds0) return null

  const groups: GooglePaymentsCardGroup[] = []
  const seenTitles = new Set<string>()

  const walk = (node: unknown): void => {
    if (!Array.isArray(node)) return
    if (
      typeof node[0] === "string" &&
      node[0].length > 1 &&
      node[0].length < 36 &&
      (node[1] === null || typeof node[1] === "string") &&
      Array.isArray(node[4])
    ) {
      const title = node[0].trim()
      if (
        !seenTitles.has(title) &&
        /支付|付款|钱包|余额|订阅|订单|Play/.test(title)
      ) {
        const items: string[] = []
        collectShortStrings(node[4], 0, items)
        if (items.length > 0) {
          seenTitles.add(title)
          groups.push({ title, items })
        }
      }
    }
    for (const child of node) walk(child)
  }
  walk(ds0)

  const paymentMethods: string[] = []
  let playBalance: string | null = null
  for (const group of groups) {
    if (/支付方式|付款方式/.test(group.title)) {
      for (const item of group.items) {
        if (IGNORED_PAYMENT_LABELS.has(item)) continue
        if (/^余额[:：]/.test(item)) {
          playBalance = item.replace(/^余额[:：]\s*/, "").trim()
          continue
        }
        if (!paymentMethods.includes(item)) paymentMethods.push(item)
      }
    }
  }

  return {
    paymentMethods,
    playBalance,
    groups,
    manageUrl: `https://payments.google.com/gp/w/u/${sessionIndex}/home/paymentmethods?hl=zh-CN`,
  }
}

export const fetchGooglePersonalInfo = (
  fetchFn: typeof fetch,
  sessionIndex: number,
  cookieHeader: string
): Promise<WebFetchResult<GoogleProfileFieldItem[]>> =>
  fetchGoogleHtml(
    fetchFn,
    `https://myaccount.google.com/u/${sessionIndex}/personal-info?hl=zh-CN`,
    cookieHeader,
    parseGooglePersonalInfoHtml,
    "个人资料"
  )

export const fetchGoogleLocationLanguage = async (
  fetchFn: typeof fetch,
  sessionIndex: number,
  policiesCookieHeader: string,
  myAccountCookieHeader: string
): Promise<WebFetchResult<GoogleLocationLanguageData>> => {
  const countryUrl = `https://policies.google.com/u/${sessionIndex}/country-association-form?hl=zh-CN`
  const languageUrl = `https://myaccount.google.com/u/${sessionIndex}/language?hl=zh-CN`

  const [countryRes, languageRes] = await Promise.all([
    fetchGoogleHtml(
      fetchFn,
      countryUrl,
      policiesCookieHeader,
      parseGoogleCountryAssociationHtml,
      "账号关联地区"
    ),
    fetchGoogleHtml(
      fetchFn,
      languageUrl,
      myAccountCookieHeader,
      parseGoogleLanguagesHtml,
      "语言设置"
    ),
  ])

  const ok = countryRes.ok || languageRes.ok
  const notes = [
    countryRes.ok ? null : countryRes.error,
    languageRes.ok ? null : languageRes.error,
  ].filter((item): item is string => Boolean(item))

  return {
    ok,
    status: countryRes.status ?? languageRes.status,
    error: ok ? null : notes.join("；") || "读取地区与语言失败",
    url: countryUrl,
    data: {
      associatedCountry: countryRes.data?.associatedCountry ?? null,
      detectedCountry: countryRes.data?.detectedCountry ?? null,
      countrySourceUrl: countryUrl,
      languageSourceUrl: languageUrl,
      languages: languageRes.data ?? [],
      errorNote: ok && notes.length > 0 ? notes.join("；") : null,
    },
  }
}

export const fetchGooglePayments = (
  fetchFn: typeof fetch,
  sessionIndex: number,
  cookieHeader: string
): Promise<WebFetchResult<GooglePaymentsData>> =>
  fetchGoogleHtml(
    fetchFn,
    `https://myaccount.google.com/u/${sessionIndex}/payments-and-subscriptions?hl=zh-CN`,
    cookieHeader,
    (html) => parseGooglePaymentsHtml(html, sessionIndex),
    "钱包与支付"
  )
