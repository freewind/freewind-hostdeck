import net from "node:net"
import type {
  RouteTraceHop,
  RouteTraceHopBranch,
  RouteTraceQuality,
  RouteTraceSegment,
  RouteTraceSegmentKind,
  RouteTraceSummary,
} from "@shared/api-contract"
import {
  classifySpecialIp,
  detectLineTagFromHop,
  isAsiaPacificCountry,
} from "@shared/route-trace-knowledge"

export type RawHopBranch = {
  ip: string
  hostname: string | null
  country: string | null
  countryCode: string | null
  city: string | null
  asn: string | null
  org: string | null
}

export type RawHop = {
  hop: number
  timeout: boolean
  branches: RawHopBranch[]
  rttsMs: number[]
  lossPct: number | null
  avgMs: number | null
  minMs: number | null
  maxMs: number | null
  jitterMs: number | null
}

export type ParsedTraceOutput = {
  resolvedIp: string | null
  hops: RawHop[]
  mapUrl: string | null
}

const DOMAIN_PATTERN =
  /^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)*[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/

/**
 * 严格校验 trace 目标，只接受合法 IPv4、IPv6 或域名。
 * 拒绝以 '-' 开头、含空格或 shell 元字符的输入，从根本上杜绝参数注入。
 */
export const validateTraceTarget = (
  raw: string
): { target: string; isIpv6: boolean } | null => {
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 255 || trimmed.startsWith("-")) {
    return null
  }
  const ipVersion = net.isIP(trimmed)
  if (ipVersion === 4) return { target: trimmed, isIpv6: false }
  if (ipVersion === 6) return { target: trimmed, isIpv6: true }
  if (DOMAIN_PATTERN.test(trimmed)) {
    return { target: trimmed, isIpv6: false }
  }
  return null
}

const round1 = (value: number): number => Math.round(value * 10) / 10

export const computeHopStats = (
  rttsMs: readonly number[],
  totalProbes?: number
): {
  avgMs: number | null
  minMs: number | null
  maxMs: number | null
  jitterMs: number | null
  lossPct: number | null
} => {
  const valid = rttsMs.filter((n) => Number.isFinite(n) && n >= 0)
  if (valid.length === 0) {
    return {
      avgMs: null,
      minMs: null,
      maxMs: null,
      jitterMs: null,
      lossPct: totalProbes && totalProbes > 0 ? 100 : null,
    }
  }
  const sum = valid.reduce((acc, n) => acc + n, 0)
  const avg = sum / valid.length
  const min = Math.min(...valid)
  const max = Math.max(...valid)
  let jitter: number | null = null
  if (valid.length >= 2) {
    const variance =
      valid.reduce((acc, n) => acc + (n - avg) ** 2, 0) / valid.length
    jitter = round1(Math.sqrt(variance))
  }
  const lossPct =
    totalProbes && totalProbes > 0
      ? round1(Math.max(0, ((totalProbes - valid.length) / totalProbes) * 100))
      : null
  return {
    avgMs: round1(avg),
    minMs: round1(min),
    maxMs: round1(max),
    jitterMs: jitter,
    lossPct,
  }
}

const pushUniqueBranch = (
  branches: RawHopBranch[],
  ip: string,
  hostname: string | null = null
): void => {
  const cleanIp = ip.trim()
  if (!cleanIp || branches.some((b) => b.ip === cleanIp)) return
  branches.push({
    ip: cleanIp,
    hostname,
    country: null,
    countryCode: null,
    city: null,
    asn: null,
    org: null,
  })
}

