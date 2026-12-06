/**
 * Caddy 网关前后端协议 DTO、错误码与同构纯规则（SSOT）。
 *
 * 零外部依赖：与 src/shared/caddy-format.ts、src/server/caddy/service.ts 及
 * src/web/features/caddy/format.ts 严格对齐。
 */

import { CADDY_MANAGED_MARKERS, type UnixSeconds } from "./storage"

export type CaddyMatchKind = "host" | "path"

export const CADDY_MATCH_KINDS: readonly CaddyMatchKind[] = [
  "host",
  "path",
] as const

export type CaddyRuleOrigin = "managed" | "external"

export type CaddyApplyStatus = "success" | "failed" | "unknown"

export const CADDY_APPLY_STATUSES: readonly CaddyApplyStatus[] = [
  "success",
  "failed",
  "unknown",
] as const

export type CaddyRule = {
  readonly id: string
  readonly name: string
  readonly note: string
  readonly matchKind: CaddyMatchKind
  readonly host: string | null
  readonly pathPrefix: string | null
  readonly stripPrefix: boolean
  readonly upstream: string
  readonly enabled: boolean
  readonly sortOrder: number
  readonly createdAt: UnixSeconds
  readonly updatedAt: UnixSeconds
}

export type CaddyExternalRule = {
  readonly id: string
  readonly matchKind: CaddyMatchKind
  readonly host: string | null
  readonly pathPrefix: string | null
  readonly stripPrefix: boolean
  readonly upstream: string
  readonly line: number
}

export type CaddyRuleInput = {
  readonly name: string
  readonly note: string
  readonly matchKind: CaddyMatchKind
  readonly host: string | null
  readonly pathPrefix: string | null
  readonly stripPrefix: boolean
  readonly upstream: string
  readonly enabled: boolean
}

export type CaddyRuleChanges = {
  readonly added: readonly CaddyRule[]
  readonly updated: readonly {
    readonly before: CaddyRule
    readonly after: CaddyRule
  }[]
  readonly removed: readonly CaddyRule[]
  readonly enabled: readonly CaddyRule[]
  readonly disabled: readonly CaddyRule[]
}

export type CaddyStatus = {
  readonly processRunning: boolean
  readonly version: string | null
  readonly configFile: string
  readonly binaryPath: string
  readonly launchdLabel: string
  readonly adminUrl: string
  readonly adminReachable: boolean
  readonly managedRegionPresent: boolean
  readonly readAt: UnixSeconds
}

export type CaddyRulesResponse = {
  readonly status: CaddyStatus
  readonly rules: readonly CaddyRule[]
  readonly externalRules: readonly CaddyExternalRule[]
  readonly unsupportedLines: number
  readonly unsupportedSamples: readonly string[]
  readonly appliedSignature: string | null
  readonly appliedAt: UnixSeconds | null
  readonly currentSignature: string
  readonly hasUnappliedChanges: boolean
  readonly managedRegionDrifted: boolean
  readonly changes: CaddyRuleChanges
  readonly previewText: string
  readonly writable: boolean
  readonly blockedReason: string | null
}

export type CaddyRuleImportResult = {
  readonly imported: number
  readonly skipped: number
}

export type CaddyApplyInput = {
  readonly expectedSignature: string
}

export type CaddyApplyResult = {
  readonly message: string
  readonly versionId: string
  readonly appliedAt: UnixSeconds
  readonly ruleCount: number
  readonly verified: boolean
  readonly backupFile: string | null
}

export type CaddyVersionSummary = {
  readonly id: string
  readonly appliedAt: UnixSeconds
  readonly status: CaddyApplyStatus
  readonly message: string
  readonly ruleCount: number
}

export type CaddyVersionList = {
  readonly versions: readonly CaddyVersionSummary[]
}

export type ParsedCaddyRule = {
  readonly id: string
  readonly matchKind: CaddyMatchKind
  readonly host: string | null
  readonly pathPrefix: string | null
  readonly stripPrefix: boolean
  readonly upstream: string
  readonly origin: CaddyRuleOrigin
  readonly line: number
}

