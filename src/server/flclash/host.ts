import { existsSync } from "node:fs"
import { lstat, readdir, readFile } from "node:fs/promises"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { logduck } from "@server/common/logduck/client"
import { PublicOperationError } from "@server/common/public-error"
import { resolveEffectiveFlClashSettings } from "@server/server-config/service"
import type {
  FlClashClientKind,
  FlClashEffectiveGroup,
  FlClashProvider,
  FlClashProviderFile,
  FlClashProviderNode,
  FlClashProvidersResponse,
  FlClashRoutingResponse,
  FlClashRuntimeConfig,
  FlClashSubscriptionInfo,
} from "@shared/api-contract"
import { parseConfigRuleLine } from "@shared/flclash-rules"
import { requestControllerRead } from "./controller"
import { parseYamlRecord } from "./discovery"

/**
 * FlClash 宿主目录只读解析层：
 * - 读取 config.yaml（代理源、代理组、生效规则、脱敏原文）；
 * - 以 readOnly 模式打开 database.sqlite 补充订阅 URL 与更新时间（失败时静默降级）；
 * - 读取 profiles/<id>.yaml 展示节点明细与原文。
 *
 * 绝不对 FlClash 目录执行任何写操作。
 */

const PROFILE_NODES_LIMIT = 300
const MAX_FILE_CHARS = 2_000_000
const MATCHED_PREVIEW_LIMIT = 50

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const stableKey = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(stableKey).join(",")}]`
  if (isRecord(value)) {
    return `{${Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${key}:${stableKey(item)}`)
      .join(",")}}`
  }
  return JSON.stringify(value) ?? "null"
}

/** 脱敏运行时 config.yaml 的顶层 secret 字段，避免凭据暴露到前端。 */
export const sanitizeRuntimeConfigYaml = (text: string): string =>
  text.replace(/^(secret:\s*)(.+)$/m, '$1"*** (已脱敏)"')

/** 从 FlClash 的 Drift database.sqlite 只读提取 profiles 元数据（容忍 schema 差异）。 */
type HostDbProfile = {
  id: string
  label: string | null
  url: string | null
  updatedAt: number | null
  subscriptionInfo: FlClashSubscriptionInfo | null
}

const parseTimestampSeconds = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    // Drift DateTimeColumn 可能存秒或毫秒
    return value > 10_000_000_000 ? Math.floor(value / 1000) : Math.floor(value)
  }
  if (typeof value === "string" && value.trim() !== "") {
    const asNumber = Number(value)
    if (Number.isFinite(asNumber) && asNumber > 0) {
      return asNumber > 10_000_000_000
        ? Math.floor(asNumber / 1000)
        : Math.floor(asNumber)
    }
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed)) return Math.floor(parsed / 1000)
  }
  return null
}

const toPositiveInt = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return Math.floor(value)
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value)
    if (Number.isFinite(parsed) && parsed > 0) return Math.floor(parsed)
  }
  return null
}

/**
 * 归一化 Mihomo / FlClash 的订阅用量结构：
 * - 字段名兼容 Upload/upload、Expire/expire（Mihomo 用大写，宿主数据库用小写）；
 * - Expire 为 0 或缺失时归一化为 null；
 * - 全部为 0 且无到期时间视为「没有订阅信息」，返回 null 避免前端展示空用量。
 */
export const normalizeSubscriptionInfo = (
  value: unknown
): FlClashSubscriptionInfo | null => {
  if (!isRecord(value)) return null
  const source = isRecord(value.subscriptionInfo)
    ? value.subscriptionInfo
    : value
  const upload = toPositiveInt(source.Upload ?? source.upload) ?? 0
  const download = toPositiveInt(source.Download ?? source.download) ?? 0
  const total = toPositiveInt(source.Total ?? source.total) ?? 0
  const expire = toPositiveInt(source.Expire ?? source.expire)
  if (upload === 0 && download === 0 && total === 0 && expire === null) {
    return null
  }
  return { upload, download, total, expire }
}