const extractMapUrl = (text: string): string | null => {
  const match = /(https?:\/\/[^\s"'<>]*nxtrace[^\s"'<>]*)/i.exec(text)
  return match?.[1] ?? null
}

/**
 * 解析 macOS / Linux `traceroute` / `traceroute6` 文本输出（支持 -n 与 ECMP 多分支换行）。
 */
export const parseTracerouteText = (stdout: string): ParsedTraceOutput => {
  const lines = stdout.split(/\r?\n/)
  let resolvedIp: string | null = null
  const hopMap = new Map<
    number,
    { branches: RawHopBranch[]; rtts: number[]; probes: number }
  >()
  let currentHop: number | null = null

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) continue

    const headerMatch = /^traceroute6?\s+to\s+\S+\s+\(([^)]+)\)/i.exec(line)
    if (headerMatch?.[1]) {
      const candidate = headerMatch[1].trim()
      if (net.isIP(candidate)) resolvedIp = candidate
      continue
    }

    const hopStart = /^(\d{1,2})\s+(.*)$/.exec(line)
    let body = line
    if (hopStart?.[1] && hopStart[2] !== undefined) {
      currentHop = Number.parseInt(hopStart[1], 10)
      body = hopStart[2]
      if (!hopMap.has(currentHop)) {
        hopMap.set(currentHop, { branches: [], rtts: [], probes: 0 })
      }
    } else if (currentHop === null) {
      continue
    }

    const bucket = hopMap.get(currentHop)
    if (!bucket) continue

    const tokens = body.split(/\s+/).filter(Boolean)
    let i = 0
    while (i < tokens.length) {
      const token = tokens[i] ?? ""
      if (token === "*") {
        bucket.probes += 1
        i += 1
        continue
      }
      if (token.startsWith("!")) {
        // ICMP 不可达标记（如 !H / !N / !X）
        i += 1
        continue
      }
      if (token === "ms") {
        i += 1
        continue
      }
      // 匹配 "12.345 ms"
      if (/^\d+(?:\.\d+)?$/.test(token) && tokens[i + 1] === "ms") {
        const ms = Number.parseFloat(token)
        if (Number.isFinite(ms)) {
          bucket.rtts.push(round1(ms))
          bucket.probes += 1
        }
        i += 2
        continue
      }
      // 匹配 "(1.2.3.4)" 或裸 IP
      const parenIp = /^\(([^)]+)\)$/.exec(token)
      if (parenIp?.[1] && net.isIP(parenIp[1])) {
        pushUniqueBranch(bucket.branches, parenIp[1])
        i += 1
        continue
      }
      if (net.isIP(token)) {
        pushUniqueBranch(bucket.branches, token)
        i += 1
        continue
      }
      // 可能是域名 + (IP)
      const nextParen = tokens[i + 1]
        ? /^\(([^)]+)\)$/.exec(tokens[i + 1] ?? "")
        : null
      if (nextParen?.[1] && net.isIP(nextParen[1])) {
        pushUniqueBranch(bucket.branches, nextParen[1], token)
        i += 2
        continue
      }
      i += 1
    }
  }

  const hops: RawHop[] = [...hopMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([hop, bucket]) => {
      const stats = computeHopStats(bucket.rtts, bucket.probes)
      const timeout = bucket.branches.length === 0 && bucket.rtts.length === 0
      return {
        hop,
        timeout,
        branches: bucket.branches,
        rttsMs: bucket.rtts,
        avgMs: stats.avgMs,
        minMs: stats.minMs,
        maxMs: stats.maxMs,
        jitterMs: stats.jitterMs,
        lossPct: timeout ? 100 : stats.lossPct,
      }
    })

  return { resolvedIp, hops, mapUrl: extractMapUrl(stdout) }
}

type MtrHub = {
  count?: number
  host?: string
  "Loss%"?: number
  Snt?: number
  Last?: number
  Avg?: number
  Best?: number
  Wrst?: number
  StDev?: number
}

