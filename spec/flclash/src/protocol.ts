/**
 * FlClash 边界协议、DTO、错误码与同构纯规则（SSOT）。
 *
 * 所有跨前后端的规整、去重、YAML/JS 生成、出口链推导、GEOIP.metadb 解码规则
 * 均在此定义，应用实现与测试共享同一套确定性语义。
 */

import {
  FLCLASH_LIMITS,
  type FlClashRuleType,
  type PersistedRuleEntry,
} from "./storage"

export type FlClashAvailabilityState =
  | "available"
  | "controller_disabled"
  | "unauthorized"
  | "unavailable"
  | "not_configured"

export type FlClashAvailability = {
  readonly state: FlClashAvailabilityState
  readonly message: string | null
}

export type FlClashMode = "rule" | "global" | "direct"

export type FlClashErrorCode =
  | "INVALID_INPUT"
  | "UNAUTHORIZED"
  | "NOT_FOUND"
  | "CONFLICT"
  | "CONTROLLER_UNAVAILABLE"
  | "HOST_DATA_MISSING"
  | "INTERNAL_ERROR"

export type FlClashProxy = {
  readonly name: string
  readonly type: string
  readonly alive: boolean | null
  readonly selected: string | null
  readonly members: readonly string[]
  readonly delays: readonly { readonly time: string; readonly delay: number }[]
}

export type FlClashConnection = {
  readonly id: string
  readonly source: string | null
  readonly destination: string | null
  readonly network: string | null
  readonly process: string | null
  readonly upload: number
  readonly download: number
  readonly startedAt: string
  readonly chains: readonly string[]
  readonly rule: string | null
  readonly rulePayload: string | null
}

export type FlClashRuleSet = {
  readonly slug: string
  readonly name: string
  readonly description: string
  readonly defaultTarget: string
  readonly rules: readonly PersistedRuleEntry[]
  readonly localFilePath: string
  readonly createdAt: number
  readonly updatedAt: number
}

export type RuleSetMountTarget = {
  readonly slug: string
  /** 绑定出口：DIRECT / REJECT / 具体代理组名 / "__PRIMARY__"（脚本自动取订阅首个 select/url-test 组）。 */
  readonly target: string
}

export type ExportProviderSource = "file" | "http"

export type ParsedConfigRule = {
  readonly raw: string
  readonly type: string
  readonly value: string
  readonly target: string
  readonly noResolve: boolean
}

export type ExitHop = {
  readonly name: string
  readonly isNode: boolean
}

const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,47}$/

/** 规整规则集 slug：小写、非字母数字转连字符、去首尾连字符并截断到上限。 */
export const normalizeRuleSetSlug = (input: string): string =>
  input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, FLCLASH_LIMITS.maxSlugLength)

export const isValidRuleSetSlug = (slug: string): boolean =>
  SLUG_PATTERN.test(slug)

const DOMAIN_LIKE_TYPES: ReadonlySet<FlClashRuleType> = new Set([
  "DOMAIN",
  "DOMAIN-SUFFIX",
  "DOMAIN-KEYWORD",
  "GEOSITE",
])

const NO_RESOLVE_TYPES: ReadonlySet<FlClashRuleType> = new Set([
  "IP-CIDR",
  "IP-CIDR6",
  "GEOIP",
])

/** 单条规则规整：去空白、域名/分类小写化、GEOIP 大写化、非法 noResolve 归零。 */
export const normalizeRuleEntry = (
  entry: PersistedRuleEntry
): PersistedRuleEntry | null => {
  const trimmed = entry.value.trim()
  if (trimmed === "" || trimmed.length > FLCLASH_LIMITS.maxRuleValueLength) {
    return null
  }
  const value = DOMAIN_LIKE_TYPES.has(entry.type)
    ? trimmed.toLowerCase()
    : entry.type === "GEOIP"
      ? trimmed.toUpperCase()
      : trimmed
  const noResolve = NO_RESOLVE_TYPES.has(entry.type) && entry.noResolve === true
  const note = entry.note?.trim()
  return {
    type: entry.type,
    value,
    ...(noResolve ? { noResolve: true } : {}),
    ...(note ? { note } : {}),
  }
}