/** 从 GET /providers/proxies 响应按 provider 名称提取 subscriptionInfo。 */
export const extractControllerSubscriptionInfo = (
  payload: unknown
): Map<string, FlClashSubscriptionInfo> => {
  const result = new Map<string, FlClashSubscriptionInfo>()
  if (!isRecord(payload)) return result
  // Mihomo 返回 { providers: { [name]: Provider } }；缺 providers 包装时直接按映射遍历
  const providers = isRecord(payload.providers) ? payload.providers : payload
  for (const [name, entry] of Object.entries(providers)) {
    if (!isRecord(entry)) continue
    const info = normalizeSubscriptionInfo(entry)
    if (info !== null) result.set(name, info)
  }
  return result
}

/** 控制接口关闭、不可达或超时只降级为无用量，不阻断订阅列表读取。 */
const readControllerSubscriptionInfo = async (): Promise<
  Map<string, FlClashSubscriptionInfo>
> => {
  try {
    const { value } = await requestControllerRead("providers")
    return extractControllerSubscriptionInfo(value)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(`读取 FlClash 控制器订阅流量失败，已降级为空：${detail}`, {
      tag: "flclash",
    })
    return new Map()
  }
}

const parseDbSubscriptionInfo = (
  raw: unknown
): FlClashSubscriptionInfo | null => {
  if (typeof raw !== "string" || raw.trim() === "") return null
  try {
    return normalizeSubscriptionInfo(JSON.parse(raw) as unknown)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(`解析 FlClash 数据库订阅信息失败：${detail}`, {
      tag: "flclash",
    })
    throw new Error(`解析 FlClash 数据库订阅信息失败：${detail}`, {
      cause: error,
    })
  }
}

export const readHostDbProfiles = (
  dataDir = resolveEffectiveFlClashSettings().dataDir
): Map<string, HostDbProfile> => {
  const result = new Map<string, HostDbProfile>()
  const dbPath = path.join(dataDir, "database.sqlite")
  if (!existsSync(dbPath)) return result
  let db: DatabaseSync | null = null
  try {
    db = new DatabaseSync(dbPath, { readOnly: true, timeout: 1500 })
    const columns = db
      .prepare("PRAGMA table_info(profiles)")
      .all()
      .map((row) => String((row as Record<string, unknown>).name ?? ""))
    if (!columns.includes("id")) return result

    const labelCol = columns.includes("label")
      ? "label"
      : columns.includes("name")
        ? "name"
        : null
    const urlCol = columns.includes("url") ? "url" : null
    const updatedCol = columns.includes("last_update_date")
      ? "last_update_date"
      : columns.includes("lastUpdateDate")
        ? "lastUpdateDate"
        : null
    const subscriptionCol = columns.includes("subscription_info")
      ? "subscription_info"
      : columns.includes("subscriptionInfo")
        ? "subscriptionInfo"
        : null

    const selectCols = [
      "id",
      labelCol,
      urlCol,
      updatedCol,
      subscriptionCol,
    ].filter((col): col is string => col !== null)
    const rows = db
      .prepare(`SELECT ${selectCols.join(", ")} FROM profiles`)
      .all() as Record<string, unknown>[]

    for (const row of rows) {
      const id = String(row.id ?? "").trim()
      if (id === "") continue
      const label =
        labelCol && typeof row[labelCol] === "string" && row[labelCol].trim()
          ? row[labelCol].trim()
          : null
      const url =
        urlCol && typeof row[urlCol] === "string" && row[urlCol].trim()
          ? row[urlCol].trim()
          : null
      const updatedAt = updatedCol
        ? parseTimestampSeconds(row[updatedCol])
        : null
      const subscriptionInfo = subscriptionCol
        ? parseDbSubscriptionInfo(row[subscriptionCol])
        : null
      result.set(id, { id, label, url, updatedAt, subscriptionInfo })
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(`读取 FlClash 宿主配置库失败（${dbPath}）：${detail}`, {
      tag: "flclash",
    })
    throw error
  } finally {
    db?.close()
  }
  return result
}

export const readRuntimeConfigDoc = async (
  dataDir = resolveEffectiveFlClashSettings().dataDir
): Promise<{
  filePath: string
  text: string
  modified: number
  size: number
  doc: Record<string, unknown>
}> => {
  const filePath = path.join(dataDir, "config.yaml")
  let text: string
  let modified = 0
  let size = 0
  try {
    const [info, content] = await Promise.all([
      lstat(filePath),
      readFile(filePath, "utf8"),
    ])
    modified = Math.floor(info.mtimeMs / 1000)
    size = info.size
    text = content
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new PublicOperationError(
        404,
        `找不到 FlClash / Mihomo 运行时配置：${filePath}（请先启动代理服务）`
      )
    }
    throw error
  }
  return { filePath, text, modified, size, doc: parseYamlRecord(text) }
}

