import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { promisify } from "node:util"
import { logduck } from "@server/common/logduck/client"
import {
  describeDetailedError,
  PublicOperationError,
} from "@server/common/public-error"
import type {
  FlClashAvailability,
  FlClashConnection,
  FlClashConnectionsResponse,
  FlClashMode,
  FlClashProvidersResponse,
  FlClashProviderUpdateResult,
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
  UpdateFlClashProvidersBody,
  UpdateFlClashProvidersResponse,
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
import { getFlClashBuilderStore } from "./builder-store"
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
  updateControllerProvider,
} from "./controller"
import { resetControllerTarget } from "./discovery"
import {
  loadGeositeCategories,
  readFlClashAsn,
  readFlClashGeoip,
  readFlClashGeoipDb,
  readFlClashGeosite,
} from "./geo"
import {
  detectProxyClientKind,
  INLINE_PROVIDER_ID,
  isValidProviderId,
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

export const mapControllerMutationError = (error: unknown): never => {
  if (error instanceof ControllerError) {
    // 上游控制接口认证失败映射为 403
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

const mapProxy = (
  name: string,
  value: unknown,
  providerName: string | null = null
): FlClashProxy | null => {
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
  const declaredProvider =
    typeof value["provider-name"] === "string" && value["provider-name"] !== ""
      ? value["provider-name"]
      : providerName
  return {
    name,
    type: value.type,
    providerName: declaredProvider,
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
    const [proxiesRead, providersRead] = await Promise.all([
      requestControllerRead("proxies"),
      requestControllerRead("providers"),
    ])
    const result = proxiesRead.value
    if (!isRecord(result) || !isRecord(result.proxies)) {
      throw new ControllerError(
        "FlClash 代理组数据格式无效",
        "invalid_response"
      )
    }
    const providersPayload = providersRead.value
    if (!isRecord(providersPayload) || !isRecord(providersPayload.providers)) {
      throw new ControllerError(
        "FlClash 订阅节点数据格式无效",
        "invalid_response"
      )
    }
    const proxyMap = new Map<string, FlClashProxy>()
    // Mihomo 的 proxy-providers 节点归属于 /providers/proxies，带 providerName 标记单节点测速路径
    for (const [providerKey, providerValue] of Object.entries(
      providersPayload.providers
    )) {
      if (!isRecord(providerValue) || !Array.isArray(providerValue.proxies)) {
        continue
      }
      for (const item of providerValue.proxies) {
        if (!isRecord(item) || typeof item.name !== "string") continue
        const mapped = mapProxy(item.name, item, providerKey)
        if (mapped && !proxyMap.has(mapped.name)) {
          proxyMap.set(mapped.name, mapped)
        }
      }
    }
    for (const [name, value] of Object.entries(result.proxies)) {
      const mapped = mapProxy(name, value, null)
      if (mapped) {
        proxyMap.set(mapped.name, mapped)
      }
    }
    const proxies = [...proxyMap.values()].slice(0, 2000)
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
      providerName: isGroup ? undefined : input.providerName,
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
  } catch (error) {
    if (error instanceof PublicOperationError && error.status === 404) {
      return
    }
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(`校验 GEOSITE 分类时加载 GeoSite.dat 失败：${detail}`, {
      tag: "flclash",
    })
    throw error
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
  // 同步清理各组装方案中的绑定，避免留下悬空引用
  getFlClashBuilderStore().removeRuleSetFromProfiles(slug)
  return `已删除规则集「${slug}」及对应 YAML 文件`
}

const PROVIDER_UPDATE_CONCURRENCY = 3

/** 控制器不可用类错误统一映射，用于判断整批订阅更新是否完全因宿主不可达失败。 */
const isControllerAvailabilityError = (error: unknown): boolean =>
  error instanceof ControllerError &&
  [
    "controller_disabled",
    "not_configured",
    "unauthorized",
    "unavailable",
  ].includes(error.kind)

/**
 * 让运行中的 Mihomo 重新拉取订阅：
 * - 指定 id 时仅更新该订阅，失败直接映射错误；
 * - 不指定时并发更新全部可更新的 HTTP 订阅，逐条返回成功/失败结果。
 */
export const updateFlClashProviders = async (
  body: UpdateFlClashProvidersBody
): Promise<UpdateFlClashProvidersResponse> => {
  let targetId: string | null = null
  if (body.id !== undefined) {
    const trimmed = body.id.trim()
    if (!isValidProviderId(trimmed)) {
      throw new PublicOperationError(400, "非法的订阅标识")
    }
    if (trimmed === INLINE_PROVIDER_ID) {
      throw new PublicOperationError(400, "内联节点不支持远程订阅更新")
    }
    targetId = trimmed
  }

  const initial = await readFlClashProviders()
  let targets: FlClashProvidersResponse["providers"]
  if (targetId !== null) {
    const matched = initial.providers.find((item) => item.id === targetId)
    if (!matched) {
      throw new PublicOperationError(
        404,
        "订阅不存在：未在 FlClash / Mihomo 中找到该配置"
      )
    }
    if (!matched.updatable) {
      throw new PublicOperationError(
        400,
        "该订阅不是运行中的 HTTP 远程订阅，无法通过内核自动更新"
      )
    }
    targets = [matched]
  } else {
    targets = initial.providers.filter((item) => item.updatable)
    if (targets.length === 0) {
      throw new PublicOperationError(
        404,
        "当前配置中没有可远程更新的 HTTP 订阅（proxy-providers）"
      )
    }
  }

  if (targetId !== null && targets.length === 1) {
    const single = targets[0]
    try {
      await updateControllerProvider(single.name)
    } catch (error) {
      return mapControllerMutationError(error)
    }
    let nodeCount = single.nodeCount
    let updatedAt = single.updatedAt
    try {
      const refreshed = await readFlClashProviders()
      const latest = refreshed.providers.find((item) => item.id === single.id)
      if (latest) {
        nodeCount = latest.nodeCount
        updatedAt = latest.updatedAt
      }
    } catch {
      // 更新已成功，刷新失败时沿用更新前的快照
    }
    const result: FlClashProviderUpdateResult = {
      id: single.id,
      name: single.name,
      success: true,
      nodeCount,
      updatedAt,
      message: `共 ${nodeCount} 个节点`,
    }
    return {
      message: `已更新订阅「${single.name}」（共 ${nodeCount} 个节点）`,
      updatedCount: 1,
      failedCount: 0,
      results: [result],
    }
  }

  type Attempt = {
    id: string
    name: string
    success: boolean
    error: Error | null
  }
  const attempts: Attempt[] = new Array(targets.length)
  let cursor = 0
  const worker = async (): Promise<void> => {
    for (;;) {
      const index = cursor
      cursor += 1
      if (index >= targets.length) return
      const provider = targets[index]
      try {
        await updateControllerProvider(provider.name)
        attempts[index] = {
          id: provider.id,
          name: provider.name,
          success: true,
          error: null,
        }
      } catch (error) {
        attempts[index] = {
          id: provider.id,
          name: provider.name,
          success: false,
          error: error instanceof Error ? error : new Error(String(error)),
        }
      }
    }
  }
  const workerCount = Math.min(PROVIDER_UPDATE_CONCURRENCY, targets.length)
  await Promise.all(Array.from({ length: workerCount }, () => worker()))

  let succeededCount = 0
  let failedCount = 0
  let allAvailabilityError = true
  let firstError: Error | null = null
  for (const attempt of attempts) {
    if (attempt.success) {
      succeededCount += 1
      allAvailabilityError = false
    } else {
      failedCount += 1
      if (firstError === null) firstError = attempt.error
      if (!isControllerAvailabilityError(attempt.error)) {
        allAvailabilityError = false
      }
    }
  }
  if (
    succeededCount === 0 &&
    failedCount > 0 &&
    allAvailabilityError &&
    firstError
  ) {
    return mapControllerMutationError(firstError)
  }

  const latestMap = new Map(targets.map((item) => [item.id, item]))
  if (succeededCount > 0) {
    try {
      const refreshed = await readFlClashProviders()
      for (const item of refreshed.providers) {
        latestMap.set(item.id, item)
      }
    } catch {
      // 刷新失败时沿用更新前的节点数快照
    }
  }

  const results: FlClashProviderUpdateResult[] = attempts.map((attempt) => {
    const latest = latestMap.get(attempt.id)
    if (attempt.success) {
      return {
        id: attempt.id,
        name: attempt.name,
        success: true,
        nodeCount: latest?.nodeCount ?? null,
        updatedAt: latest?.updatedAt ?? null,
        message:
          latest !== undefined
            ? `已更新（${latest.nodeCount} 个节点）`
            : "已更新",
      }
    }
    const detail = attempt.error?.message.trim() ?? ""
    return {
      id: attempt.id,
      name: attempt.name,
      success: false,
      nodeCount: latest?.nodeCount ?? null,
      updatedAt: latest?.updatedAt ?? null,
      message: detail !== "" ? detail : "更新订阅失败",
    }
  })

  let message = `已更新全部 ${succeededCount} 个订阅`
  if (failedCount > 0) {
    message =
      succeededCount === 0
        ? `更新订阅失败（${failedCount} 个均未成功）`
        : `已更新 ${succeededCount} 个订阅，${failedCount} 个失败`
  }
  return {
    message,
    updatedCount: succeededCount,
    failedCount,
    results,
  }
}

const execFileAsync = promisify(execFile)

const MIHOMO_SYSTEMD_UNIT = "mihomo.service"
const MIHOMO_RESTART_TIMEOUT_MS = 20_000
const MIHOMO_RESTART_MAX_BUFFER = 256 * 1024

type RestartCommandRunner = (
  file: string,
  args: string[],
  options: { timeout: number; maxBuffer: number }
) => Promise<unknown>

const defaultRestartRunner: RestartCommandRunner = (file, args, options) =>
  execFileAsync(file, args, options)

const isSudoPermissionError = (detail: string): boolean =>
  /password is required|a terminal is required|not allowed|permission denied|access denied|interactive authentication required/i.test(
    detail
  )

const isUnitNotFoundError = (detail: string): boolean =>
  /unit .* not found|could not be found|no such file or directory/i.test(detail)

/**
 * 通过免密 sudo 重启 Linux systemd 上的独立 Mihomo 服务，
 * 用于重建代理组内存状态（例如清理 url-test 的悬空节点指针）。
 */
export const restartFlClashService = async (deps?: {
  platform?: NodeJS.Platform
  clientKind?: FlClashStatus["clientKind"]
  systemctlBin?: string
  sudoBin?: string
  run?: RestartCommandRunner
}): Promise<string> => {
  const platform = deps?.platform ?? process.platform
  if (platform !== "linux") {
    throw new PublicOperationError(
      409,
      "仅支持在 Linux systemd 宿主机上重启 Mihomo 服务"
    )
  }
  const clientKind = deps?.clientKind ?? detectProxyClientKind()
  if (clientKind !== "mihomo") {
    throw new PublicOperationError(
      409,
      "当前宿主为 FlClash 托管模式，不支持重启独立 Mihomo 服务"
    )
  }

  const systemctlBin =
    deps?.systemctlBin ??
    (existsSync("/usr/bin/systemctl") ? "/usr/bin/systemctl" : "systemctl")
  const sudoBin =
    deps?.sudoBin ?? (existsSync("/usr/bin/sudo") ? "/usr/bin/sudo" : "sudo")
  const run = deps?.run ?? defaultRestartRunner

  try {
    await run(sudoBin, ["-n", systemctlBin, "restart", MIHOMO_SYSTEMD_UNIT], {
      timeout: MIHOMO_RESTART_TIMEOUT_MS,
      maxBuffer: MIHOMO_RESTART_MAX_BUFFER,
    })
  } catch (error) {
    const timedOut =
      typeof error === "object" &&
      error !== null &&
      (("killed" in error && error.killed === true) ||
        ("code" in error && error.code === "ETIMEDOUT"))
    if (timedOut) {
      throw new PublicOperationError(
        500,
        "重启 Mihomo 超时，结果未知，请重新读取状态核实"
      )
    }
    const detail = describeDetailedError(error)
    if (isSudoPermissionError(detail)) {
      throw new PublicOperationError(
        403,
        "当前用户无权免密重启 mihomo.service，请检查 sudoers 或 polkit 配置"
      )
    }
    if (isUnitNotFoundError(detail)) {
      throw new PublicOperationError(
        404,
        `未找到 ${MIHOMO_SYSTEMD_UNIT} 系统服务`
      )
    }
    throw new PublicOperationError(
      500,
      detail ? `重启 Mihomo 失败：${detail}` : "重启 Mihomo 失败"
    )
  }

  resetControllerTarget()
  return `已重启 Mihomo 服务（${MIHOMO_SYSTEMD_UNIT}）`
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