export type CaddyFileParse = {
  readonly siteAddresses: readonly string[]
  readonly hasGlobalOptionsBlock: boolean
  readonly managedRegion: {
    readonly startLine: number
    readonly endLine: number
  } | null
  readonly rules: readonly ParsedCaddyRule[]
  readonly unsupported: readonly {
    readonly line: number
    readonly text: string
  }[]
}

export type CaddyRuleSignatureInput = {
  readonly matchKind: CaddyMatchKind
  readonly host: string | null
  readonly pathPrefix: string | null
  readonly stripPrefix: boolean
  readonly upstream: string
  readonly enabled: boolean
  readonly sortOrder: number
}

export type ManagedRuleForGenerate = CaddyRuleSignatureInput & {
  readonly id: string
}

export const CADDY_API_ENDPOINTS = {
  getStatus: { method: "GET", path: "/api/caddy/status" },
  getRules: { method: "GET", path: "/api/caddy/rules" },
  createRule: { method: "POST", path: "/api/caddy/rules" },
  updateRule: { method: "PATCH", path: "/api/caddy/rules/:id" },
  deleteRule: { method: "DELETE", path: "/api/caddy/rules/:id" },
  importRules: { method: "POST", path: "/api/caddy/rules/import" },
  applyConfig: { method: "POST", path: "/api/caddy/apply" },
  listVersions: { method: "GET", path: "/api/caddy/versions" },
  restoreVersion: { method: "POST", path: "/api/caddy/versions/:id/restore" },
} as const

export const CADDY_APPLY_STATUS_LABELS: Readonly<
  Record<CaddyApplyStatus, string>
> = {
  success: "已生效",
  failed: "失败",
  unknown: "结果未知",
}

const splitLines = (text: string): string[] =>
  text
    .split("\n")
    .map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line))

const isIgnorable = (trimmed: string): boolean =>
  trimmed === "" || trimmed.startsWith("#")

const stripComment = (line: string): string => {
  const index = line.indexOf("#")
  return index < 0 ? line : line.slice(0, index)
}

const findBlockEnd = (lines: string[], startIndex: number): number | null => {
  let depth = 0
  for (let index = startIndex; index < lines.length; index++) {
    for (const character of stripComment(lines[index] ?? "")) {
      if (character === "{") depth += 1
      else if (character === "}") {
        depth -= 1
        if (depth === 0) return index
      }
    }
  }
  return null
}

const blockBodyLines = (
  lines: string[],
  openIndex: number,
  endIndex: number | null
): { line: number; text: string }[] => {
  if (endIndex === null) return []
  const body: { line: number; text: string }[] = []
  for (let index = openIndex + 1; index < endIndex; index++) {
    const text = (lines[index] ?? "").trim()
    if (isIgnorable(text)) continue
    body.push({ line: index + 1, text })
  }
  return body
}