/** 去重键：同一规则集内 type + 规整后的 value + noResolve 相同视为重复，后者丢弃。 */
export const ruleEntryDedupeKey = (entry: PersistedRuleEntry): string =>
  `${entry.type}|${entry.value}|${entry.noResolve === true ? "1" : "0"}`

/** 批量规整并去重（保留首次出现顺序，最多保留 maxRulesPerSet 条）。 */
export const normalizeRuleEntries = (
  entries: readonly PersistedRuleEntry[]
): PersistedRuleEntry[] => {
  const seen = new Set<string>()
  const result: PersistedRuleEntry[] = []
  for (const raw of entries) {
    const normalized = normalizeRuleEntry(raw)
    if (normalized === null) continue
    const key = ruleEntryDedupeKey(normalized)
    if (seen.has(key)) continue
    seen.add(key)
    result.push(normalized)
    if (result.length >= FLCLASH_LIMITS.maxRulesPerSet) break
  }
  return result
}

/** 格式化单条 classical payload 文本（不带出口）。 */
export const formatClassicalPayloadLine = (
  entry: PersistedRuleEntry
): string =>
  entry.noResolve === true
    ? `${entry.type},${entry.value},no-resolve`
    : `${entry.type},${entry.value}`

/**
 * 渲染标准 Mihomo classical 规则集 YAML。
 * 使用 JSON.stringify 包裹每一项，杜绝冒号/井号/引号导致的 YAML 注入或语法破坏。
 */
export const renderRuleSetYaml = (
  entries: readonly PersistedRuleEntry[]
): string => {
  const normalized = normalizeRuleEntries(entries)
  if (normalized.length === 0) return "payload: []\n"
  const lines = normalized.map(
    (entry) => `  - ${JSON.stringify(formatClassicalPayloadLine(entry))}`
  )
  return `payload:\n${lines.join("\n")}\n`
}

/**
 * 生成可直接贴进自定义配置（如 FlClash test 配置或手机/OpenClash）的
 * `rule-providers:` 与 `rules:` YAML 片段。
 */
export const renderRuleProviderYamlSnippet = (options: {
  readonly mounts: readonly RuleSetMountTarget[]
  readonly setsBySlug: ReadonlyMap<
    string,
    { readonly slug: string; readonly localFilePath: string }
  >
  readonly source: ExportProviderSource
  readonly httpBaseUrl?: string
  readonly intervalSeconds?: number
}): string => {
  const interval = Math.max(60, Math.trunc(options.intervalSeconds ?? 3600))
  const validMounts = options.mounts.filter((mount) =>
    options.setsBySlug.has(mount.slug)
  )
  if (validMounts.length === 0) return ""

  const providerLines: string[] = ["rule-providers:"]
  const ruleLines: string[] = ["rules:"]

  for (const mount of validMounts) {
    const set = options.setsBySlug.get(mount.slug)
    if (set === undefined) continue
    const target =
      mount.target === "__PRIMARY__" ? "自动选择" : mount.target.trim()
    providerLines.push(`  ${set.slug}:`)
    if (options.source === "file") {
      providerLines.push("    type: file")
      providerLines.push("    behavior: classical")
      providerLines.push("    format: yaml")
      providerLines.push(`    path: ${JSON.stringify(set.localFilePath)}`)
    } else {
      const base = (options.httpBaseUrl ?? "http://127.0.0.1:51510").replace(
        /\/+$/,
        ""
      )
      providerLines.push("    type: http")
      providerLines.push("    behavior: classical")
      providerLines.push("    format: yaml")
      providerLines.push(
        `    url: ${JSON.stringify(`${base}/api/flclash/rule-sets/${set.slug}/yaml`)}`
      )
      providerLines.push(
        `    path: ${JSON.stringify(`./rulesets/${set.slug}.yaml`)}`
      )
      providerLines.push(`    interval: ${interval}`)
      providerLines.push("    header:")
      providerLines.push("      Authorization:")
      providerLines.push('        - "Bearer <请替换为你的访问密码>"')
    }
    ruleLines.push(`  - ${JSON.stringify(`RULE-SET,${set.slug},${target}`)}`)
  }

  return `${providerLines.join("\n")}\n\n${ruleLines.join("\n")}\n`
}

