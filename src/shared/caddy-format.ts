/**
 * Caddyfile 的识别与校验。
 *
 * 前后端共用同一份纯函数：本任务只做只读识别，后续写入任务也用这里的校验器，
 * 避免页面校验与真正写盘时的判断各写一套而漂移。
 *
 * 识别的形状是刻意收窄的：只认「本功能自己会写出去的那几种写法」，其余一律
 * 计为无法识别并带上行号，绝不猜测语义，也绝不静默丢弃——读错一条转发规则的
 * 代价是用户以为某条规则不存在，比报错更危险。
 */

/** 托管区域的起止标记，成对出现时其中的规则才算本功能管理。 */
export const CADDY_MANAGED_START = "# hostdeck:rules:start"
export const CADDY_MANAGED_END = "# hostdeck:rules:end"

export type CaddyMatchKind = "host" | "path"
export type CaddyRuleOrigin = "managed" | "external"

/** 从配置文件里识别到的一条转发规则；id 由匹配条件派生，不用随机值。 */
export type ParsedCaddyRule = {
  id: string
  matchKind: CaddyMatchKind
  host: string | null
  pathPrefix: string | null
  stripPrefix: boolean
  upstream: string
  origin: CaddyRuleOrigin
  line: number
}

export type CaddyFileParse = {
  siteAddresses: string[]
  hasGlobalOptionsBlock: boolean
  managedRegion: { startLine: number; endLine: number } | null
  rules: ParsedCaddyRule[]
  unsupported: { line: number; text: string }[]
}

/** 去掉行尾的 \r，兼容 CRLF 文件；行号一律按 1-based 交付。 */
const splitLines = (text: string): string[] =>
  text
    .split("\n")
    .map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line))

const isIgnorable = (trimmed: string): boolean =>
  trimmed === "" || trimmed.startsWith("#")

/** 数花括号时要先去掉行内注释，注释里的花括号不能改变块的边界。 */
const stripComment = (line: string): string => {
  const index = line.indexOf("#")
  return index < 0 ? line : line.slice(0, index)
}

/** 找出与开括号所在行配对的 `}` 行；文件被截断时返回 null。 */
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

/** 取出块内部的有效行；空行与注释行不算内容。 */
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