const splitSiteAddresses = (header: string): string[] =>
  header
    .replace(/\{$/, "")
    .split(/[\s,]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0)

const findManagedRegion = (
  lines: string[]
): { startLine: number; endLine: number } | null => {
  const startLine =
    lines.findIndex((line) => line.trim() === CADDY_MANAGED_MARKERS.start) + 1
  const endLine =
    lines.findIndex((line) => line.trim() === CADDY_MANAGED_MARKERS.end) + 1
  if (startLine === 0 || endLine === 0 || endLine <= startLine) return null
  return { startLine, endLine }
}

const REVERSE_PROXY_PATTERN = /^reverse_proxy\s+(\S+)$/
const HANDLE_PATH_PATTERN = /^handle_path\s+(\S+)\s*\{$/
const HANDLE_PATTERN = /^handle\s+(\S+)\s*\{$/
const HANDLE_MATCHER_PATTERN = /^handle\s+@(\S+)\s*\{$/
const MATCHER_HOST_PATTERN = /^@(\S+)\s+host\s+(\S+)$/

/** 严格解析 Caddyfile：只认本功能会输出的转发形状，其余计为 unsupported。 */
export const parseCaddyfile = (text: string): CaddyFileParse => {
  const lines = splitLines(text)
  const siteAddresses: string[] = []
  const rules: ParsedCaddyRule[] = []
  const unsupported: { line: number; text: string }[] = []
  const idCounts = new Map<string, number>()
  let hasGlobalOptionsBlock = false

  const addRule = (input: {
    matchKind: CaddyMatchKind
    host: string | null
    pathPrefix: string | null
    stripPrefix: boolean
    upstream: string
    line: number
  }): void => {
    const base =
      input.matchKind === "host"
        ? `host:${input.host ?? ""}`
        : `path:${input.pathPrefix ?? ""}`
    const count = (idCounts.get(base) ?? 0) + 1
    idCounts.set(base, count)
    rules.push({
      id: count === 1 ? base : `${base}#${count}`,
      ...input,
      origin: "external",
    })
  }

  const addHandleRule = (input: {
    header: string
    line: number
    openIndex: number
    matchKind: CaddyMatchKind
    host: string | null
    pathPrefix: string | null
    stripPrefix: boolean
  }): number => {
    const end = findBlockEnd(lines, input.openIndex)
    const body = blockBodyLines(lines, input.openIndex, end)
    const single = body.length === 1 ? body[0] : undefined
    const reverseProxy =
      single === undefined ? null : REVERSE_PROXY_PATTERN.exec(single.text)
    if (reverseProxy === null) {
      unsupported.push({ line: input.line, text: input.header })
      for (const item of body) unsupported.push(item)
    } else {
      addRule({
        matchKind: input.matchKind,
        host: input.host,
        pathPrefix: input.pathPrefix,
        stripPrefix: input.stripPrefix,
        upstream: reverseProxy[1] ?? "",
        line: input.line,
      })
    }
    return end === null ? lines.length : end + 1
  }

  const scanSiteBody = (startIndex: number): number => {
    const matcherHosts = new Map<string, string>()
    let index = startIndex
    while (index < lines.length) {
      const header = (lines[index] ?? "").trim()
      const line = index + 1
      if (isIgnorable(header)) {
        index += 1
        continue
      }
      if (header === "}") return index + 1

      const handlePath = HANDLE_PATH_PATTERN.exec(header)
      if (handlePath !== null) {
        index = addHandleRule({
          header,
          line,
          openIndex: index,
          matchKind: "path",
          host: null,
          pathPrefix: handlePath[1] ?? "",
          stripPrefix: true,
        })
        continue
      }

      const pathHandle = HANDLE_PATTERN.exec(header)
      if (pathHandle !== null && (pathHandle[1] ?? "").startsWith("/")) {
        index = addHandleRule({
          header,
          line,
          openIndex: index,
          matchKind: "path",
          host: null,
          pathPrefix: pathHandle[1] ?? "",
          stripPrefix: false,
        })
        continue
      }

      const matcher = MATCHER_HOST_PATTERN.exec(header)
      if (matcher !== null) {
        matcherHosts.set(matcher[1] ?? "", matcher[2] ?? "")
        index += 1
        continue
      }

      const matcherHandle = HANDLE_MATCHER_PATTERN.exec(header)
      if (matcherHandle !== null) {
        const name = matcherHandle[1] ?? ""
        const host = matcherHosts.get(name)
        if (host === undefined) {
          unsupported.push({ line, text: header })
          const end = findBlockEnd(lines, index)
          index = end === null ? lines.length : end + 1
          continue
        }
        index = addHandleRule({
          header,
          line,
          openIndex: index,
          matchKind: "host",
          host,
          pathPrefix: null,
          stripPrefix: false,
        })
        continue
      }

      if (header === "tls" || header.startsWith("tls ")) {
        index += 1
        continue
      }

      unsupported.push({ line, text: header })
      if (header.endsWith("{")) {
        const end = findBlockEnd(lines, index)
        index = end === null ? lines.length : end + 1
        continue
      }
      index += 1
    }
    return lines.length
  }

  let index = 0
  while (index < lines.length) {
    const header = (lines[index] ?? "").trim()
    const line = index + 1
    if (isIgnorable(header)) {
      index += 1
      continue
    }
    if (header === "{") {
      hasGlobalOptionsBlock = true
      const end = findBlockEnd(lines, index)
      index = end === null ? lines.length : end + 1
      continue
    }
    if (header.endsWith("{")) {
      siteAddresses.push(...splitSiteAddresses(header))
      index = scanSiteBody(index + 1)
      continue
    }
    unsupported.push({ line, text: header })
    index += 1
  }

  const managedRegion = findManagedRegion(lines)
  const inManagedRegion = (line: number): boolean =>
    managedRegion !== null &&
    line > managedRegion.startLine &&
    line < managedRegion.endLine

  return {
    siteAddresses,
    hasGlobalOptionsBlock,
    managedRegion,
    rules: rules.map((rule) => ({
      ...rule,
      origin: inManagedRegion(rule.line) ? "managed" : "external",
    })),
    unsupported,
  }
}

const FORBIDDEN_CHARACTERS = /[\s{}#`"']/

export const validateCaddyHost = (value: string): string | null => {
  if (value.length === 0) return "域名不能为空"
  if (value.length > 253) return "域名长度不能超过 253 个字符"
  if (
    FORBIDDEN_CHARACTERS.test(value) ||
    value.includes("/") ||
    value.includes(":")
  ) {
    return "域名不能包含空白、斜杠、冒号、引号、花括号、井号或反引号"
  }
  if (!/^[A-Za-z0-9.*-]+$/.test(value)) {
    return "域名只能包含字母、数字、点、连字符和通配符"
  }
  if (/^[.-]/.test(value) || /[.-]$/.test(value)) {
    return "域名不能以点或连字符开头或结尾"
  }
  return null
}

export const validateCaddyPathPrefix = (value: string): string | null => {
  if (value.length === 0) return "路径不能为空"
  if (value.length > 512) return "路径长度不能超过 512 个字符"
  if (!value.startsWith("/")) return "路径必须以 / 开头"
  if (FORBIDDEN_CHARACTERS.test(value)) {
    return "路径不能包含空白、引号、花括号、井号或反引号"
  }
  return null
}

const isIpv4 = (value: string): boolean =>
  /^(\d{1,3})(\.\d{1,3}){3}$/.test(value) &&
  value.split(".").every((part) => Number(part) <= 255)

const isBracketedIpv6 = (value: string): boolean =>
  /^\[[0-9A-Fa-f:.]+\]$/.test(value)

const DOMAIN_PATTERN =
  /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*$/

export const validateCaddyUpstream = (value: string): string | null => {
  if (value.length === 0) return "上游地址不能为空"
  if (/\s/.test(value)) return "上游地址不能包含空白"
  if (/[{}#`"']/.test(value)) {
    return "上游地址不能包含引号、花括号、井号或反引号"
  }
  const match = /^(?:https?:\/\/)?(\[[^\]]+\]|[^:]+):(\d{1,5})$/.exec(value)
  if (match === null) {
    return "上游地址必须是 host:port、http://host:port 或 https://host:port"
  }
  const port = Number(match[2])
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return "端口必须是 1 到 65535 之间的整数"
  }
  const host = match[1] ?? ""
  if (isIpv4(host) || isBracketedIpv6(host) || DOMAIN_PATTERN.test(host)) {
    return null
  }
  return "主机名必须是 IPv4、[IPv6] 或合法域名"
}

export const normalizeCaddyPathPrefix = (value: string): string => {
  const withoutWildcard = value.replace(/\*+$/, "")
  if (withoutWildcard.length <= 1) return withoutWildcard
  return withoutWildcard.replace(/\/+$/, "")
}

export const prefixesOverlap = (left: string, right: string): boolean => {
  if (left === "/" || right === "/") return true
  return (
    left === right ||
    left.startsWith(`${right}/`) ||
    right.startsWith(`${left}/`)
  )
}

export type CaddyRuleNormalizeResult =
  | { readonly ok: true; readonly value: CaddyRuleInput }
  | { readonly ok: false; readonly status: 400 | 409; readonly error: string }

/** 跨字段一致性、唯一性与路径重叠校验（与 server/caddy/service.ts 对齐）。 */
export const validateCaddyRuleInput = (
  input: CaddyRuleInput,
  existingRules: readonly CaddyRule[],
  excludeId: string | null
): CaddyRuleNormalizeResult => {
  if (input.name.trim().length === 0) {
    return { ok: false, status: 400, error: "请填写名称" }
  }
  if (input.matchKind === "host") {
    if (input.host === null || input.host.length === 0) {
      return { ok: false, status: 400, error: "host 匹配必须填写域名" }
    }
    if (input.pathPrefix !== null) {
      return { ok: false, status: 400, error: "host 匹配不能同时填路径前缀" }
    }
    const err = validateCaddyHost(input.host)
    if (err !== null) return { ok: false, status: 400, error: err }
  } else {
    if (input.pathPrefix === null || input.pathPrefix.length === 0) {
      return { ok: false, status: 400, error: "路径匹配必须填写路径前缀" }
    }
    if (input.host !== null) {
      return { ok: false, status: 400, error: "路径匹配不能同时填域名" }
    }
    const err = validateCaddyPathPrefix(input.pathPrefix)
    if (err !== null) return { ok: false, status: 400, error: err }
  }

  const upstreamErr = validateCaddyUpstream(input.upstream)
  if (upstreamErr !== null) {
    return { ok: false, status: 400, error: upstreamErr }
  }

  const normalized: CaddyRuleInput = {
    ...input,
    stripPrefix: input.matchKind === "path" ? input.stripPrefix : false,
  }

  for (const other of existingRules) {
    if (other.id === excludeId) continue
    if (
      normalized.matchKind === "host" &&
      other.matchKind === "host" &&
      other.host === normalized.host
    ) {
      return {
        ok: false,
        status: 409,
        error: `已有规则「${other.name}」使用同样的匹配条件`,
      }
    }
    if (
      normalized.matchKind === "path" &&
      other.matchKind === "path" &&
      other.pathPrefix === normalized.pathPrefix
    ) {
      return {
        ok: false,
        status: 409,
        error: `已有规则「${other.name}」使用同样的匹配条件`,
      }
    }
  }

  if (normalized.matchKind === "path" && normalized.pathPrefix !== null) {
    const candidate = normalizeCaddyPathPrefix(normalized.pathPrefix)
    for (const other of existingRules) {
      if (other.id === excludeId) continue
      if (other.matchKind !== "path" || other.pathPrefix === null) continue
      const existing = normalizeCaddyPathPrefix(other.pathPrefix)
      if (prefixesOverlap(candidate, existing)) {
        return {
          ok: false,
          status: 409,
          error: `路径前缀与规则「${other.name}」（${other.pathPrefix}）重叠`,
        }
      }
    }
  }

  return { ok: true, value: normalized }
}

const INDENT = "\t"
const BODY_INDENT = "\t\t"

const hashSuffix = (value: string): string => {
  let hash = 0x811c9dc5
  for (const character of value) {
    hash ^= character.codePointAt(0) ?? 0
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, "0").slice(0, 4)
}

export const caddyMatcherName = (id: string): string => {
  const alphanumeric = id.replace(/[^A-Za-z0-9]/g, "")
  return `mm_${alphanumeric.slice(0, 13)}${hashSuffix(id)}`
}

export const generateManagedRules = (
  rules: readonly ManagedRuleForGenerate[]
): string => {
  const enabled = rules
    .filter((rule) => rule.enabled)
    .sort(
      (left, right) =>
        left.sortOrder - right.sortOrder || (left.id < right.id ? -1 : 1)
    )
  if (enabled.length === 0) return ""

  const lines = [`${INDENT}${CADDY_MANAGED_MARKERS.notice}`]
  for (const rule of enabled) {
    if (rule.matchKind === "host") {
      const matcher = caddyMatcherName(rule.id)
      lines.push(`${INDENT}@${matcher} host ${rule.host ?? ""}`)
      lines.push(`${INDENT}handle @${matcher} {`)
    } else {
      const directive = rule.stripPrefix ? "handle_path" : "handle"
      lines.push(`${INDENT}${directive} ${rule.pathPrefix ?? ""} {`)
    }
    lines.push(`${BODY_INDENT}reverse_proxy ${rule.upstream}`)
    lines.push(`${INDENT}}`)
  }
  return `${lines.join("\n")}\n`
}

export const replaceManagedRegion = (
  text: string,
  body: string
): { readonly text: string; readonly replaced: boolean } => {
  const lines = text.split("\n")
  const startIndex = lines.findIndex(
    (line) => line.trim() === CADDY_MANAGED_MARKERS.start
  )
  const endIndex =
    startIndex < 0
      ? -1
      : lines.findIndex(
          (line, index) =>
            index > startIndex && line.trim() === CADDY_MANAGED_MARKERS.end
        )
  if (startIndex < 0 || endIndex < 0) return { text, replaced: false }

  const carriageReturn = (lines[startIndex] ?? "").endsWith("\r") ? "\r" : ""
  const bodyLines = body === "" ? [] : body.split("\n")
  if (bodyLines[bodyLines.length - 1] === "") bodyLines.pop()

  const next = [
    ...lines.slice(0, startIndex + 1),
    ...bodyLines.map((line) => `${line}${carriageReturn}`),
    ...lines.slice(endIndex),
  ]
  return { text: next.join("\n"), replaced: true }
}

export const caddyRulesSignature = (
  rules: readonly CaddyRuleSignatureInput[]
): string =>
  JSON.stringify(
    [...rules]
      .sort((left, right) => left.sortOrder - right.sortOrder)
      .map((rule) => [
        rule.matchKind,
        rule.host,
        rule.pathPrefix,
        rule.stripPrefix,
        rule.upstream,
        rule.enabled,
      ])
  )

/** 四道防误覆盖写闸门判定（与 server/caddy/service.ts 对齐）。 */
export const computeCaddyBlockedReason = (input: {
  readonly managedRegionPresent: boolean
  readonly unsupportedLines: number
  readonly externalRuleCount: number
  readonly hasApplied: boolean
  readonly ruleCount: number
  readonly managedRuleCount: number
}): string | null => {
  if (!input.managedRegionPresent) {
    return "现有配置尚未接管，应用会与手工规则重复"
  }
  if (input.unsupportedLines > 0) {
    return "配置文件里有无法识别的行，应用可能覆盖手工配置"
  }
  if (input.externalRuleCount > 0) {
    return "配置文件里还有尚未接管的规则"
  }
  if (
    !input.hasApplied &&
    input.ruleCount === 0 &&
    input.managedRuleCount > 0
  ) {
    return `数据库里还没有规则，但文件里的受管区域已有 ${input.managedRuleCount} 条规则；请先导入现有规则，避免应用后清空这些转发`
  }
  return null
}

/** 筛选规则列表（与 RuleList.tsx 一致）。 */
export const filterCaddyRules = (
  rules: readonly CaddyRule[],
  search: string
): readonly CaddyRule[] => {
  const keyword = search.trim().toLowerCase()
  if (keyword === "") return rules
  return rules.filter((rule) =>
    [rule.name, rule.host ?? "", rule.pathPrefix ?? "", rule.upstream].some(
      (text) => text.toLowerCase().includes(keyword)
    )
  )
}

/** 统计五类变更总条数与中文汇总。 */
export const changeSummaryOf = (
  changes: CaddyRuleChanges
): { readonly total: number; readonly text: string } => {
  const parts: string[] = []
  if (changes.added.length > 0) parts.push(`新增 ${changes.added.length} 条`)
  if (changes.updated.length > 0) {
    parts.push(`修改 ${changes.updated.length} 条`)
  }
  if (changes.removed.length > 0) {
    parts.push(`删除 ${changes.removed.length} 条`)
  }
  if (changes.enabled.length > 0) {
    parts.push(`启用 ${changes.enabled.length} 条`)
  }
  if (changes.disabled.length > 0) {
    parts.push(`停用 ${changes.disabled.length} 条`)
  }
  return {
    total:
      changes.added.length +
      changes.updated.length +
      changes.removed.length +
      changes.enabled.length +
      changes.disabled.length,
    text: parts.join("、"),
  }
}