type ParsedNodes = {
  totalCount: number
  nodes: FlClashProviderNode[]
  nodesTruncated: boolean
  allNames: string[]
}

const parseProxyItems = (rawProxies: unknown): ParsedNodes => {
  const entries: { node: FlClashProviderNode; key: string }[] = []
  const allNames: string[] = []
  for (const item of Array.isArray(rawProxies) ? rawProxies : []) {
    if (!isRecord(item) || typeof item.name !== "string") continue
    const { name: _, ...rest } = item
    allNames.push(item.name)
    entries.push({
      node: {
        name: item.name,
        type: typeof item.type === "string" ? item.type : "未知",
        server: typeof item.server === "string" ? item.server : "",
        port: typeof item.port === "number" ? item.port : null,
        duplicateOf: null,
      },
      key: stableKey(rest),
    })
  }
  const firstSeen = new Map<string, number>()
  const nodes = entries.slice(0, PROFILE_NODES_LIMIT).map((entry, position) => {
    const first = firstSeen.get(entry.key)
    if (first === undefined) firstSeen.set(entry.key, position + 1)
    return { ...entry.node, duplicateOf: first ?? null }
  })
  return {
    totalCount: entries.length,
    nodes,
    nodesTruncated: entries.length > PROFILE_NODES_LIMIT,
    allNames,
  }
}

const parseProfileNodes = async (filePath: string): Promise<ParsedNodes> => {
  let text: string
  try {
    text = await readFile(filePath, "utf8")
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
      return { totalCount: 0, nodes: [], nodesTruncated: false, allNames: [] }
    }
    throw error
  }
  return parseProxyItems(parseYamlRecord(text).proxies)
}

/** 从 Mihomo filter 语法（可能带 (?i) 前缀）编译 JS RegExp。 */
export const compileMihomoFilter = (pattern: string | null): RegExp | null => {
  if (!pattern || pattern.trim() === "") return null
  const trimmed = pattern.trim()
  const caseInsensitive = trimmed.startsWith("(?i)")
  const body = caseInsensitive ? trimmed.slice(4) : trimmed
  try {
    return new RegExp(body, caseInsensitive ? "i" : undefined)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(`编译 Mihomo 正则过滤失败（${pattern}）：${detail}`, {
      tag: "flclash",
    })
    return null
  }
}

type ProviderSourceInfo = {
  id: string
  name: string
  providerType: string | null
  filePath: string | null
  url: string | null
  inRuntimeConfig: boolean
  usedByGroups: string[]
}

export const INLINE_PROVIDER_ID = "__inline__"

/** 订阅标识只允许单段文件名安全字符，禁止路径分隔与上跳。 */
export const isValidProviderId = (id: string): boolean =>
  id !== "" &&
  path.basename(id) === id &&
  !id.includes("..") &&
  /^[A-Za-z0-9._-]+$/.test(id)

const isWithinDir = (rootDir: string, targetPath: string): boolean => {
  const realRoot = path.resolve(rootDir)
  const resolved = path.resolve(targetPath)
  return resolved === realRoot || resolved.startsWith(`${realRoot}${path.sep}`)
}