/** 站点块头按空白或逗号切分地址，块头自身的花括号不参与。 */
const splitSiteAddresses = (header: string): string[] =>
  header
    .replace(/\{$/, "")
    .split(/[\s,]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0)

/** 两个标记行都在、且顺序正确时才算一个托管区域；否则按「没有」处理。 */
export const findManagedRegion = (
  lines: string[]
): { startLine: number; endLine: number } | null => {
  const startLine =
    lines.findIndex((line) => line.trim() === CADDY_MANAGED_START) + 1
  const endLine =
    lines.findIndex((line) => line.trim() === CADDY_MANAGED_END) + 1
  if (startLine === 0 || endLine === 0 || endLine <= startLine) return null
  return { startLine, endLine }
}

/** 提取两个受管标记之间的正文文本与起止行号（1-based）；找不到返回 null。 */
export const extractManagedRegionBody = (
  text: string
): { startLine: number; endLine: number; bodyText: string } | null => {
  const lines = splitLines(text)
  const region = findManagedRegion(lines)
  if (region === null) return null
  return {
    ...region,
    bodyText: lines.slice(region.startLine, region.endLine - 1).join("\n"),
  }
}

const REVERSE_PROXY_PATTERN = /^reverse_proxy\s+(\S+)$/
const HANDLE_PATH_PATTERN = /^handle_path\s+(\S+)\s*\{$/
const HANDLE_PATTERN = /^handle\s+(\S+)\s*\{$/
const HANDLE_MATCHER_PATTERN = /^handle\s+@(\S+)\s*\{$/
const MATCHER_HOST_PATTERN = /^@(\S+)\s+host\s+(\S+)$/

export const parseCaddyfile = (text: string): CaddyFileParse => {
  const lines = splitLines(text)
  const siteAddresses: string[] = []
  const rules: ParsedCaddyRule[] = []
  const unsupported: { line: number; text: string }[] = []
  /** 同一匹配条件可能出现多次，用出现次数派生唯一 id。 */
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
      // 先按区域外处理，扫描结束后再按托管区域改。
      origin: "external",
    })
  }

  /**
   * 识别 handle 家族的一块：块内必须恰好一行 reverse_proxy。
   * 少一行、多一行或写法不认识时，整块都计为无法识别并保留原文行号。
   */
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

  /** 扫描站点块内部，返回站点块闭合行之后的下一行下标。 */
  const scanSiteBody = (startIndex: number): number => {
    /**
     * 每个站点块一份 matcher 映射：同名 matcher 在不同站点块可以指向不同
     * host，共用一份会把别的站点块的 host 套进本块，凭空识别出不存在的规则。
     */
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
          // 没记录过同名 matcher 就无法知道转发目标，不能猜。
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

      // tls 是已知的站点级指令，但与转发规则无关，忽略而不算无法识别。
      if (header === "tls" || header.startsWith("tls ")) {
        index += 1
        continue
      }

      unsupported.push({ line, text: header })
      // 认不出的块整体跳过，避免把块内每一行都重复记一遍。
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
      // 顶层单独一行的花括号就是全局选项块，内部整块只管跳过。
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

type JsonObject = Record<string, unknown>

const asObject = (value: unknown): JsonObject | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : null

const asStringArray = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : []

type ExtractedProxyActions = {
  upstreams: string[]
  stripPathPrefix: string | null
}

/** 递归收集单条路由内部的 reverse_proxy 上游与 strip_path_prefix 改写。 */
const collectProxyActions = (
  handlers: unknown,
  actions: ExtractedProxyActions
): void => {
  if (!Array.isArray(handlers)) return
  for (const item of handlers) {
    const handler = asObject(item)
    if (handler === null) continue
    if (handler.handler === "subroute" && Array.isArray(handler.routes)) {
      for (const routeItem of handler.routes) {
        const route = asObject(routeItem)
        if (route !== null) collectProxyActions(route.handle, actions)
      }
      continue
    }
    if (
      handler.handler === "rewrite" &&
      typeof handler.strip_path_prefix === "string"
    ) {
      actions.stripPathPrefix = handler.strip_path_prefix
      continue
    }
    if (
      handler.handler === "reverse_proxy" &&
      Array.isArray(handler.upstreams)
    ) {
      const transport = asObject(handler.transport)
      const hasTls = transport !== null && asObject(transport.tls) !== null
      for (const upstreamItem of handler.upstreams) {
        const upstream = asObject(upstreamItem)
        if (upstream === null || typeof upstream.dial !== "string") continue
        actions.upstreams.push(
          hasTls ? `https://${upstream.dial}` : upstream.dial
        )
      }
    }
  }
}

const findMatchingLine = (lines: string[], needles: string[]): number => {
  for (const needle of needles) {
    if (!needle) continue
    const index = lines.findIndex((line) => line.includes(needle))
    if (index >= 0) return index + 1
  }
  return 1
}

/**
 * 从 `caddy adapt` 输出的标准 Caddy JSON 中提取 `host` / `path` 转发规则。
 *
 * 无匹配条件的整站兜底反代（如独立监听端口 `:51511` 的 `reverse_proxy`）与非反代
 * 指令（`tls`、`encode`、`respond`、`file_server` 等）会被安全忽略，不产生误报。
 */
export const extractRulesFromCaddyConfigJson = (
  config: unknown,
  sourceText: string,
  origin: CaddyRuleOrigin = "external"
): ParsedCaddyRule[] => {
  const root = asObject(config)
  const apps = asObject(root?.apps)
  const http = asObject(apps?.http)
  const servers = asObject(http?.servers)
  if (servers === null) return []

  const lines = splitLines(sourceText)
  const rules: ParsedCaddyRule[] = []
  const idCounts = new Map<string, number>()

  const pushRule = (input: {
    matchKind: CaddyMatchKind
    host: string | null
    pathPrefix: string | null
    stripPrefix: boolean
    upstream: string
  }): void => {
    const base =
      input.matchKind === "host"
        ? `host:${input.host ?? ""}`
        : `path:${input.pathPrefix ?? ""}`
    const count = (idCounts.get(base) ?? 0) + 1
    idCounts.set(base, count)
    const line = findMatchingLine(lines, [
      input.matchKind === "host"
        ? (input.host ?? "")
        : (input.pathPrefix ?? ""),
      input.upstream,
    ])
    rules.push({
      id: `${origin}:${base}#${count}`,
      matchKind: input.matchKind,
      host: input.host,
      pathPrefix: input.pathPrefix,
      stripPrefix: input.stripPrefix,
      upstream: input.upstream,
      origin,
      line,
    })
  }

  const visitRoutes = (routeList: unknown): void => {
    if (!Array.isArray(routeList)) return
    for (const item of routeList) {
      const route = asObject(item)
      if (route === null) continue
      const matches = Array.isArray(route.match) ? route.match : []
      if (matches.length === 0) {
        // 站点块里的指令会被 caddy adapt 包在一层无 match 的 subroute 中，继续下钻。
        if (Array.isArray(route.handle)) {
          for (const h of route.handle) {
            const handler = asObject(h)
            if (
              handler !== null &&
              handler.handler === "subroute" &&
              Array.isArray(handler.routes)
            ) {
              visitRoutes(handler.routes)
            }
          }
        }
        continue
      }

      if (matches.length !== 1) continue
      const match = asObject(matches[0])
      if (match === null) continue
      const hosts = asStringArray(match.host)
      const paths = asStringArray(match.path)
      // 同时限制了 host 与 path、或含其它复杂 matcher 的路由交给人工维护，不强行映射。
      const matchKeys = Object.keys(match)
      const actions: ExtractedProxyActions = {
        upstreams: [],
        stripPathPrefix: null,
      }
      collectProxyActions(route.handle, actions)
      if (actions.upstreams.length !== 1) continue
      const upstream = actions.upstreams[0] ?? ""

      if (
        hosts.length === 1 &&
        paths.length === 0 &&
        matchKeys.every((key) => key === "host")
      ) {
        pushRule({
          matchKind: "host",
          host: hosts[0] ?? null,
          pathPrefix: null,
          stripPrefix: false,
          upstream,
        })
      } else if (
        paths.length === 1 &&
        hosts.length === 0 &&
        matchKeys.every((key) => key === "path")
      ) {
        const pathPrefix = paths[0] ?? ""
        pushRule({
          matchKind: "path",
          host: null,
          pathPrefix,
          stripPrefix: actions.stripPathPrefix !== null,
          upstream,
        })
      }
    }
  }

  for (const server of Object.values(servers)) {
    const serverObj = asObject(server)
    if (serverObj === null) continue
    visitRoutes(serverObj.routes)
  }

  return rules
}

const FORBIDDEN_CHARACTERS = /[\s{}#`"']/

/** 校验一条 host 匹配条件；合法返回 null，非法返回中文原因。 */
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

/** 校验一条路径前缀；合法返回 null，非法返回中文原因。 */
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

/** 常规域名：标签以字母或数字开头结尾，不允许下划线。 */
const DOMAIN_PATTERN =
  /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*$/

/** 校验转发目标；合法返回 null，非法返回中文原因。 */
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

/** 归一化路径前缀，供后续判断两条规则是否重叠；只去掉结尾的 * 与多余的 /。 */
export const normalizeCaddyPathPrefix = (value: string): string => {
  const withoutWildcard = value.replace(/\*+$/, "")
  if (withoutWildcard.length <= 1) return withoutWildcard
  return withoutWildcard.replace(/\/+$/, "")
}

/**
 * 受管区域文本的生成、替换与指纹。
 *
 * 这里定义「本功能写进配置文件的内容」的唯一形状：应用（#4）与页面预览（#5）
 * 都调这些函数，避免各处手写文本而漂移。入参只取生成必需字段，不依赖契约类型。
 */

/** 生成只看这些字段；契约里的 name / note / 时间戳都不进配置文件。 */
export type CaddyRuleSignatureInput = {
  matchKind: CaddyMatchKind
  host: string | null
  pathPrefix: string | null
  stripPrefix: boolean
  upstream: string
  enabled: boolean
  sortOrder: number
}

export type ManagedRuleForGenerate = CaddyRuleSignatureInput & {
  id: string
  name?: string
  note?: string
}

export type ManagedCaddyRuleRecord = {
  id: string
  name: string
  note: string
  matchKind: CaddyMatchKind
  host: string | null
  pathPrefix: string | null
  stripPrefix: boolean
  upstream: string
  enabled: boolean
  sortOrder: number
  line: number
}

export type CaddyTlsBinding = {
  listen: string[]
  certFile: string
  keyFile: string | null
}

/** 受管区域内的说明行，随标记一起写进文件，提醒不要手工改。 */
export const CADDY_MANAGED_NOTICE =
  "# 本区域由 hostdeck 生成，手工改动会在下次应用时被覆盖。"
export const CADDY_DISABLED_PREFIX = "# [disabled] "
const CADDY_META_PREFIX = "# hostdeck:meta "

/** 站点块一层的缩进：标记行与规则块同层。 */
const INDENT = "\t"

/** FNV-1a 取 4 位十六进制，用来区分被截断的 id。 */
const hashSuffix = (value: string): string => {
  let hash = 0x811c9dc5
  for (const character of value) {
    hash ^= character.codePointAt(0) ?? 0
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, "0").slice(0, 4)
}

/**
 * 由规则 id 派生 matcher 名：同一 id 永远得到同一名字（重新生成文件不会无谓
 * 改动），不同 id 得到不同名字，总长不超过 20 个字符。
 */
export const caddyMatcherName = (id: string): string => {
  const alphanumeric = id.replace(/[^A-Za-z0-9]/g, "")
  return `hd_${alphanumeric.slice(0, 13)}${hashSuffix(id)}`
}

const defaultRuleLabel = (rule: {
  matchKind: CaddyMatchKind
  host: string | null
  pathPrefix: string | null
}): string =>
  rule.matchKind === "host" ? (rule.host ?? "") : (rule.pathPrefix ?? "")

/**
 * 生成两个标记之间的正文行，不含标记行与站点块花括号。
 * 停用的规则以 `# [disabled] ` 注释保留在原处；没有任何规则时返回空串。
 */
export const generateManagedRules = (
  rules: ManagedRuleForGenerate[]
): string => {
  const sorted = [...rules].sort(
    (left, right) =>
      left.sortOrder - right.sortOrder || (left.id < right.id ? -1 : 1)
  )
  if (sorted.length === 0) return ""

  const lines = [`${INDENT}${CADDY_MANAGED_NOTICE}`]
  for (const rule of sorted) {
    const label = defaultRuleLabel(rule)
    const customName =
      rule.name !== undefined && rule.name.trim() !== "" && rule.name !== label
    const customNote = rule.note !== undefined && rule.note.trim() !== ""
    if (customName || customNote) {
      lines.push(
        `${INDENT}${CADDY_META_PREFIX}${JSON.stringify({
          name: rule.name ?? label,
          note: rule.note ?? "",
        })}`
      )
    }

    const ruleLines: string[] = []
    if (rule.matchKind === "host") {
      const matcher = caddyMatcherName(rule.id)
      ruleLines.push(`@${matcher} host ${rule.host ?? ""}`)
      ruleLines.push(`handle @${matcher} {`)
    } else {
      const directive = rule.stripPrefix ? "handle_path" : "handle"
      ruleLines.push(`${directive} ${rule.pathPrefix ?? ""} {`)
    }
    ruleLines.push(`\treverse_proxy ${rule.upstream}`)
    ruleLines.push("}")

    for (const line of ruleLines) {
      lines.push(
        rule.enabled
          ? `${INDENT}${line}`
          : `${INDENT}${CADDY_DISABLED_PREFIX}${line}`
      )
    }
  }
  return `${lines.join("\n")}\n`
}

const parseMetaComment = (
  trimmed: string
): { name?: string; note?: string } | null => {
  if (!trimmed.startsWith(CADDY_META_PREFIX)) return null
  try {
    const raw: unknown = JSON.parse(trimmed.slice(CADDY_META_PREFIX.length))
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      return null
    }
    const record = raw as { name?: unknown; note?: unknown }
    return {
      name: typeof record.name === "string" ? record.name : undefined,
      note: typeof record.note === "string" ? record.note : undefined,
    }
  } catch {
    return null
  }
}

/**
 * 解析受管区域正文：同时还原启用规则与 `# [disabled] ` 注释规则，并读取紧邻的
 * `# hostdeck:meta` 备注信息，保证不依赖数据库也能完整持久化规则。
 */
export const parseManagedRegionRules = (
  bodyText: string,
  regionStartLine = 1
): { rules: ManagedCaddyRuleRecord[]; unsupportedLines: number } => {
  const lines = splitLines(bodyText)
  const rules: ManagedCaddyRuleRecord[] = []
  const idCounts = new Map<string, number>()
  let unsupportedLines = 0
  let pendingMeta: { name?: string; note?: string } | null = null

  const appendParsedSnippet = (
    snippet: string,
    enabled: boolean,
    baseLine: number
  ): void => {
    const parsed = parseCaddyfile(`:0 {\n${snippet}\n}`)
    unsupportedLines += parsed.unsupported.length
    for (const item of parsed.rules) {
      const base =
        item.matchKind === "host"
          ? `host:${item.host ?? ""}`
          : `path:${item.pathPrefix ?? ""}`
      const count = (idCounts.get(base) ?? 0) + 1
      idCounts.set(base, count)
      const defaultName = defaultRuleLabel(item)
      rules.push({
        id: `${base}#${count}`,
        name: pendingMeta?.name?.trim() || defaultName,
        note: pendingMeta?.note ?? "",
        matchKind: item.matchKind,
        host: item.host,
        pathPrefix: item.pathPrefix,
        stripPrefix: item.stripPrefix,
        upstream: item.upstream,
        enabled,
        sortOrder: rules.length,
        line: regionStartLine + baseLine,
      })
      pendingMeta = null
    }
  }

  let index = 0
  while (index < lines.length) {
    const trimmed = (lines[index] ?? "").trim()
    if (trimmed === "") {
      index += 1
      continue
    }
    const meta = parseMetaComment(trimmed)
    if (meta !== null) {
      pendingMeta = meta
      index += 1
      continue
    }
    if (trimmed.startsWith(CADDY_DISABLED_PREFIX.trimEnd())) {
      const start = index
      const disabledLines: string[] = []
      while (index < lines.length) {
        const current = (lines[index] ?? "").trim()
        if (!current.startsWith(CADDY_DISABLED_PREFIX.trimEnd())) break
        disabledLines.push(
          current.startsWith(CADDY_DISABLED_PREFIX)
            ? current.slice(CADDY_DISABLED_PREFIX.length)
            : current.slice(CADDY_DISABLED_PREFIX.trimEnd().length)
        )
        index += 1
      }
      appendParsedSnippet(disabledLines.join("\n"), false, start + 1)
      pendingMeta = null
      continue
    }
    if (trimmed.startsWith("#")) {
      index += 1
      continue
    }

    // 收集连续的非注释语句（一次完整规则：可选 @matcher 行 + handle/handle_path 块）
    const start = index
    const activeLines: string[] = []
    if (MATCHER_HOST_PATTERN.test(trimmed)) {
      activeLines.push(lines[index] ?? "")
      index += 1
    }
    if (index < lines.length) {
      const blockHeader = (lines[index] ?? "").trim()
      if (blockHeader.endsWith("{")) {
        const end = findBlockEnd(lines, index)
        const sliceEnd = end === null ? lines.length : end + 1
        for (let i = index; i < sliceEnd; i++) {
          activeLines.push(lines[i] ?? "")
        }
        index = sliceEnd
      } else {
        activeLines.push(lines[index] ?? "")
        index += 1
      }
    }
    appendParsedSnippet(activeLines.join("\n"), true, start + 1)
    pendingMeta = null
  }

  return { rules, unsupportedLines }
}

/**
 * 从 `caddy adapt` 输出的标准 JSON 中提取各监听端口绑定的 TLS 证书文件路径。
 */
export const extractTlsBindingsFromCaddyConfigJson = (
  config: unknown
): CaddyTlsBinding[] => {
  const root = asObject(config)
  const tls = asObject(root?.tls)
  const certificates = asObject(tls?.certificates)
  const loadFiles = Array.isArray(certificates?.load_files)
    ? certificates.load_files
    : []
  const apps = asObject(root?.apps)
  const http = asObject(apps?.http)
  const servers = asObject(http?.servers)

  const tagToListens = new Map<string, Set<string>>()
  if (servers !== null) {
    for (const serverItem of Object.values(servers)) {
      const server = asObject(serverItem)
      if (server === null) continue
      const listens = asStringArray(server.listen)
      const policies = Array.isArray(server.tls_connection_policies)
        ? server.tls_connection_policies
        : []
      for (const policyItem of policies) {
        const policy = asObject(policyItem)
        const selection = asObject(policy?.certificate_selection)
        const tags = asStringArray(selection?.any_tag)
        for (const tag of tags) {
          let set = tagToListens.get(tag)
          if (!set) {
            set = new Set<string>()
            tagToListens.set(tag, set)
          }
          for (const addr of listens) set.add(addr)
        }
      }
    }
  }

  const byCertKey = new Map<
    string,
    { certFile: string; keyFile: string | null; listens: Set<string> }
  >()
  for (const item of loadFiles) {
    const entry = asObject(item)
    if (entry === null || typeof entry.certificate !== "string") continue
    const certFile = entry.certificate
    const keyFile = typeof entry.key === "string" ? entry.key : null
    const id = `${certFile}\0${keyFile ?? ""}`
    let record = byCertKey.get(id)
    if (!record) {
      record = { certFile, keyFile, listens: new Set<string>() }
      byCertKey.set(id, record)
    }
    for (const tag of asStringArray(entry.tags)) {
      const listens = tagToListens.get(tag)
      if (!listens) continue
      for (const addr of listens) record.listens.add(addr)
    }
  }

  return [...byCertKey.values()].map((item) => ({
    listen: [...item.listens],
    certFile: item.certFile,
    keyFile: item.keyFile,
  }))
}

/** 用于前端对比草稿编辑与文件内容是否一致的完整指纹（包含 name 与 note）。 */
export const caddyDraftFingerprint = (
  rules: {
    name: string
    note: string
    matchKind: CaddyMatchKind
    host: string | null
    pathPrefix: string | null
    stripPrefix: boolean
    upstream: string
    enabled: boolean
    sortOrder: number
  }[]
): string =>
  JSON.stringify(
    [...rules]
      .sort((left, right) => left.sortOrder - right.sortOrder)
      .map((rule) => [
        rule.name,
        rule.note,
        rule.matchKind,
        rule.host,
        rule.pathPrefix,
        rule.stripPrefix,
        rule.upstream,
        rule.enabled,
      ])
  )

/**
 * 只替换两个标记行之间的内容：标记行本身与文件其余部分逐字节保持原样，
 * 换行风格（LF / CRLF）按原文件写回。找不到成对标记时原样返回。
 */
export const replaceManagedRegion = (
  text: string,
  body: string
): { text: string; replaced: boolean } => {
  const lines = text.split("\n")
  const startIndex = lines.findIndex(
    (line) => line.trim() === CADDY_MANAGED_START
  )
  const endIndex =
    startIndex < 0
      ? -1
      : lines.findIndex(
          (line, index) =>
            index > startIndex && line.trim() === CADDY_MANAGED_END
        )
  if (startIndex < 0 || endIndex < 0) return { text, replaced: false }

  // 换行风格跟着标记行走：CRLF 文件里每行末尾都带 \r。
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

/**
 * 规则集合的稳定指纹：只纳入会写进文件的字段，按 sortOrder 排序后序列化，
 * 因此改名或改备注不算变化，改顺序、上游、启停或匹配方式才算。
 */
export const caddyRulesSignature = (rules: CaddyRuleSignatureInput[]): string =>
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
