/**
 * FlClash 同构纯规则（与 spec/flclash/src/protocol.ts 对齐的运行时副本）。
 *
 * 前后端共用同一套 slug 规整、规则去重、classical YAML 渲染、
 * rule-providers 片段生成、FlClash JS 覆写脚本生成、config.yaml 规则行解析、
 * GEOIP.metadb 标签解码与出口链推导，避免双端逻辑漂移。
 */

export type FlClashRuleType =
  | "DOMAIN"
  | "DOMAIN-SUFFIX"
  | "DOMAIN-KEYWORD"
  | "GEOSITE"
  | "IP-CIDR"
  | "IP-CIDR6"
  | "GEOIP"
  | "PROCESS-NAME"

export const FLCLASH_RULE_TYPES: readonly FlClashRuleType[] = [
  "DOMAIN-SUFFIX",
  "DOMAIN",
  "DOMAIN-KEYWORD",
  "GEOSITE",
  "IP-CIDR",
  "IP-CIDR6",
  "GEOIP",
  "PROCESS-NAME",
] as const

export type FlClashRuleEntry = {
  type: FlClashRuleType
  value: string
  noResolve?: boolean
  note?: string
}

export type RuleSetMountTarget = {
  slug: string
  /** 绑定出口：DIRECT / REJECT / 具体组名 / "__PRIMARY__"（脚本自动取订阅主组）。 */
  target: string
}

export type ExportProviderSource = "file" | "http"

export type ParsedConfigRule = {
  raw: string
  type: string
  value: string
  target: string
  noResolve: boolean
}

export type ExitHop = {
  name: string
  isNode: boolean
}

export type DecodedGeoLabel = {
  key: string
  label: string
}

export const FLCLASH_MAX_RULES_PER_SET = 3000
export const FLCLASH_MAX_SLUG_LENGTH = 48
export const FLCLASH_MAX_RULE_VALUE_LENGTH = 256

const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,47}$/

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

const RULE_TYPE_SET: ReadonlySet<string> = new Set(FLCLASH_RULE_TYPES)

export const isFlClashRuleType = (value: string): value is FlClashRuleType =>
  RULE_TYPE_SET.has(value)

/** 规整规则集 slug：小写、非字母数字转连字符、去首尾连字符并截断。 */
export const normalizeRuleSetSlug = (input: string): string =>
  input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, FLCLASH_MAX_SLUG_LENGTH)

export const isValidRuleSetSlug = (slug: string): boolean =>
  SLUG_PATTERN.test(slug)

export const normalizeRuleEntry = (
  entry: FlClashRuleEntry
): FlClashRuleEntry | null => {
  const trimmed = entry.value.trim()
  if (trimmed === "" || trimmed.length > FLCLASH_MAX_RULE_VALUE_LENGTH) {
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

export const ruleEntryDedupeKey = (entry: FlClashRuleEntry): string =>
  `${entry.type}|${entry.value}|${entry.noResolve === true ? "1" : "0"}`

export const normalizeRuleEntries = (
  entries: readonly FlClashRuleEntry[]
): FlClashRuleEntry[] => {
  const seen = new Set<string>()
  const result: FlClashRuleEntry[] = []
  for (const raw of entries) {
    const normalized = normalizeRuleEntry(raw)
    if (normalized === null) continue
    const key = ruleEntryDedupeKey(normalized)
    if (seen.has(key)) continue
    seen.add(key)
    result.push(normalized)
    if (result.length >= FLCLASH_MAX_RULES_PER_SET) break
  }
  return result
}

export const formatClassicalPayloadLine = (entry: FlClashRuleEntry): string =>
  entry.noResolve === true
    ? `${entry.type},${entry.value},no-resolve`
    : `${entry.type},${entry.value}`

/** 渲染标准 Mihomo classical 规则集 YAML（每项用 JSON 字符串包裹，防 YAML 语法注入）。 */
export const renderRuleSetYaml = (
  entries: readonly FlClashRuleEntry[]
): string => {
  const normalized = normalizeRuleEntries(entries)
  if (normalized.length === 0) return "payload: []\n"
  const lines = normalized.map(
    (entry) => `  - ${JSON.stringify(formatClassicalPayloadLine(entry))}`
  )
  return `payload:\n${lines.join("\n")}\n`
}

/** 生成可粘贴到自定义配置 / 手机 FlClash / OpenClash 的 rule-providers + rules YAML 片段。 */
export const renderRuleProviderYamlSnippet = (options: {
  mounts: readonly RuleSetMountTarget[]
  setsBySlug: ReadonlyMap<string, { slug: string; localFilePath: string }>
  source: ExportProviderSource
  httpBaseUrl?: string
  intervalSeconds?: number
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
 * 在 FlClash「脚本」页新建并绑定到任意订阅，即可把勾选的规则集自动合并进该订阅。
 */
export const renderFlClashOverrideScript = (options: {
  mounts: readonly RuleSetMountTarget[]
  setsBySlug: ReadonlyMap<string, { slug: string; localFilePath: string }>
  source: ExportProviderSource
  httpBaseUrl?: string
  intervalSeconds?: number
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
 * 解码 GEOIP.metadb / Country.mmdb 的单条记录：
 * - MetaCubeX GEOIP.metadb：直接是 string 或 string[]；
 * - 标准 MaxMind Country.mmdb：{ country: { iso_code, names: { en } } }。
 */
export const extractGeoIpDbLabels = (record: unknown): DecodedGeoLabel[] => {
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

/** 推导主出口链（带环路保护）。 */
export const resolveExitChain = (
  proxies: readonly {
    name: string
    selected: string | null
    members: readonly string[]
  }[],
  preferredStartGroup?: string | null
): ExitHop[] => {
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