/** 解析 `mtr --json` / `mtr -j` 输出。 */
export const parseMtrJson = (stdout: string): ParsedTraceOutput => {
  const parsed = JSON.parse(stdout) as {
    report?: {
      mtr?: { dst?: string }
      hubs?: MtrHub[]
    }
  }
  const dst = parsed.report?.mtr?.dst ?? null
  const hubs = parsed.report?.hubs ?? []
  const hops: RawHop[] = []
  for (const hub of hubs) {
    const hopNum =
      typeof hub.count === "number" && Number.isInteger(hub.count)
        ? hub.count
        : hops.length + 1
    const host = (hub.host ?? "").trim()
    const isUnknown = !host || host === "???"
    const branches: RawHopBranch[] = []
    if (!isUnknown && net.isIP(host)) {
      pushUniqueBranch(branches, host)
    } else if (!isUnknown) {
      pushUniqueBranch(branches, host, host)
    }
    const avg = typeof hub.Avg === "number" ? round1(hub.Avg) : null
    const min = typeof hub.Best === "number" ? round1(hub.Best) : null
    const max = typeof hub.Wrst === "number" ? round1(hub.Wrst) : null
    const jitter = typeof hub.StDev === "number" ? round1(hub.StDev) : null
    const loss = typeof hub["Loss%"] === "number" ? round1(hub["Loss%"]) : null
    const last = typeof hub.Last === "number" ? round1(hub.Last) : null
    hops.push({
      hop: hopNum,
      timeout: isUnknown,
      branches,
      rttsMs: last !== null && !isUnknown ? [last] : [],
      avgMs: isUnknown ? null : avg,
      minMs: isUnknown ? null : min,
      maxMs: isUnknown ? null : max,
      jitterMs: isUnknown ? null : jitter,
      lossPct: isUnknown ? 100 : loss,
    })
  }
  return {
    resolvedIp: dst && net.isIP(dst) ? dst : null,
    hops,
    mapUrl: null,
  }
}

type NextTraceHopJson = {
  Success?: boolean
  Address?: { IP?: string }
  Hostname?: string
  TTL?: number
  RTT?: number
  Geo?: {
    ip?: string
    asnumber?: string
    country?: string
    country_en?: string
    prov?: string
    city?: string
    owner?: string
    isp?: string
  }
}

/**
 * 解析 `nexttrace --json` 输出（同时兼容新版 JSON 对象格式和 `--raw` 管道格式）。
 */