const safeProviderId = (providerName: string, usedIds: Set<string>): string => {
  const ascii = providerName
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
  let candidate =
    ascii && /^[A-Za-z0-9._-]+$/.test(ascii) && ascii !== INLINE_PROVIDER_ID
      ? ascii
      : `provider-${Buffer.from(providerName, "utf8").toString("hex").slice(0, 24)}`
  let suffix = 2
  while (usedIds.has(candidate)) {
    candidate = `${ascii || "provider"}-${suffix++}`
  }
  return candidate
}

const resolveImplicitProviderFile = async (
  dataDir: string,
  providerName: string
): Promise<string | null> => {
  if (
    providerName === "" ||
    providerName.includes("/") ||
    providerName.includes("\\") ||
    providerName.includes("..")
  ) {
    return null
  }
  const candidates = [
    path.join(dataDir, "proxy_providers", providerName),
    path.join(dataDir, "proxy_providers", `${providerName}.yaml`),
    path.join(dataDir, "providers", providerName),
    path.join(dataDir, "providers", `${providerName}.yaml`),
  ]
  for (const candidate of candidates) {
    if (!isWithinDir(dataDir, candidate)) continue
    try {
      const info = await lstat(candidate)
      if (info.isFile()) return candidate
    } catch {
      // 继续尝试下一个默认缓存路径
    }
  }
  return null
}

/**
 * 探测代理宿主类型：存在 database.sqlite / profiles 目录或明确属于 FlClash 路径时
 * 判定为 "flclash"，否则按纯独立 "mihomo" 内核处理（禁用 FlClash 专有读取）。
 */
export const detectProxyClientKind = (
  dataDir = resolveEffectiveFlClashSettings().dataDir
): FlClashClientKind => {
  const resolved = path.resolve(dataDir)
  const lower = resolved.toLowerCase()
  const base = path.basename(lower)
  if (
    existsSync(path.join(resolved, "database.sqlite")) ||
    existsSync(path.join(resolved, "profiles")) ||
    lower.includes("com.follow.clash") ||
    base === "flclash"
  ) {
    return "flclash"
  }
  return "mihomo"
}

const collectProviderSources = async (
  dataDir: string,
  doc: Record<string, unknown>,
  dbProfiles: Map<string, HostDbProfile>,
  clientKind: FlClashClientKind
): Promise<ProviderSourceInfo[]> => {
  const profilesDir = path.join(dataDir, "profiles")
  const groups = Array.isArray(doc["proxy-groups"]) ? doc["proxy-groups"] : []
  const usedByMap = new Map<string, string[]>()
  for (const group of groups) {
    if (!isRecord(group) || typeof group.name !== "string") continue
    const uses = Array.isArray(group.use) ? group.use : []
    for (const providerName of uses) {
      if (typeof providerName !== "string") continue
      const list = usedByMap.get(providerName) ?? []
      list.push(group.name)
      usedByMap.set(providerName, list)
    }
  }

  const byId = new Map<string, ProviderSourceInfo>()
  const usedIds = new Set<string>([INLINE_PROVIDER_ID])
  const rawProviders = doc["proxy-providers"]
  if (isRecord(rawProviders)) {
    for (const [providerName, config] of Object.entries(rawProviders)) {
      if (!isRecord(config)) continue
      const providerType =
        typeof config.type === "string" && config.type.trim() !== ""
          ? config.type.trim().toLowerCase()
          : null
      const url =
        typeof config.url === "string" && config.url.trim() !== ""
          ? config.url.trim()
          : null
      const rawPath =
        typeof config.path === "string" && config.path.trim() !== ""
          ? config.path.trim()
          : null
      let filePath: string | null = null
      let id = ""
      if (rawPath) {
        filePath = path.resolve(dataDir, rawPath)
        const fileName = path.basename(filePath)
        const stem = fileName.replace(/\.yaml$/i, "")
        id =
          stem && /^[A-Za-z0-9._-]+$/.test(stem) && !usedIds.has(stem)
            ? stem
            : safeProviderId(providerName, usedIds)
      } else if (url) {
        filePath = await resolveImplicitProviderFile(dataDir, providerName)
        id = safeProviderId(providerName, usedIds)
      } else {
        continue
      }
      usedIds.add(id)
      byId.set(id, {
        id,
        name: providerName,
        providerType,
        filePath,
        url,
        inRuntimeConfig: true,
        usedByGroups: usedByMap.get(providerName) ?? [],
      })
    }
  }

  // 仅 FlClash 宿主才补充扫描桌面端 profiles 目录中未挂载的其他订阅文件
  if (clientKind === "flclash") {
    try {
      const files = await readdir(profilesDir)
      for (const file of files) {
        if (!file.endsWith(".yaml")) continue
        const id = file.slice(0, -".yaml".length)
        if (id === "" || byId.has(id)) continue
        const dbMeta = dbProfiles.get(id)
        byId.set(id, {
          id,
          name: dbMeta?.label ?? id,
          providerType: "file",
          filePath: path.join(profilesDir, file),
          url: null,
          inRuntimeConfig: false,
          usedByGroups: [],
        })
      }
    } catch {
      // profiles 目录不存在时不报错
    }
  }

  return [...byId.values()].sort((left, right) => {
    if (left.inRuntimeConfig !== right.inRuntimeConfig) {
      return left.inRuntimeConfig ? -1 : 1
    }
    return left.name.localeCompare(right.name)
  })
}

