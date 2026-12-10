import { PublicOperationError } from "@server/common/public-error"
import type {
  FlClashAvailability,
  FlClashConnection,
  FlClashConnectionsResponse,
  FlClashMode,
  FlClashProxiesResponse,
  FlClashProxy,
  FlClashRuleEntry,
  FlClashRuleSet,
  FlClashRuleSetsResponse,
  FlClashStatus,
  ImportFlClashRuleSetBody,
  ImportFlClashRuleSetResponse,
  TestFlClashProxyDelayBody,
  TestFlClashProxyDelayResponse,
  UpsertFlClashRuleSetBody,
} from "@shared/api-contract"
import {
  FlClashConnectionsResponseSchema,
  FlClashProxiesResponseSchema,
  FlClashStatusSchema,
} from "@shared/api-contract/schemas/flclash"
import {
  isFlClashRuleType,
  isValidRuleSetSlug,
  normalizeRuleEntries,
  normalizeRuleSetSlug,
  renderRuleSetYaml,
} from "@shared/flclash-rules"
import {
  ControllerError,
  clearControllerProxySelection,
  deleteAllControllerConnections,
  deleteControllerConnection,
  MAX_CONNECTIONS,
  patchControllerMode,
  requestControllerRead,
  selectControllerProxy,
  testControllerDelay,
} from "./controller"
import {
  loadGeositeCategories,
  readFlClashAsn,
  readFlClashGeoip,
  readFlClashGeoipDb,
  readFlClashGeosite,
} from "./geo"
import {
  detectProxyClientKind,
  readFlClashProviderFile,
  readFlClashProviders,
  readFlClashRouting,
  readFlClashRuntimeConfig,
} from "./host"
import { getFlClashRuleSetStore } from "./rule-sets-store"