export const parseNextTraceOutput = (stdout: string): ParsedTraceOutput => {
  const mapUrl = extractMapUrl(stdout)
  const trimmed = stdout.trim()

  // 尝试 JSON 模式（nexttrace --json）
  const jsonStart = trimmed.indexOf("{")
  if (jsonStart >= 0) {
    try {
      const parsed = JSON.parse(trimmed.slice(jsonStart)) as {
        Hops?: (NextTraceHopJson | NextTraceHopJson[])[]
        hops?: (NextTraceHopJson | NextTraceHopJson[])[]
        traceMapUrl?: string
      }
      const rawGroups = parsed.Hops ?? parsed.hops
      if (Array.isArray(rawGroups)) {
        const hops: RawHop[] = []
        let resolvedIp: string | null = null
        rawGroups.forEach((group, idx) => {
          const items = Array.isArray(group) ? group : [group]
          const branches: RawHopBranch[] = []
          const rtts: number[] = []
          let ttl = idx + 1
          let probes = 0
          for (const item of items) {
            if (!item) continue
            if (typeof item.TTL === "number" && item.TTL > 0) ttl = item.TTL
            probes += 1
            const ip = item.Address?.IP ?? item.Geo?.ip ?? ""
            const rttNs = typeof item.RTT === "number" ? item.RTT : null
            if (item.Success && rttNs !== null && rttNs >= 0) {
              // nexttrace Go time.Duration 为纳秒；若值较小则按毫秒兼容
              const ms = rttNs > 10_000 ? rttNs / 1_000_000 : rttNs
              rtts.push(round1(ms))
            }
            if (ip && net.isIP(ip) && !branches.some((b) => b.ip === ip)) {
              const rawAsn = item.Geo?.asnumber?.trim()
              const asn = rawAsn
                ? rawAsn.toUpperCase().startsWith("AS")
                  ? rawAsn.toUpperCase()
                  : `AS${rawAsn}`
                : null
              branches.push({
                ip,
                hostname: item.Hostname || null,
                country: item.Geo?.country || item.Geo?.country_en || null,
                countryCode: item.Geo?.country_en
                  ? normalizeCountryCode(item.Geo.country_en)
                  : null,
                city: item.Geo?.city || item.Geo?.prov || null,
                asn,
                org: item.Geo?.owner || item.Geo?.isp || null,
              })
              resolvedIp = ip
            }
          }
          const stats = computeHopStats(rtts, probes)
          const timeout = branches.length === 0
          hops.push({
            hop: ttl,
            timeout,
            branches,
            rttsMs: rtts,
            avgMs: stats.avgMs,
            minMs: stats.minMs,
            maxMs: stats.maxMs,
            jitterMs: stats.jitterMs,
            lossPct: timeout ? 100 : stats.lossPct,
          })
        })
        return {
          resolvedIp,
          hops,
          mapUrl: parsed.traceMapUrl ?? mapUrl,
        }
      }
    } catch {
      // 不是 JSON，继续尝试 --raw 管道格式
    }
  }

  // 解析 nexttrace --raw 格式：TTL|IP|Hostname|RTT|ASN|Country|Province|City|District|Owner
  const hopMap = new Map<
    number,
    { branches: RawHopBranch[]; rtts: number[]; probes: number }
  >()
  for (const rawLine of trimmed.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line?.includes("|")) continue
    const parts = line.split("|")
    if (parts.length < 4 || !/^\d+$/.test(parts[0] ?? "")) continue
    const ttl = Number.parseInt(parts[0] ?? "0", 10)
    if (ttl <= 0) continue
    if (!hopMap.has(ttl)) {
      hopMap.set(ttl, { branches: [], rtts: [], probes: 0 })
    }
    const bucket = hopMap.get(ttl)
    if (!bucket) continue
    bucket.probes += 1
    const ip = (parts[1] ?? "").trim()
    const hostname = (parts[2] ?? "").trim() || null
    const rttVal = Number.parseFloat((parts[3] ?? "").trim())
    if (Number.isFinite(rttVal) && rttVal >= 0) {
      bucket.rtts.push(round1(rttVal))
    }
    if (ip && net.isIP(ip) && !bucket.branches.some((b) => b.ip === ip)) {
      const rawAsn = (parts[4] ?? "").trim()
      const asn = rawAsn
        ? rawAsn.toUpperCase().startsWith("AS")
          ? rawAsn.toUpperCase()
          : `AS${rawAsn}`
        : null
      const country = (parts[5] ?? "").trim() || null
      const prov = (parts[6] ?? "").trim() || null
      const city = (parts[7] ?? "").trim() || prov
      const owner = (parts[9] ?? parts[8] ?? "").trim() || null
      bucket.branches.push({
        ip,
        hostname,
        country,
        countryCode: country ? normalizeCountryCode(country) : null,
        city,
        asn,
        org: owner,
      })
    }
  }

  if (hopMap.size > 0) {
    const hops: RawHop[] = [...hopMap.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([hop, bucket]) => {
        const stats = computeHopStats(bucket.rtts, bucket.probes)
        const timeout = bucket.branches.length === 0
        return {
          hop,
          timeout,
          branches: bucket.branches,
          rttsMs: bucket.rtts,
          avgMs: stats.avgMs,
          minMs: stats.minMs,
          maxMs: stats.maxMs,
          jitterMs: stats.jitterMs,
          lossPct: timeout ? 100 : stats.lossPct,
        }
      })
    const lastIp = [...hops].reverse().find((h) => h.branches.length > 0)
      ?.branches[0]?.ip
    return { resolvedIp: lastIp ?? null, hops, mapUrl }
  }

  // 最后退回纯文本 traceroute 格式
  return parseTracerouteText(stdout)
}