export const readFlClashProviders = async (
  dataDir = resolveEffectiveFlClashSettings().dataDir
): Promise<FlClashProvidersResponse> => {
  const clientKind = detectProxyClientKind(dataDir)
  // 控制接口探测与磁盘读取并行，避免控制器超时拖慢列表
  const controllerSubscriptionInfo = readControllerSubscriptionInfo()
  const { doc, modified } = await readRuntimeConfigDoc(dataDir)
  const dbProfiles =
    clientKind === "flclash" ? readHostDbProfiles(dataDir) : new Map()
  const sources = await collectProviderSources(
    dataDir,
    doc,
    dbProfiles,
    clientKind
  )
  const controllerInfo = await controllerSubscriptionInfo

  const providers: FlClashProvider[] = await Promise.all(
    sources.map(async (source) => {
      const dbMeta = dbProfiles.get(source.id)
      const parsed = source.filePath
        ? await parseProfileNodes(source.filePath)
        : { totalCount: 0, nodes: [], nodesTruncated: false, allNames: [] }
      const fileMtime = source.filePath
        ? await lstat(source.filePath)
            .then((info) => Math.floor(info.mtimeMs / 1000))
            .catch(() => null)
        : null
      return {
        id: source.id,
        name: source.name,
        providerType: source.providerType,
        updatable: source.inRuntimeConfig && source.providerType === "http",
        url: dbMeta?.url ?? source.url ?? null,
        updatedAt: dbMeta?.updatedAt ?? fileMtime,
        inRuntimeConfig: source.inRuntimeConfig,
        usedByGroups: source.usedByGroups,
        nodeCount: parsed.totalCount,
        nodes: parsed.nodes,
        nodesTruncated: parsed.nodesTruncated,
        // 运行中的控制接口最准确；控制接口未提供时回退到宿主数据库的订阅快照
        subscriptionInfo:
          controllerInfo.get(source.name) ?? dbMeta?.subscriptionInfo ?? null,
      }
    })
  )

  const inlineParsed = parseProxyItems(doc.proxies)
  if (inlineParsed.totalCount > 0) {
    const inlineNameSet = new Set(inlineParsed.allNames)
    const groups = Array.isArray(doc["proxy-groups"]) ? doc["proxy-groups"] : []
    const usedByGroups: string[] = []
    for (const group of groups) {
      if (!isRecord(group) || typeof group.name !== "string") continue
      const members = Array.isArray(group.proxies) ? group.proxies : []
      if (
        members.some(
          (member) => typeof member === "string" && inlineNameSet.has(member)
        )
      ) {
        usedByGroups.push(group.name)
      }
    }
    providers.push({
      id: INLINE_PROVIDER_ID,
      name: "内联节点（config.yaml）",
      providerType: null,
      updatable: false,
      url: null,
      updatedAt: modified,
      inRuntimeConfig: true,
      usedByGroups,
      nodeCount: inlineParsed.totalCount,
      nodes: inlineParsed.nodes,
      nodesTruncated: inlineParsed.nodesTruncated,
      subscriptionInfo: null,
    })
  }

  return {
    dataDir,
    clientKind,
    sampledAt: Math.floor(Date.now() / 1000),
    providers,
  }
}