/**
 * 生成 FlClash 原生「覆写脚本（Script）」：
 * 挂到任意机场订阅后，自动注入 rule-providers 并把 RULE-SET 插到 rules 最前面；
 * target 为 "__PRIMARY__" 时自动回退到该订阅第一个代理组名，保证跨机场零报错复用。
 */
export const renderFlClashOverrideScript = (options: {
  readonly mounts: readonly RuleSetMountTarget[]
  readonly setsBySlug: ReadonlyMap<
    string,
    { readonly slug: string; readonly localFilePath: string }
  >
  readonly source: ExportProviderSource
  readonly httpBaseUrl?: string
  readonly intervalSeconds?: number
}): string => {
  const interval = Math.max(60, Math.trunc(options.intervalSeconds ?? 3600))
  const base = (options.httpBaseUrl ?? "http://127.0.0.1:51510").replace(
    /\/+$/,
    ""
  )
  const entries = options.mounts
    .map((mount) => {
      const set = options.setsBySlug.get(mount.slug)
      if (set === undefined) return null
      return {
        slug: set.slug,
        target: mount.target.trim(),
        localFilePath: set.localFilePath,
        httpUrl: `${base}/api/flclash/rule-sets/${set.slug}/yaml`,
      }
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)

  if (entries.length === 0) {
    return "function main(config) {\n  return config\n}\n"
  }

  const providerDefs = entries.map((entry) =>
    options.source === "file"
      ? `  providers[${JSON.stringify(entry.slug)}] = {\n    type: "file",\n    behavior: "classical",\n    format: "yaml",\n    path: ${JSON.stringify(entry.localFilePath)},\n  }`
      : `  providers[${JSON.stringify(entry.slug)}] = {\n    type: "http",\n    behavior: "classical",\n    format: "yaml",\n    url: ${JSON.stringify(entry.httpUrl)},\n    path: ${JSON.stringify(`./rulesets/${entry.slug}.yaml`)},\n    interval: ${interval},\n    header: { Authorization: ["Bearer " + AUTH_PASSWORD] },\n  }`
  )

  const ruleDefs = entries.map((entry) =>
    entry.target === "__PRIMARY__"
      ? `    "RULE-SET," + ${JSON.stringify(entry.slug)} + "," + primaryGroup`
      : `    "RULE-SET," + ${JSON.stringify(entry.slug)} + "," + resolveGroup(${JSON.stringify(entry.target)})`
  )

  const passwordLine =
    options.source === "http"
      ? 'const AUTH_PASSWORD = "<请替换为你的访问密码>"\n\n'
      : ""

  return [
    "// 由 Computer Manager (FlClash) 生成：可挂到任意订阅以复用自定义规则集",
    `${passwordLine}function main(config) {`,
    "  const groups = Array.isArray(config['proxy-groups']) ? config['proxy-groups'] : []",
    "  const groupNames = new Set(groups.map((item) => item && item.name).filter(Boolean))",
    "  const primaryGroup = (groups.find((item) => item && (item.type === 'select' || item.type === 'url-test')) || groups[0] || {}).name || 'DIRECT'",
    "  const resolveGroup = (target) => {",
    "    if (target === 'DIRECT' || target === 'REJECT' || groupNames.has(target)) return target",
    "    return primaryGroup",
    "  }",
    "  const providers = (config['rule-providers'] && typeof config['rule-providers'] === 'object') ? config['rule-providers'] : {}",
    ...providerDefs,
    "  config['rule-providers'] = providers",
    "  const prepended = [",
    ruleDefs.join(",\n"),
    "  ]",
    "  const existing = Array.isArray(config.rules) ? config.rules : []",
    "  const existingSet = new Set(existing)",
    "  config.rules = [...prepended.filter((rule) => !existingSet.has(rule)), ...existing]",
    "  return config",
    "}",
    "",
  ].join("\n")
}

/** 解析 config.yaml 单行 rule（支持 MATCH,TARGET 及 TYPE,VALUE,TARGET[,no-resolve]）。 */
export const parseConfigRuleLine = (
  rawLine: string
): ParsedConfigRule | null => {
  const raw = rawLine.trim()
  if (raw === "") return null
  const parts = raw.split(",").map((part) => part.trim())
  if (parts.length < 2) return null
  const type = parts[0] ?? ""
  if (type === "MATCH") {
    return {
      raw,
      type: "MATCH",
      value: "",
      target: parts[1] ?? "",
      noResolve: false,
    }
  }
  if (parts.length < 3) return null
  const value = parts[1] ?? ""
  const target = parts[2] ?? ""
  const flags = parts.slice(3).map((flag) => flag.toLowerCase())
  return {
    raw,
    type,
    value,
    target,
    noResolve: flags.includes("no-resolve"),
  }
}

/**
 * 解码 GEOIP.metadb / Country.mmdb 的单条记录为标签列表：
 * - MetaCubeX GEOIP.metadb：直接是 string（如 "cn"）或 string[]（如 ["cn", "private"]）；
 * - 标准 MaxMind Country.mmdb：对象 { country: { iso_code, names: { en } } }。
 */
export type DecodedGeoLabel = {
  readonly key: string
  readonly label: string
}

export const extractGeoIpDbLabels = (
  record: unknown
): readonly DecodedGeoLabel[] => {
  if (typeof record === "string") {
    const code = record.trim().toUpperCase()
    return code === ""
      ? [{ key: "未知", label: "" }]
      : [{ key: code, label: "" }]
  }
  if (Array.isArray(record)) {
    const labels: DecodedGeoLabel[] = []
    const seen = new Set<string>()
    for (const item of record) {
      if (typeof item !== "string") continue
      const code = item.trim().toUpperCase()
      if (code === "" || seen.has(code)) continue
      seen.add(code)
      labels.push({ key: code, label: "" })
    }
    return labels.length > 0 ? labels : [{ key: "未知", label: "" }]
  }
  if (typeof record === "object" && record !== null) {
    const obj = record as Record<string, unknown>
    const country = obj.country as Record<string, unknown> | undefined
    const registered = obj.registered_country as
      | Record<string, unknown>
      | undefined
    const iso =
      (typeof country?.iso_code === "string" && country.iso_code) ||
      (typeof registered?.iso_code === "string" && registered.iso_code) ||
      ""
    const names = country?.names as Record<string, unknown> | undefined
    const label = typeof names?.en === "string" ? names.en : ""
    return [{ key: iso === "" ? "未知" : iso.toUpperCase(), label }]
  }
  return [{ key: "未知", label: "" }]
}

/**
 * 推导当前主出口链：
 * 优先按运行时 config.yaml 的 MATCH 目标组起步，再回退「自动选择」「GLOBAL」或首个非空组；
 * 通过访问集合 + 步数上限防止环路死循环。
 */
export const resolveExitChain = (
  proxies: readonly FlClashProxy[],
  preferredStartGroup?: string | null
): readonly ExitHop[] => {
  const byName = new Map(proxies.map((proxy) => [proxy.name, proxy]))
  const pickStart = (): string | null => {
    if (preferredStartGroup && byName.has(preferredStartGroup)) {
      return preferredStartGroup
    }
    if (byName.has("自动选择")) return "自动选择"
    if (byName.has("GLOBAL")) return "GLOBAL"
    return proxies.find((proxy) => proxy.members.length > 0)?.name ?? null
  }

  const hops: ExitHop[] = []
  const visited = new Set<string>()
  let current = pickStart()
  for (let step = 0; step < 8 && current !== null; step += 1) {
    if (visited.has(current)) break
    visited.add(current)
    const proxy = byName.get(current)
    if (proxy === undefined) break
    const isNode = proxy.members.length === 0
    hops.push({ name: proxy.name, isNode })
    if (isNode || !proxy.selected) break
    current = proxy.selected
  }
  return hops
}