const normalizeCountryCode = (country: string): string | null => {
  const c = country.trim().toLowerCase()
  if (/^[a-z]{2}$/.test(c)) return c.toUpperCase()
  if (c.includes("china") || c === "中国") return "CN"
  if (c.includes("hong kong") || c.includes("香港")) return "HK"
  if (c.includes("macau") || c.includes("macao") || c.includes("澳门"))
    return "MO"
  if (c.includes("taiwan") || c.includes("台湾")) return "TW"
  if (c.includes("japan") || c.includes("日本")) return "JP"
  if (c.includes("korea") || c.includes("韩国")) return "KR"
  if (c.includes("singapore") || c.includes("新加坡")) return "SG"
  if (c.includes("united states") || c === "usa" || c.includes("美国"))
    return "US"
  if (c.includes("canada") || c.includes("加拿大")) return "CA"
  if (c.includes("germany") || c.includes("德国")) return "DE"
  if (c.includes("united kingdom") || c === "uk" || c.includes("英国"))
    return "GB"
  if (c.includes("netherlands") || c.includes("荷兰")) return "NL"
  if (c.includes("france") || c.includes("法国")) return "FR"
  return null
}

const SEGMENT_LABELS: Record<RouteTraceSegmentKind, string> = {
  lan: "局域网",
  tunnel: "隧道 / 组网",
  domestic: "国内省网",
  exit: "国际出口",
  international: "国际骨干",
  target: "目标节点",
  unknown: "未响应节点",
}

const isDomesticBackboneTag = (glossaryId: string | undefined): boolean =>
  glossaryId === "ct-163" ||
  glossaryId === "ct-cn2-gt" ||
  glossaryId === "ct-cn2-gia" ||
  glossaryId === "cu-4837" ||
  glossaryId === "cu-9929" ||
  glossaryId === "cm-cmi" ||
  glossaryId === "cm-cmin2" ||
  glossaryId === "cm-domestic" ||
  glossaryId === "cernet"

const isExportTag = (glossaryId: string | undefined): boolean =>
  glossaryId === "ct-cn2-gt" ||
  glossaryId === "ct-cn2-gia" ||
  glossaryId === "cu-9929" ||
  glossaryId === "cm-cmi" ||
  glossaryId === "cm-cmin2"

const WESTERN_COUNTRIES = new Set([
  "US",
  "CA",
  "DE",
  "GB",
  "NL",
  "FR",
  "SE",
  "CH",
])