export const readFlClashProviderFile = async (
  id: string,
  dataDir = resolveEffectiveFlClashSettings().dataDir
): Promise<FlClashProviderFile> => {
  if (!isValidProviderId(id)) {
    throw new PublicOperationError(400, "非法的订阅标识")
  }
  const { filePath, text, doc } = await readRuntimeConfigDoc(dataDir)
  if (id === INLINE_PROVIDER_ID) {
    const inlineParsed = parseProxyItems(doc.proxies)
    if (inlineParsed.totalCount === 0) {
      throw new PublicOperationError(404, "当前 config.yaml 中没有内联节点")
    }
    const sanitized = sanitizeRuntimeConfigYaml(text)
    const truncated = sanitized.length > MAX_FILE_CHARS
    return {
      path: filePath,
      name: "内联节点（config.yaml）",
      size: Buffer.byteLength(sanitized, "utf8"),
      truncated,
      content: truncated ? sanitized.slice(0, MAX_FILE_CHARS) : sanitized,
    }
  }
  const clientKind = detectProxyClientKind(dataDir)
  const dbProfiles =
    clientKind === "flclash" ? readHostDbProfiles(dataDir) : new Map()
  const sources = await collectProviderSources(
    dataDir,
    doc,
    dbProfiles,
    clientKind
  )
  const source = sources.find((item) => item.id === id)
  if (!source) {
    throw new PublicOperationError(
      404,
      "订阅不存在：未在 FlClash / Mihomo 中找到该配置"
    )
  }
  if (!source.filePath) {
    throw new PublicOperationError(
      404,
      "该订阅未指定本地缓存路径或尚未下载到本地"
    )
  }

  // 防越界：强制文件必须在配置数据目录之下
  if (!isWithinDir(dataDir, source.filePath)) {
    throw new PublicOperationError(403, "拒绝读取配置数据目录之外的文件")
  }

  let content: string
  const resolved = path.resolve(source.filePath)
  try {
    content = await readFile(resolved, "utf8")
  } catch {
    throw new PublicOperationError(404, "该订阅配置文件尚未下载到本地")
  }
  const truncated = content.length > MAX_FILE_CHARS
  return {
    path: resolved,
    name: source.name,
    size: Buffer.byteLength(content, "utf8"),
    truncated,
    content: truncated ? content.slice(0, MAX_FILE_CHARS) : content,
  }
}