export {
  readFlClashAsn,
  readFlClashGeoip,
  readFlClashGeoipDb,
  readFlClashGeosite,
  readFlClashProviderFile,
  readFlClashProviders,
  readFlClashRouting,
  readFlClashRuntimeConfig,
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const availability = (
  state: FlClashAvailability["state"],
  message: string | null = null
): FlClashAvailability => ({ state, message })

const unavailableResult = (error: unknown): FlClashAvailability => {
  if (error instanceof ControllerError) {
    const state: FlClashAvailability["state"] =
      error.kind === "controller_disabled"
        ? "controller_disabled"
        : error.kind === "not_configured"
          ? "not_configured"
          : error.kind === "unauthorized"
            ? "unauthorized"
            : "unavailable"
    return availability(state, error.message)
  }
  return availability("unavailable", "无法读取 FlClash 控制接口")
}

const mapControllerMutationError = (error: unknown): never => {
  if (error instanceof ControllerError) {
    // 上游控制接口认证失败映射为 403（避免触发本应用登录态失效的 401）
    const status =
      error.kind === "unauthorized"
        ? 403
        : error.kind === "not_found"
          ? 404
          : 409
    throw new PublicOperationError(status, error.message)
  }
  throw error
}

const nullableNumber = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : null

const nullableString = (value: unknown): string | null =>
  typeof value === "string" && value !== "" ? value.slice(0, 2048) : null

const readSection = async (
  endpoint: Parameters<typeof requestControllerRead>[0]
) => {
  try {
    const { value, targetLabel } = await requestControllerRead(endpoint)
    return { value, targetLabel, status: availability("available") }
  } catch (error) {
    return {
      value: null,
      targetLabel: null as string | null,
      status: unavailableResult(error),
    }
  }
}

export const getFlClashStatus = async (): Promise<FlClashStatus> => {
  const [versionResult, configResult, trafficResult] = await Promise.all([
    readSection("version"),
    readSection("configs"),
    readSection("traffic"),
  ])
  const version = isRecord(versionResult.value) ? versionResult.value : {}
  const config = isRecord(configResult.value) ? configResult.value : {}
  const traffic = isRecord(trafficResult.value) ? trafficResult.value : {}

  const coreAvailable = versionResult.status.state === "available"
  const configAvailable = configResult.status.state === "available"
  const trafficAvailable = trafficResult.status.state === "available"

  const failures = [versionResult, configResult, trafficResult].filter(
    (result) => result.status.state !== "available"
  )
  const state: FlClashAvailability["state"] = failures.some(
    (item) => item.status.state === "controller_disabled"
  )
    ? "controller_disabled"
    : failures.some((item) => item.status.state === "unauthorized")
      ? "unauthorized"
      : failures.some((item) => item.status.state === "not_configured")
        ? "not_configured"
        : failures.length > 0
          ? "unavailable"
          : "available"

  const controllerTarget =
    versionResult.targetLabel ??
    configResult.targetLabel ??
    trafficResult.targetLabel ??
    null

  return FlClashStatusSchema.parse({
    sampledAt: Date.now(),
    availability: availability(
      state,
      state === "available" ? null : (failures[0]?.status.message ?? null)
    ),
    clientKind: detectProxyClientKind(),
    controllerTarget,
    core: {
      version:
        coreAvailable && typeof version.version === "string"
          ? version.version
          : null,
      meta:
        coreAvailable && typeof version.meta === "boolean"
          ? version.meta
          : null,
    },
    config: {
      mode:
        configAvailable && typeof config.mode === "string" ? config.mode : null,
      tunEnabled:
        configAvailable && isRecord(config.tun) && config.tun.enable === true
          ? true
          : configAvailable &&
              isRecord(config.tun) &&
              config.tun.enable === false
            ? false
            : null,
      mixedPort:
        configAvailable && typeof config["mixed-port"] === "number"
          ? config["mixed-port"]
          : null,
      allowLan:
        configAvailable && typeof config["allow-lan"] === "boolean"
          ? config["allow-lan"]
          : null,
    },
    traffic: {
      uploadRate: trafficAvailable ? nullableNumber(traffic.up) : null,
      downloadRate: trafficAvailable ? nullableNumber(traffic.down) : null,
      uploadTotal: trafficAvailable ? nullableNumber(traffic.upTotal) : null,
      downloadTotal: trafficAvailable
        ? nullableNumber(traffic.downTotal)
        : null,
    },
    sections: {
      core: versionResult.status,
      config: configResult.status,
      traffic: trafficResult.status,
    },
  })
}

const MODE_LABELS: Record<FlClashMode, string> = {
  rule: "规则模式（rule）",
  global: "全局模式（global）",
  direct: "直连模式（direct）",
}

export const setFlClashMode = async (mode: FlClashMode): Promise<string> => {
  try {
    await patchControllerMode(mode)
    return `已切换运行模式为 ${MODE_LABELS[mode]}`
  } catch (error) {
    return mapControllerMutationError(error)
  }
}

const mapProxy = (name: string, value: unknown): FlClashProxy | null => {
  if (!isRecord(value) || typeof value.type !== "string") return null
  const history = Array.isArray(value.history) ? value.history : []
  const delays = history
    .filter((entry): entry is Record<string, unknown> => isRecord(entry))
    .filter(
      (entry) =>
        typeof entry.time === "string" && nullableNumber(entry.delay) !== null
    )
    .slice(-32)
    .map((entry) => ({
      time: entry.time as string,
      delay: entry.delay as number,
    }))
  return {
    name,
    type: value.type,
    alive: typeof value.alive === "boolean" ? value.alive : null,
    selected: typeof value.now === "string" ? value.now : null,
    fixed:
      typeof value.fixed === "string" && value.fixed !== ""
        ? value.fixed
        : null,
    members: Array.isArray(value.all)
      ? value.all
          .filter((member): member is string => typeof member === "string")
          .slice(0, 1000)
      : [],
    delays,
  }
}

export const getFlClashProxies = async (): Promise<FlClashProxiesResponse> => {
  try {
    const { value: result } = await requestControllerRead("proxies")
    if (!isRecord(result) || !isRecord(result.proxies)) {
      throw new ControllerError(
        "FlClash 代理组数据格式无效",
        "invalid_response"
      )
    }
    const proxies = Object.entries(result.proxies)
      .slice(0, 2000)
      .map(([name, value]) => mapProxy(name, value))
      .filter((proxy): proxy is FlClashProxy => proxy !== null)
    return FlClashProxiesResponseSchema.parse({
      sampledAt: Date.now(),
      availability: availability("available"),
      proxies,
    })
  } catch (error) {
    return FlClashProxiesResponseSchema.parse({
      sampledAt: Date.now(),
      availability: unavailableResult(error),
      proxies: [],
    })
  }
}

export const selectFlClashProxy = async (
  group: string,
  member: string
): Promise<string> => {
  try {
    await selectControllerProxy(group, member)
    return `已将「${group}」切换至「${member}」`
  } catch (error) {
    return mapControllerMutationError(error)
  }
}

export const unpinFlClashProxy = async (group: string): Promise<string> => {
  try {
    await clearControllerProxySelection(group)
    return `已取消「${group}」的固定节点，恢复自动选择`
  } catch (error) {
    return mapControllerMutationError(error)
  }
}

export const testFlClashProxyDelay = async (
  input: TestFlClashProxyDelayBody
): Promise<TestFlClashProxyDelayResponse> => {
  const isGroup = input.isGroup === true
  try {
    const raw = await testControllerDelay({
      name: input.name,
      isGroup,
      url: input.url,
      timeoutMs: input.timeoutMs,
    })
    if (isGroup) {
      const delays: Record<string, number> = {}
      if (isRecord(raw)) {
        for (const [key, value] of Object.entries(raw)) {
          if (
            typeof value === "number" &&
            Number.isFinite(value) &&
            value >= 0
          ) {
            delays[key] = value
          }
        }
      }
      const testedCount = Object.keys(delays).length
      const fastest =
        testedCount > 0 ? Math.min(...Object.values(delays)) : null
      return {
        name: input.name,
        isGroup: true,
        delay: fastest,
        delays,
        message:
          testedCount > 0
            ? `「${input.name}」测速完成：${testedCount} 个可用，最低 ${fastest} ms`
            : `「${input.name}」测速完成，但未测出可用节点`,
      }
    }
    const delay =
      isRecord(raw) && typeof raw.delay === "number" && raw.delay >= 0
        ? raw.delay
        : null
    return {
      name: input.name,
      isGroup: false,
      delay,
      message:
        delay !== null
          ? `「${input.name}」延迟 ${delay} ms`
          : `「${input.name}」测速超时或不可达`,
    }
  } catch (error) {
    return mapControllerMutationError(error)
  }
}

const mapConnection = (value: unknown): FlClashConnection | null => {
  if (!isRecord(value) || !isRecord(value.metadata)) return null
  const metadata = value.metadata
  return {
    id: typeof value.id === "string" ? value.id.slice(0, 256) : "",
    source: nullableString(metadata.sourceIP),
    destination:
      nullableString(metadata.host) ?? nullableString(metadata.destinationIP),
    network: nullableString(metadata.network),
    process: nullableString(metadata.process),
    upload: nullableNumber(value.upload) ?? 0,
    download: nullableNumber(value.download) ?? 0,
    startedAt: typeof value.start === "string" ? value.start : "",
    chains: Array.isArray(value.chains)
      ? value.chains
          .filter((chain): chain is string => typeof chain === "string")
          .slice(0, 32)
      : [],
    rule: nullableString(value.rule),
    rulePayload: nullableString(value.rulePayload),
  }
}

export const getFlClashConnections =
  async (): Promise<FlClashConnectionsResponse> => {
    try {
      const { value: result } = await requestControllerRead("connections")
      if (!isRecord(result) || !Array.isArray(result.connections)) {
        throw new ControllerError(
          "FlClash 连接数据格式无效",
          "invalid_response"
        )
      }
      const mapped = result.connections
        .slice(0, MAX_CONNECTIONS + 1)
        .map((value) => mapConnection(value))
        .filter(
          (connection): connection is FlClashConnection => connection !== null
        )
      return FlClashConnectionsResponseSchema.parse({
        sampledAt: Date.now(),
        availability: availability("available"),
        total: result.connections.length,
        truncated: result.connections.length > MAX_CONNECTIONS,
        limit: MAX_CONNECTIONS,
        connections: mapped.slice(0, MAX_CONNECTIONS),
      })
    } catch (error) {
      return FlClashConnectionsResponseSchema.parse({
        sampledAt: Date.now(),
        availability: unavailableResult(error),
        total: 0,
        truncated: false,
        connections: [],
      })
    }
  }

export const closeFlClashConnection = async (id: string): Promise<string> => {
  try {
    await deleteControllerConnection(id)
    return "已断开该连接"
  } catch (error) {
    return mapControllerMutationError(error)
  }
}

export const closeAllFlClashConnections = async (): Promise<string> => {
  try {
    await deleteAllControllerConnections()
    return "已断开全部活动连接"
  } catch (error) {
    return mapControllerMutationError(error)
  }
}

/* ---------- 可复用规则集 ---------- */

const validateGeositeValues = async (
  rules: readonly FlClashRuleEntry[]
): Promise<void> => {
  const geositeValues = [
    ...new Set(
      rules
        .filter((rule) => rule.type === "GEOSITE")
        .map((rule) => rule.value.trim().toLowerCase())
        .filter((value) => value !== "")
    ),
  ]
  if (geositeValues.length === 0) return
  let codes: Set<string>
  try {
    const { categories } = await loadGeositeCategories()
    codes = new Set(categories.map((item) => item.code.toLowerCase()))
  } catch {
    // GeoSite.dat 不存在时不阻断规则保存，避免离线/无文件环境卡死
    return
  }
  const unknown = geositeValues.filter((value) => !codes.has(value))
  if (unknown.length > 0) {
    throw new PublicOperationError(
      400,
      `GEOSITE 分类不存在：${unknown.join("、")}（可在「规则库与配置」页核对）`
    )
  }
}

export const listFlClashRuleSets = (): FlClashRuleSetsResponse => {
  const store = getFlClashRuleSetStore()
  const legacyRules = store.readLegacyCustomRules()
  return {
    ruleSetsDir: store.ruleSetsDir,
    hasLegacyMergeConfig: legacyRules.length > 0,
    legacyCustomRuleCount: legacyRules.length,
    ruleSets: store.list(),
  }
}

export const upsertFlClashRuleSet = async (
  slug: string,
  input: UpsertFlClashRuleSetBody
): Promise<FlClashRuleSet> => {
  if (!isValidRuleSetSlug(slug)) {
    throw new PublicOperationError(
      400,
      "规则集标识仅支持小写字母、数字和连字符（1~48 字符）"
    )
  }
  await validateGeositeValues(input.rules)
  return getFlClashRuleSetStore().upsert(slug, input)
}

export const deleteFlClashRuleSet = async (slug: string): Promise<string> => {
  const deleted = await getFlClashRuleSetStore().remove(slug)
  if (!deleted) {
    throw new PublicOperationError(404, `规则集「${slug}」不存在`)
  }
  return `已删除规则集「${slug}」及对应 YAML 文件`
}

export const readFlClashRuleSetYaml = (slug: string): string => {
  const set = getFlClashRuleSetStore().get(slug)
  if (!set) {
    throw new PublicOperationError(404, `规则集「${slug}」不存在`)
  }
  return renderRuleSetYaml(set.rules)
}

const LEGACY_BUCKET_META: Record<
  string,
  { slug: string; name: string; defaultTarget: string }
> = {
  direct: {
    slug: "legacy-direct",
    name: "旧版自定义直连",
    defaultTarget: "DIRECT",
  },
  reject: {
    slug: "legacy-reject",
    name: "旧版自定义拒绝",
    defaultTarget: "REJECT",
  },
  proxy: {
    slug: "legacy-proxy",
    name: "旧版自定义代理",
    defaultTarget: "__PRIMARY__",
  },
}

export const importFlClashRuleSet = async (
  body: ImportFlClashRuleSetBody
): Promise<ImportFlClashRuleSetResponse> => {
  const store = getFlClashRuleSetStore()

  if (body.source === "runtimeConfig") {
    const routing = await readFlClashRouting()
    const extracted: FlClashRuleEntry[] = []
    for (const rule of routing.rules) {
      if (rule.target !== body.targetFilter) continue
      if (!isFlClashRuleType(rule.type)) continue
      extracted.push({
        type: rule.type,
        value: rule.value,
        ...(rule.noResolve ? { noResolve: true } : {}),
      })
    }
    if (extracted.length === 0) {
      throw new PublicOperationError(
        404,
        `当前 config.yaml 中「${body.targetFilter}」下没有可导入的标准规则`
      )
    }
    const existing = body.mergeExisting !== false ? store.get(body.slug) : null
    const mergedRules = normalizeRuleEntries([
      ...(existing?.rules ?? []),
      ...extracted,
    ])
    await store.upsert(body.slug, {
      name: body.name,
      description:
        body.description ||
        `从 FlClash config.yaml（${body.targetFilter}）导入`,
      defaultTarget: body.defaultTarget ?? body.targetFilter,
      rules: mergedRules,
    })
    return {
      message: `已导入 ${extracted.length} 条规则到「${body.name}」（合并去重后共 ${mergedRules.length} 条）`,
      importedSlugs: [body.slug],
      importedCount: extracted.length,
    }
  }

  // 从历史 clash_merge_config 按出口拆分成多个可复用规则集
  const legacyRules = store.readLegacyCustomRules()
  if (legacyRules.length === 0) {
    throw new PublicOperationError(
      404,
      "未在历史 clash_merge_config 中找到可导入的自定义规则"
    )
  }
  const byTarget = new Map<string, FlClashRuleEntry[]>()
  for (const rule of legacyRules) {
    const list = byTarget.get(rule.target) ?? []
    list.push({ type: rule.type, value: rule.value })
    byTarget.set(rule.target, list)
  }

  const importedSlugs: string[] = []
  let importedCount = 0
  let fallbackIndex = 1
  for (const [target, rules] of byTarget.entries()) {
    const preset = LEGACY_BUCKET_META[target]
    const rawSlug = preset?.slug ?? normalizeRuleSetSlug(`legacy-${target}`)
    const slug = isValidRuleSetSlug(rawSlug)
      ? rawSlug
      : `legacy-group-${fallbackIndex++}`
    const name = preset?.name ?? `旧版规则 · ${target}`
    const defaultTarget = preset?.defaultTarget ?? target
    const existing = body.mergeExisting !== false ? store.get(slug) : null
    const mergedRules = normalizeRuleEntries([
      ...(existing?.rules ?? []),
      ...rules,
    ])
    await store.upsert(slug, {
      name,
      description: `从历史 Clash Verge 合并规则（${target}）迁移`,
      defaultTarget,
      rules: mergedRules,
    })
    importedSlugs.push(slug)
    importedCount += rules.length
  }

  return {
    message: `已从历史规则迁移 ${importedCount} 条规则到 ${importedSlugs.length} 个可复用规则集`,
    importedSlugs,
    importedCount,
  }
}