/** 将已补全归属信息的逐跳转换为最终前端结构，并生成分段条与一句话结论。 */
export const finalizeRouteTrace = (input: {
  rawHops: readonly RawHop[]
  target: string
  resolvedIp: string | null
  hostLabelByIp: ReadonlyMap<string, string>
}): { hops: RouteTraceHop[]; summary: RouteTraceSummary } => {
  const effectiveTargetIp =
    input.resolvedIp ?? (net.isIP(input.target) ? input.target : null)
  const lastNonTimeoutIdx = (() => {
    for (let i = input.rawHops.length - 1; i >= 0; i -= 1) {
      if (!input.rawHops[i]?.timeout) return i
    }
    return -1
  })()

  const lastHop =
    lastNonTimeoutIdx >= 0 ? input.rawHops[lastNonTimeoutIdx] : undefined
  const reachedTarget =
    lastHop !== undefined &&
    (effectiveTargetIp !== null
      ? lastHop.branches.some((b) => b.ip === effectiveTargetIp)
      : true) &&
    lastHop.branches.length > 0 &&
    (lastHop.lossPct === null || lastHop.lossPct < 100)

  let leftChina = false
  let prevCountryCode: string | null = null

  const hops: RouteTraceHop[] = input.rawHops.map((raw, idx) => {
    const branches: RouteTraceHopBranch[] = raw.branches.map((b) => {
      const hostLabel = input.hostLabelByIp.get(b.ip) ?? null
      const tag = detectLineTagFromHop({
        ip: b.ip,
        asn: b.asn,
        org: b.org,
        hostLabel,
      })
      return {
        ip: b.ip,
        hostname: b.hostname,
        country: b.country,
        countryCode: b.countryCode,
        city: b.city,
        asn: b.asn,
        org: b.org,
        hostLabel,
        tag,
      }
    })

    const primary = branches[0]
    const glossaryIds = new Set<string>()
    for (const b of branches) {
      if (b.tag?.glossaryId) glossaryIds.add(b.tag.glossaryId)
    }
    if (branches.length > 1) glossaryIds.add("ecmp")

    const isTargetHop =
      effectiveTargetIp !== null
        ? branches.some((b) => b.ip === effectiveTargetIp)
        : idx === lastNonTimeoutIdx && reachedTarget

    // 判断该跳是否属于 ICMP 限速假丢包（中间超时或高丢包，但终点正常到达）
    const isIntermediate = idx < lastNonTimeoutIdx
    const likelyRateLimited =
      reachedTarget &&
      isIntermediate &&
      (raw.timeout || (raw.lossPct !== null && raw.lossPct >= 50))
    if (likelyRateLimited) glossaryIds.add("icmp-ratelimit")

    let segmentKind: RouteTraceSegmentKind = "unknown"
    if (raw.timeout || !primary) {
      segmentKind = "unknown"
    } else if (isTargetHop) {
      segmentKind = "target"
    } else {
      const special = classifySpecialIp(primary.ip)
      if (
        special.scope === "loopback" ||
        special.scope === "lan" ||
        special.scope === "link-local"
      ) {
        segmentKind = "lan"
      } else if (special.scope === "tunnel") {
        segmentKind = "tunnel"
      } else {
        const cc = primary.countryCode?.toUpperCase() ?? null
        const tagId = primary.tag?.glossaryId
        if (cc === "CN" || isDomesticBackboneTag(tagId)) {
          if (isExportTag(tagId) || (cc && cc !== "CN")) {
            segmentKind = "exit"
            if (cc && cc !== "CN") leftChina = true
          } else {
            segmentKind = leftChina ? "international" : "domestic"
          }
        } else if (cc) {
          if (prevCountryCode === "CN" && cc !== "CN") {
            segmentKind = "exit"
          } else {
            segmentKind = "international"
          }
          leftChina = true
        } else {
          segmentKind = leftChina ? "international" : "domestic"
        }
        if (cc) prevCountryCode = cc
      }
    }

    return {
      hop: raw.hop,
      timeout: raw.timeout,
      branches,
      rttsMs: raw.rttsMs,
      avgMs: raw.avgMs,
      minMs: raw.minMs,
      maxMs: raw.maxMs,
      jitterMs: raw.jitterMs,
      lossPct: raw.lossPct,
      likelyRateLimited,
      segmentKind,
      glossaryIds: [...glossaryIds],
    }
  })

  // 汇总出现过的主要线路标签（去重，优先保留精品/优化/国际骨干）
  const seenTag = new Set<string>()
  const lineLabels: RouteTraceSummary["lineLabels"] = []
  for (const hop of hops) {
    for (const b of hop.branches) {
      if (!b.tag) continue
      if (
        b.tag.glossaryId === "lan-private" ||
        b.tag.glossaryId === "loopback"
      ) {
        continue
      }
      const key = `${b.tag.label}:${b.tag.glossaryId}`
      if (seenTag.has(key)) continue
      seenTag.add(key)
      lineLabels.push(b.tag)
    }
  }

  // 检测整体作用域（内网 / 国内 / 国际）
  const hasPublic = hops.some((h) =>
    h.branches.some((b) => classifySpecialIp(b.ip).scope === "public")
  )
  const countries = hops.flatMap((h) =>
    h.branches
      .map((b) => b.countryCode?.toUpperCase())
      .filter((c): c is string => Boolean(c))
  )
  const nonCnCountries = countries.filter((c) => c !== "CN")
  const scope: RouteTraceSummary["scope"] = !hasPublic
    ? hops.some((h) => !h.timeout)
      ? "internal"
      : "unknown"
    : nonCnCountries.length > 0
      ? "international"
      : countries.length > 0
        ? "domestic"
        : "unknown"

  // 检测是否疑似绕路（如去亚太目标却途经欧美）
  const finalCountry = [...hops]
    .reverse()
    .flatMap((h) => h.branches)
    .find((b) => b.countryCode)
    ?.countryCode?.toUpperCase()
  const westernPass = countries.find((c) => WESTERN_COUNTRIES.has(c))
  let suspectedDetour = false
  let detourReason: string | null = null
  if (
    finalCountry &&
    isAsiaPacificCountry(finalCountry) &&
    westernPass &&
    !WESTERN_COUNTRIES.has(finalCountry)
  ) {
    suspectedDetour = true
    detourReason = `终点位于 ${finalCountry}，但途中经过 ${westernPass} 节点（疑似绕美/绕欧）`
  }

  // 构建横向分段路径条（相邻相同 segmentKind 自动合并）
  const segments: RouteTraceSegment[] = []
  for (const hop of hops) {
    // 跳过夹在中间的纯超时未知跳，避免把连续同一段打碎（首尾保留或单独标出）
    if (
      hop.segmentKind === "unknown" &&
      hop.likelyRateLimited &&
      segments.length > 0
    ) {
      const prev = segments[segments.length - 1]
      if (prev) {
        prev.endHop = hop.hop
        prev.hopCount += 1
        continue
      }
    }
    const prev = segments[segments.length - 1]
    if (prev && prev.kind === hop.segmentKind) {
      prev.endHop = hop.hop
      prev.hopCount += 1
      if (hop.avgMs !== null) prev.avgMs = hop.avgMs
      continue
    }
    const primaryTag = hop.branches[0]?.tag
    const detail =
      hop.segmentKind === "unknown"
        ? "未响应（可能限速）"
        : (primaryTag?.label ??
          hop.branches[0]?.city ??
          hop.branches[0]?.country ??
          hop.branches[0]?.ip ??
          "—")
    const quality: RouteTraceQuality =
      primaryTag?.quality ??
      (hop.segmentKind === "lan" ? "neutral" : "standard")
    segments.push({
      kind: hop.segmentKind,
      label: SEGMENT_LABELS[hop.segmentKind],
      startHop: hop.hop,
      endHop: hop.hop,
      hopCount: 1,
      avgMs: hop.avgMs,
      detail,
      quality,
      glossaryId: primaryTag?.glossaryId ?? null,
    })
  }

  const finalHop = lastNonTimeoutIdx >= 0 ? hops[lastNonTimeoutIdx] : undefined
  const finalLatencyMs = finalHop?.avgMs ?? null
  const finalLossPct = finalHop?.lossPct ?? null
  const hasEcmp = hops.some((h) => h.branches.length > 1)
  const rateLimitedHopCount = hops.filter((h) => h.likelyRateLimited).length

  const pathSnippet =
    lineLabels
      .slice(0, 3)
      .map((t) => t.label)
      .join(" → ") ||
    (scope === "internal"
      ? "内网直达"
      : scope === "domestic"
        ? "国内路径"
        : "公网路径")

  const statusPart = reachedTarget
    ? `${finalLatencyMs !== null ? `${finalLatencyMs} ms` : "已到达"}${
        finalLossPct !== null && finalLossPct > 0
          ? ` / 丢包 ${finalLossPct}%`
          : " / 0% 丢包"
      }`
    : "未抵达终点（可能禁 ping 或中途丢包）"

  const headline = `${pathSnippet} · ${hops.length} 跳 · ${statusPart}${
    suspectedDetour ? " · 疑似绕路" : ""
  }`

  return {
    hops,
    summary: {
      headline,
      lineLabels,
      reachedTarget,
      totalHops: hops.length,
      finalLatencyMs,
      finalLossPct,
      suspectedDetour,
      detourReason,
      hasEcmp,
      rateLimitedHopCount,
      segments,
      scope,
    },
  }
}