export const readFlClashRouting = async (
  dataDir = resolveEffectiveFlClashSettings().dataDir
): Promise<FlClashRoutingResponse> => {
  const { filePath, doc } = await readRuntimeConfigDoc(dataDir)
  const clientKind = detectProxyClientKind(dataDir)
  const dbProfiles =
    clientKind === "flclash" ? readHostDbProfiles(dataDir) : new Map()
  const sources = await collectProviderSources(
    dataDir,
    doc,
    dbProfiles,
    clientKind
  )

  // 加载各 provider 节点名用于实时计算 proxy-groups 的 use + filter 命中结果
  const providerNodeNames = new Map<string, string[]>()
  await Promise.all(
    sources
      .filter((source) => source.inRuntimeConfig && source.filePath !== null)
      .map(async (source) => {
        if (!source.filePath) return
        const parsed = await parseProfileNodes(source.filePath)
        providerNodeNames.set(source.name, parsed.allNames)
      })
  )

  const rawGroups = Array.isArray(doc["proxy-groups"])
    ? doc["proxy-groups"]
    : []
  const groups: FlClashEffectiveGroup[] = []
  for (const item of rawGroups) {
    if (!isRecord(item) || typeof item.name !== "string") continue
    const use = Array.isArray(item.use)
      ? item.use.filter((v): v is string => typeof v === "string").slice(0, 100)
      : []
    const proxies = Array.isArray(item.proxies)
      ? item.proxies
          .filter((v): v is string => typeof v === "string")
          .slice(0, 300)
      : []
    const filter =
      typeof item.filter === "string" && item.filter.trim() !== ""
        ? item.filter.trim()
        : null
    const excludeFilter =
      typeof item["exclude-filter"] === "string" &&
      item["exclude-filter"].trim() !== ""
        ? item["exclude-filter"].trim()
        : null

    const includeRegex = compileMihomoFilter(filter)
    const excludeRegex = compileMihomoFilter(excludeFilter)
    const pool = use.flatMap(
      (providerName) => providerNodeNames.get(providerName) ?? []
    )
    const matched = pool.filter((nodeName) => {
      if (includeRegex && !includeRegex.test(nodeName)) return false
      if (excludeRegex?.test(nodeName)) return false
      return true
    })

    groups.push({
      name: item.name,
      type: typeof item.type === "string" ? item.type : "unknown",
      use,
      proxies,
      filter,
      excludeFilter,
      url: typeof item.url === "string" ? item.url : null,
      interval: typeof item.interval === "number" ? item.interval : null,
      tolerance: typeof item.tolerance === "number" ? item.tolerance : null,
      matchedCount: matched.length,
      matchedPreview: matched.slice(0, MATCHED_PREVIEW_LIMIT),
    })
  }

  const rawRuleProviders = isRecord(doc["rule-providers"])
    ? doc["rule-providers"]
    : {}
  const ruleProviders = Object.entries(rawRuleProviders)
    .filter(([, value]) => isRecord(value))
    .map(([name, value]) => {
      const entry = value as Record<string, unknown>
      return {
        name,
        type: typeof entry.type === "string" ? entry.type : "unknown",
        behavior: typeof entry.behavior === "string" ? entry.behavior : null,
        format: typeof entry.format === "string" ? entry.format : null,
        path: typeof entry.path === "string" ? entry.path : null,
        url: typeof entry.url === "string" ? entry.url : null,
      }
    })

  const rawRules = Array.isArray(doc.rules) ? doc.rules : []
  const rules = rawRules
    .filter((line): line is string => typeof line === "string")
    .map((line) => parseConfigRuleLine(line))
    .filter((parsed): parsed is NonNullable<typeof parsed> => parsed !== null)
    .slice(0, 10000)

  const matchRule = rules.find((rule) => rule.type === "MATCH")
  const counts = new Map<string, number>()
  for (const rule of rules) {
    counts.set(rule.target, (counts.get(rule.target) ?? 0) + 1)
  }
  const targetCounts = [...counts.entries()]
    .map(([target, count]) => ({ target, count }))
    .sort((left, right) => right.count - left.count)

  return {
    configPath: filePath,
    sampledAt: Math.floor(Date.now() / 1000),
    matchTarget: matchRule?.target ?? null,
    ruleProviders,
    groups: groups.slice(0, 200),
    rules,
    targetCounts,
  }
}

export const readFlClashRuntimeConfig = async (
  dataDir = resolveEffectiveFlClashSettings().dataDir
): Promise<FlClashRuntimeConfig> => {
  const { filePath, text, modified, size } = await readRuntimeConfigDoc(dataDir)
  const sanitized = sanitizeRuntimeConfigYaml(text)
  const truncated = sanitized.length > MAX_FILE_CHARS
  return {
    path: filePath,
    size,
    modified,
    truncated,
    content: truncated ? sanitized.slice(0, MAX_FILE_CHARS) : sanitized,
  }
}
