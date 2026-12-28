import { randomUUID } from "node:crypto"
import {
  chmod,
  lstat,
  mkdir,
  open,
  readFile,
  rename,
  rm,
} from "node:fs/promises"
import path from "node:path"
import { PublicOperationError } from "@server/common/public-error"
import {
  getProxyLinesStore,
  renderMihomoListeners,
} from "@server/proxy-lines/store"
import { resolveEffectiveFlClashSettings } from "@server/server-config/service"
import type {
  FlClashBuilderImportResponse,
  FlClashBuilderOverview,
  FlClashProfile,
  FlClashProfileApplyResponse,
  FlClashProfilePreview,
  FlClashProxyGroup,
  FlClashRuleEntry,
  FlClashSubscription,
} from "@shared/api-contract"
import type {
  UpsertFlClashProfileBodySchema,
  UpsertFlClashProxyGroupBodySchema,
  UpsertFlClashSubscriptionBodySchema,
} from "@shared/api-contract/schemas/flclash"
import {
  isFlClashRuleType,
  isValidRuleSetSlug,
  normalizeRuleEntry,
  parseConfigRuleLine,
} from "@shared/flclash-rules"
import { type Document, parseDocument } from "yaml"
import type { z } from "zod"
import { getFlClashBuilderStore } from "./builder-store"
import { ControllerError, reloadControllerConfig } from "./controller"
import {
  detectProxyClientKind,
  readRuntimeConfigDoc,
  sanitizeRuntimeConfigYaml,
} from "./host"
import { getFlClashRuleSetStore } from "./rule-sets-store"
import { mapControllerMutationError } from "./service"

type UpsertFlClashSubscriptionBody = z.output<
  typeof UpsertFlClashSubscriptionBodySchema
>
type UpsertFlClashProxyGroupBody = z.output<
  typeof UpsertFlClashProxyGroupBodySchema
>
type UpsertFlClashProfileBody = z.output<typeof UpsertFlClashProfileBodySchema>

const DEFAULT_DELAY_TEST_URL = "https://www.gstatic.com/generate_204"

const isValidBuilderProxyGroupType = (value: string): boolean =>
  ["url-test", "select", "fallback", "load-balance"].includes(value)

const runeLength = (value: string): number => [...value].length

/** 名称只允许单行文本，含换行或 NUL 时视为非法。 */
const sanitizeSingleLineName = (raw: string): string => {
  const trimmed = raw.trim()
  if (trimmed.includes("\r") || trimmed.includes("\n")) return ""
  if (trimmed.includes("\u0000")) return ""
  return trimmed
}

const validateHttpUrl = (raw: string): string => {
  const trimmed = raw.trim()
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    throw new PublicOperationError(
      400,
      "订阅链接必须是有效的 http:// 或 https:// URL"
    )
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || !url.host) {
    throw new PublicOperationError(
      400,
      "订阅链接必须是有效的 http:// 或 https:// URL"
    )
  }
  return trimmed
}

/** 订阅 ID 用作代理源文件名，仅允许安全字符，否则回退为稳定短哈希文件名。 */
const safeProviderFilename = (id: string): string => {
  let clean = ""
  let allAscii = true
  for (const char of id.trim().toLowerCase()) {
    if (/[a-z0-9._-]/.test(char)) {
      clean += char
    } else {
      allAscii = false
      if (char === " ") clean += "-"
    }
  }
  const digest = Buffer.from(id, "utf8").toString("hex").slice(0, 8)
  let base = clean.replace(/^[-._]+|[-._]+$/g, "")
  if (allAscii && base !== "" && base.length <= 48) return `${base}.yaml`
  if (base === "") return `sub-${digest}.yaml`
  if (base.length > 32) base = base.slice(0, 32)
  return `${base}-${digest}.yaml`
}

/** 与规则集导出共用同一原子写入方式：先写临时文件并 fsync，再 rename 替换。 */
const writeFileAtomic = async (
  filePath: string,
  content: string
): Promise<void> => {
  await mkdir(path.dirname(filePath), { recursive: true })
  const mode = await lstat(filePath)
    .then((info) => info.mode & 0o777)
    .catch(() => 0o644)
  const temp = path.join(
    path.dirname(filePath),
    `.builder.${randomUUID().replace(/-/g, "").slice(0, 16)}.tmp`
  )
  try {
    const handle = await open(temp, "wx", mode)
    try {
      await handle.writeFile(content, "utf8")
      await handle.sync()
    } finally {
      await handle.close()
    }
    await chmod(temp, mode)
    await rename(temp, filePath)
  } finally {
    await rm(temp, { force: true })
  }
}

const pad2 = (value: number): string => String(value).padStart(2, "0")

const compactTimestamp = (date: Date): string =>
  `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`

const intFromAny = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value))
    return Math.trunc(value)
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? Math.trunc(parsed) : null
  }
  return null
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/* ---------- 总览与积木维护 ---------- */

export const getFlClashBuilderOverview = (): FlClashBuilderOverview => {
  const store = getFlClashBuilderStore()
  const dataDir = resolveEffectiveFlClashSettings().dataDir
  const clientKind = detectProxyClientKind(dataDir)
  const ruleSetStore = getFlClashRuleSetStore()
  const state = store.getBuilderState()
  return {
    clientKind,
    configPath: path.join(dataDir, "config.yaml"),
    writable: clientKind === "mihomo",
    activeProfileId: state.activeProfileId,
    lastAppliedAt: state.lastAppliedAt,
    lastBackupPath: state.lastBackupPath,
    subscriptions: store.listSubscriptions(),
    proxyGroups: store.listProxyGroups(),
    ruleSets: ruleSetStore.list(),
    profiles: store.listProfiles(),
  }
}

export const upsertFlClashBuilderSubscription = (
  body: UpsertFlClashSubscriptionBody
): FlClashSubscription => {
  const id = sanitizeSingleLineName(body.id)
  if (id === "" || runeLength(id) > 64) {
    throw new PublicOperationError(
      400,
      "订阅名称须为 1~64 个字符，且不能包含换行符"
    )
  }
  const url = validateHttpUrl(body.url)
  if (body.interval < 60 || body.interval > 604800) {
    throw new PublicOperationError(400, "订阅更新间隔需在 60~604800 秒之间")
  }
  const healthCheckUrl =
    body.healthCheckUrl.trim() === ""
      ? DEFAULT_DELAY_TEST_URL
      : body.healthCheckUrl.trim()
  if (body.healthCheckInterval < 30 || body.healthCheckInterval > 86400) {
    throw new PublicOperationError(400, "健康检查间隔需在 30~86400 秒之间")
  }
  const originalId = body.originalId
    ? sanitizeSingleLineName(body.originalId)
    : undefined
  return getFlClashBuilderStore().upsertSubscription(
    {
      ...body,
      id,
      url,
      healthCheckUrl,
    },
    originalId
  )
}

export const deleteFlClashBuilderSubscription = (rawId: string): string => {
  const id = sanitizeSingleLineName(rawId)
  if (id === "") {
    throw new PublicOperationError(400, "订阅名称不能为空")
  }
  const removed = getFlClashBuilderStore().removeSubscription(id)
  if (!removed) {
    throw new PublicOperationError(404, `订阅「${id}」不存在`)
  }
  return `已删除订阅「${id}」`
}

export const upsertFlClashBuilderProxyGroup = (
  body: UpsertFlClashProxyGroupBody
): FlClashProxyGroup => {
  const name = sanitizeSingleLineName(body.name)
  if (
    name === "" ||
    runeLength(name) > 64 ||
    name === "DIRECT" ||
    name === "REJECT" ||
    name === "PASS"
  ) {
    throw new PublicOperationError(
      400,
      "代理组名称须为 1~64 个字符，且不能使用 DIRECT/REJECT/PASS"
    )
  }
  const type = body.type.trim() === "" ? "url-test" : body.type.trim()
  if (!isValidBuilderProxyGroupType(type)) {
    throw new PublicOperationError(
      400,
      "代理组类型仅支持 url-test、select、fallback、load-balance"
    )
  }
  const use = body.use.map((item) => item.trim()).filter((item) => item !== "")
  const proxies = body.proxies
    .map((item) => item.trim())
    .filter((item) => item !== "")
  if (use.length === 0 && proxies.length === 0) {
    throw new PublicOperationError(
      400,
      "代理组至少需要引用一个订阅（use）或静态成员（proxies）"
    )
  }
  if (body.interval < 30 || body.interval > 86400) {
    throw new PublicOperationError(400, "测速间隔需在 30~86400 秒之间")
  }
  const testUrl =
    body.url.trim() === "" ? DEFAULT_DELAY_TEST_URL : body.url.trim()
  if (
    body.tolerance !== null &&
    (body.tolerance < 0 || body.tolerance > 5000)
  ) {
    throw new PublicOperationError(400, "容差 tolerance 需在 0~5000 ms 之间")
  }
  const originalName = body.originalName
    ? sanitizeSingleLineName(body.originalName)
    : undefined
  return getFlClashBuilderStore().upsertProxyGroup(
    {
      ...body,
      name,
      type: type as FlClashProxyGroup["type"],
      url: testUrl,
    },
    originalName
  )
}

export const deleteFlClashBuilderProxyGroup = (rawName: string): string => {
  const name = sanitizeSingleLineName(rawName)
  if (name === "") {
    throw new PublicOperationError(400, "代理组名称不能为空")
  }
  const removed = getFlClashBuilderStore().removeProxyGroup(name)
  if (!removed) {
    throw new PublicOperationError(404, `代理组「${name}」不存在`)
  }
  return `已删除代理组「${name}」`
}

export const upsertFlClashProfile = (
  id: string,
  body: UpsertFlClashProfileBody
): FlClashProfile => {
  if (!isValidRuleSetSlug(id)) {
    throw new PublicOperationError(
      400,
      "方案标识仅支持小写字母、数字和连字符（1~48 字符）"
    )
  }
  const name = body.name.trim()
  if (name === "" || runeLength(name) > 60) {
    throw new PublicOperationError(400, "方案名称须为 1~60 个字符")
  }
  if (body.matchTarget.trim() === "") {
    throw new PublicOperationError(400, "请指定兜底规则（MATCH）的目标出口")
  }
  return getFlClashBuilderStore().upsertProfile(id, body)
}

export const deleteFlClashProfile = (id: string): string => {
  if (!isValidRuleSetSlug(id)) {
    throw new PublicOperationError(400, "方案标识不合法")
  }
  const removed = getFlClashBuilderStore().removeProfile(id)
  if (!removed) {
    throw new PublicOperationError(404, `方案「${id}」不存在`)
  }
  return `已删除方案「${id}」`
}

/* ---------- 方案组装 ---------- */

type ComposedConfig = {
  yamlText: string
  providerCount: number
  groupCount: number
  ruleCount: number
  warnings: string[]
}

const composeProfileConfig = async (
  profile: FlClashProfile,
  requireBaseConfig: boolean
): Promise<ComposedConfig> => {
  const dataDir = resolveEffectiveFlClashSettings().dataDir
  const store = getFlClashBuilderStore()
  const ruleSetStore = getFlClashRuleSetStore()
  const subscriptions = store.listSubscriptions()
  const proxyGroups = store.listProxyGroups()
  const ruleSets = ruleSetStore.list()

  const subById = new Map(subscriptions.map((sub) => [sub.id, sub]))
  const groupByName = new Map(proxyGroups.map((group) => [group.name, group]))
  const ruleSetBySlug = new Map(ruleSets.map((set) => [set.slug, set]))
  const warnings: string[] = []

  // 1. 组装选中的 proxy-providers，按引用顺序输出以稳定 YAML
  const selectedSubIds = new Set<string>()
  const providers: Record<string, unknown> = {}
  let providerCount = 0
  for (const subId of profile.subscriptionIds) {
    const sub = subById.get(subId)
    if (!sub) {
      throw new PublicOperationError(400, `方案引用的订阅「${subId}」不存在`)
    }
    if (selectedSubIds.has(subId)) continue
    selectedSubIds.add(subId)
    const filePath =
      sub.filePath === ""
        ? path.join(dataDir, "subscriptions", safeProviderFilename(sub.id))
        : sub.filePath
    providers[sub.id] = {
      type: "http",
      url: sub.url,
      interval: sub.interval,
      path: filePath,
      ...(sub.healthCheckEnabled
        ? {
            "health-check": {
              enable: true,
              url: sub.healthCheckUrl || DEFAULT_DELAY_TEST_URL,
              interval: sub.healthCheckInterval,
            },
          }
        : {}),
      ...(sub.filter !== "" ? { filter: sub.filter } : {}),
      ...(sub.excludeFilter !== ""
        ? { "exclude-filter": sub.excludeFilter }
        : {}),
    }
    providerCount += 1
  }

  // 2. 校验并组装选中的 proxy-groups
  const selectedGroupNames = new Set<string>()
  const orderedGroups: FlClashProxyGroup[] = []
  for (const groupName of profile.proxyGroupNames) {
    const group = groupByName.get(groupName)
    if (!group) {
      throw new PublicOperationError(
        400,
        `方案引用的代理组「${groupName}」不存在`
      )
    }
    if (selectedGroupNames.has(groupName)) continue
    selectedGroupNames.add(groupName)
    orderedGroups.push(group)
  }

  const isAllowedTarget = (target: string): boolean =>
    target === "DIRECT" ||
    target === "REJECT" ||
    target === "PASS" ||
    selectedGroupNames.has(target)

  const groupSpecs: Record<string, unknown>[] = []
  for (const group of orderedGroups) {
    const used: string[] = []
    const droppedSubs: string[] = []
    for (const subId of group.use) {
      if (selectedSubIds.has(subId)) used.push(subId)
      else droppedSubs.push(subId)
    }
    if (droppedSubs.length > 0) {
      warnings.push(
        `代理组「${group.name}」已自动剔除未勾选订阅：${droppedSubs.join("、")}`
      )
    }
    const staticProxies: string[] = []
    for (const member of group.proxies) {
      if (member === group.name) {
        throw new PublicOperationError(
          400,
          `代理组「${group.name}」不能引用自己`
        )
      }
      if (!isAllowedTarget(member)) {
        throw new PublicOperationError(
          400,
          `代理组「${group.name}」引用的成员「${member}」未在当前方案中启用`
        )
      }
      staticProxies.push(member)
    }
    if (used.length === 0 && staticProxies.length === 0) {
      throw new PublicOperationError(
        400,
        `代理组「${group.name}」依赖的订阅均未在当前方案中启用，请至少保留一个可用订阅或成员`
      )
    }
    const spec: Record<string, unknown> = {
      name: group.name,
      type: group.type,
      ...(used.length > 0 ? { use: used } : {}),
      ...(staticProxies.length > 0 ? { proxies: staticProxies } : {}),
    }
    if (group.type !== "select") {
      spec.url = group.url || DEFAULT_DELAY_TEST_URL
      spec.interval = group.interval
      if (group.type === "url-test" && group.tolerance !== null) {
        spec.tolerance = group.tolerance
      }
    }
    spec.lazy = group.lazy
    if (group.filter !== "") spec.filter = group.filter
    if (group.excludeFilter !== "") spec["exclude-filter"] = group.excludeFilter
    groupSpecs.push(spec)
  }

  // 3. 按规则集绑定顺序展平规则并去重，同时校验出口目标
  const seenRules = new Set<string>()
  const ruleLines: string[] = []
  for (const binding of profile.ruleSetBindings) {
    const ruleSet = ruleSetBySlug.get(binding.slug)
    if (!ruleSet) {
      throw new PublicOperationError(
        400,
        `方案引用的规则集「${binding.slug}」不存在`
      )
    }
    const target =
      binding.target && binding.target.trim() !== ""
        ? binding.target.trim()
        : ruleSet.defaultTarget
    if (!isAllowedTarget(target)) {
      throw new PublicOperationError(
        400,
        `规则集「${ruleSet.name}」的分流目标「${target}」未包含在当前方案的代理组中`
      )
    }
    for (const entry of ruleSet.rules) {
      const normalized = normalizeRuleEntry(entry)
      if (!normalized) continue
      const noResolve = normalized.noResolve === true
      const dedupeKey = `${normalized.type}|${normalized.value}|${noResolve ? "1" : "0"}`
      if (seenRules.has(dedupeKey)) continue
      seenRules.add(dedupeKey)
      ruleLines.push(
        `${normalized.type},${normalized.value},${target}${noResolve ? ",no-resolve" : ""}`
      )
    }
  }

  if (!isAllowedTarget(profile.matchTarget)) {
    throw new PublicOperationError(
      400,
      `兜底规则 MATCH 的目标「${profile.matchTarget}」未包含在当前方案的代理组中`
    )
  }
  ruleLines.push(`MATCH,${profile.matchTarget}`)

  // 4. 读取现有 config.yaml 基础段落，原位替换 proxy-providers / proxy-groups / rules
  const configPath = path.join(dataDir, "config.yaml")
  let baseBytes: string
  try {
    baseBytes = await readFile(configPath, "utf8")
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
    if (requireBaseConfig) {
      throw new PublicOperationError(404, `找不到运行时配置：${configPath}`)
    }
    warnings.push(
      `未找到现有 ${configPath}，预览使用默认基础头（mode / mixed-port / allow-lan）`
    )
    baseBytes = "mode: rule\nmixed-port: 7897\nallow-lan: true\n"
  }

  let doc: Document
  try {
    doc = parseDocument(baseBytes)
  } catch (error) {
    throw new PublicOperationError(
      400,
      `现有 config.yaml 解析失败：${error instanceof Error ? error.message : String(error)}`
    )
  }
  if (doc.errors.length > 0) {
    throw new PublicOperationError(
      400,
      `现有 config.yaml 解析失败：${doc.errors[0]?.message ?? "未知错误"}`
    )
  }
  if (!isRecord(doc.toJS()) || doc.contents === null) {
    throw new PublicOperationError(
      400,
      "现有 config.yaml 根节点不是有效的 YAML 映射对象"
    )
  }

  doc.delete("rule-providers")
  doc.set("proxy-providers", providers)
  doc.set("proxy-groups", groupSpecs)
  doc.set("rules", ruleLines)

  const lines = getProxyLinesStore().listLines()
  const availableGroupNames = new Set(groupSpecs.map((item) => item.name))
  for (const line of lines) {
    if (
      line.engineTarget !== "DIRECT" &&
      !availableGroupNames.has(line.engineTarget)
    ) {
      throw new PublicOperationError(
        400,
        `代理线路「${line.name}（${line.id}）」绑定的策略组「${line.engineTarget}」不在当前方案中`
      )
    }
  }
  if (lines.length > 0) {
    doc.set("listeners", renderMihomoListeners(lines))
  } else {
    doc.delete("listeners")
  }
  const yamlText = doc.toString({ indent: 2, lineWidth: 0 })

  return {
    yamlText,
    providerCount,
    groupCount: groupSpecs.length,
    ruleCount: ruleLines.length,
    warnings,
  }
}

export const previewFlClashProfile = async (
  id: string
): Promise<FlClashProfilePreview> => {
  if (!isValidRuleSetSlug(id)) {
    throw new PublicOperationError(400, "方案标识不合法")
  }
  const profile = getFlClashBuilderStore().getProfile(id)
  if (!profile) {
    throw new PublicOperationError(404, `方案「${id}」不存在`)
  }
  const composed = await composeProfileConfig(profile, false)
  return {
    profileId: profile.id,
    profileName: profile.name,
    providerCount: composed.providerCount,
    groupCount: composed.groupCount,
    ruleCount: composed.ruleCount,
    warnings: composed.warnings,
    previewYaml: sanitizeRuntimeConfigYaml(composed.yamlText),
  }
}

export const applyFlClashProfile = async (
  id: string
): Promise<FlClashProfileApplyResponse> => {
  if (!isValidRuleSetSlug(id)) {
    throw new PublicOperationError(400, "方案标识不合法")
  }
  const dataDir = resolveEffectiveFlClashSettings().dataDir
  if (detectProxyClientKind(dataDir) !== "mihomo") {
    throw new PublicOperationError(
      400,
      "桌面端 FlClash 由客户端管理 config.yaml，仅 Mihomo 服务端宿主支持应用写回"
    )
  }
  const store = getFlClashBuilderStore()
  const profile = store.getProfile(id)
  if (!profile) {
    throw new PublicOperationError(404, `方案「${id}」不存在`)
  }
  const composed = await composeProfileConfig(profile, true)
  const configPath = path.join(dataDir, "config.yaml")
  const originalBytes = await readFile(configPath, "utf8")

  const backupPath = `${configPath}.bak.${compactTimestamp(new Date())}`
  try {
    await writeFileAtomic(backupPath, originalBytes)
  } catch (error) {
    throw new Error(
      `创建备份失败：${error instanceof Error ? error.message : String(error)}`
    )
  }
  try {
    await writeFileAtomic(configPath, composed.yamlText)
  } catch (error) {
    throw new Error(
      `写入 config.yaml 失败：${error instanceof Error ? error.message : String(error)}`
    )
  }

  let reloaded = false
  try {
    await reloadControllerConfig(configPath)
    reloaded = true
  } catch (error) {
    const kind = error instanceof ControllerError ? error.kind : null
    if (
      kind === "unavailable" ||
      kind === "controller_disabled" ||
      kind === "not_configured"
    ) {
      // 控制器未开启或不可达：保留写入文件与备份，明确告知未热重载
      reloaded = false
    } else {
      // Mihomo 明确拒绝新配置：回滚原始 config.yaml，防止留下坏配置
      try {
        await writeFileAtomic(configPath, originalBytes)
      } catch (rollbackError) {
        throw new Error(
          `Mihomo 热重载拒绝配置（${error instanceof Error ? error.message : String(error)}），且自动回滚失败：${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}；请使用备份 ${backupPath} 恢复`
        )
      }
      mapControllerMutationError(error)
    }
  }

  const appliedAt = Math.floor(Date.now() / 1000)
  store.saveBuilderAppliedState(profile.id, appliedAt, backupPath)
  const message = reloaded
    ? `已切换至方案「${profile.name}」并热重载 Mihomo（${composed.providerCount} 个订阅、${composed.groupCount} 个代理组、${composed.ruleCount} 条规则）`
    : `已将方案「${profile.name}」写入 config.yaml 并备份，但 Mihomo 控制器未响应热重载，请在 Mihomo 恢复运行后核实`
  return {
    message,
    profileId: profile.id,
    configPath,
    backupPath,
    reloaded,
    appliedAt,
  }
}

/* ---------- 从运行配置导入 ---------- */

export const importFlClashBuilderFromRuntime =
  async (): Promise<FlClashBuilderImportResponse> => {
    const dataDir = resolveEffectiveFlClashSettings().dataDir
    const runtimeDoc = await readRuntimeConfigDoc(dataDir)
    const store = getFlClashBuilderStore()
    const ruleSetStore = getFlClashRuleSetStore()
    const doc = runtimeDoc.doc

    // 1. 导入 HTTP proxy-providers
    const importedSubIds: string[] = []
    if (isRecord(doc["proxy-providers"])) {
      const entries = Object.entries(doc["proxy-providers"]).sort(
        ([left], [right]) => left.localeCompare(right)
      )
      for (const [name, raw] of entries) {
        if (!isRecord(raw)) continue
        const type = typeof raw.type === "string" ? raw.type : ""
        const rawUrl = typeof raw.url === "string" ? raw.url : ""
        if (type !== "http" || rawUrl.trim() === "") continue
        let interval = 3600
        const rawInterval = intFromAny(raw.interval)
        if (rawInterval !== null && rawInterval >= 60) interval = rawInterval
        let healthCheckEnabled = true
        let healthCheckUrl = DEFAULT_DELAY_TEST_URL
        let healthCheckInterval = 600
        if (isRecord(raw["health-check"])) {
          const hc = raw["health-check"]
          if (typeof hc.enable === "boolean") healthCheckEnabled = hc.enable
          if (typeof hc.url === "string" && hc.url.trim() !== "") {
            healthCheckUrl = hc.url.trim()
          }
          const hcInterval = intFromAny(hc.interval)
          if (hcInterval !== null && hcInterval >= 30) {
            healthCheckInterval = hcInterval
          }
        }
        store.upsertSubscription({
          id: name,
          url: rawUrl.trim(),
          interval,
          filter: typeof raw.filter === "string" ? raw.filter.trim() : "",
          excludeFilter:
            typeof raw["exclude-filter"] === "string"
              ? raw["exclude-filter"].trim()
              : "",
          healthCheckEnabled,
          healthCheckUrl,
          healthCheckInterval,
          filePath: typeof raw.path === "string" ? raw.path.trim() : "",
        })
        importedSubIds.push(name)
      }
    }

    // 2. 导入 proxy-groups（保留原排列顺序）
    const importedGroupNames: string[] = []
    const rawGroups = Array.isArray(doc["proxy-groups"])
      ? doc["proxy-groups"]
      : []
    for (const [index, raw] of rawGroups.entries()) {
      if (!isRecord(raw)) continue
      const rawName = typeof raw.name === "string" ? raw.name : ""
      const name = sanitizeSingleLineName(rawName)
      if (name === "") continue
      let type = typeof raw.type === "string" ? raw.type : ""
      if (!isValidBuilderProxyGroupType(type)) type = "select"
      const use = Array.isArray(raw.use)
        ? raw.use
            .filter(
              (item): item is string =>
                typeof item === "string" && item.trim() !== ""
            )
            .map((item) => item.trim())
        : []
      const proxies = Array.isArray(raw.proxies)
        ? raw.proxies
            .filter(
              (item): item is string =>
                typeof item === "string" && item.trim() !== ""
            )
            .map((item) => item.trim())
        : []
      const rawUrl = typeof raw.url === "string" ? raw.url.trim() : ""
      let interval = 300
      const rawInterval = intFromAny(raw.interval)
      if (rawInterval !== null && rawInterval >= 30) interval = rawInterval
      const rawTolerance = intFromAny(raw.tolerance)
      const tolerance =
        rawTolerance !== null && rawTolerance >= 0 ? rawTolerance : null
      store.upsertProxyGroup(
        {
          name,
          type: type as FlClashProxyGroup["type"],
          use,
          proxies,
          filter: typeof raw.filter === "string" ? raw.filter.trim() : "",
          excludeFilter:
            typeof raw["exclude-filter"] === "string"
              ? raw["exclude-filter"].trim()
              : "",
          url: rawUrl === "" ? DEFAULT_DELAY_TEST_URL : rawUrl,
          interval,
          tolerance,
          lazy: typeof raw.lazy === "boolean" ? raw.lazy : false,
        },
        undefined,
        index
      )
      importedGroupNames.push(name)
    }

    // 3. 按连续出口分组导入 rules 为 rule-sets（保留优先级顺序）
    type RuleBlock = { target: string; entries: FlClashRuleEntry[] }
    const blocks: RuleBlock[] = []
    let matchTarget = "DIRECT"
    if (importedGroupNames.length > 0)
      matchTarget = importedGroupNames[0] ?? "DIRECT"
    const rawRules = Array.isArray(doc.rules) ? doc.rules : []
    for (const raw of rawRules) {
      if (typeof raw !== "string") continue
      const parsed = parseConfigRuleLine(raw)
      if (!parsed) continue
      if (parsed.type === "MATCH") {
        if (parsed.target !== "") matchTarget = parsed.target
        continue
      }
      if (!isFlClashRuleType(parsed.type)) continue
      const entry: FlClashRuleEntry = {
        type: parsed.type,
        value: parsed.value,
        ...(parsed.noResolve ? { noResolve: true } : {}),
      }
      const last = blocks[blocks.length - 1]
      if (!last || last.target !== parsed.target) {
        blocks.push({ target: parsed.target, entries: [entry] })
      } else {
        last.entries.push(entry)
      }
    }

    const bindings: { slug: string; target: string | null }[] = []
    for (const [index, block] of blocks.entries()) {
      const slug = `runtime-block-${index + 1}`
      let ruleSetName = `运行配置 · ${block.target}`
      if (blocks.length > 1 && index > 0) {
        const seenTarget = blocks
          .slice(0, index)
          .some((item) => item.target === block.target)
        if (seenTarget) {
          ruleSetName = `运行配置 · ${block.target} (#${index + 1})`
        }
      }
      await ruleSetStore.upsert(slug, {
        name: ruleSetName,
        description: `从 ${runtimeDoc.filePath} 导入的第 ${index + 1} 段规则（原线路：${block.target}）`,
        defaultTarget: block.target,
        rules: block.entries,
      })
      bindings.push({ slug, target: null })
    }

    const profileId = "runtime-default"
    store.upsertProfile(profileId, {
      name: "路由器当前方案",
      description: `从 ${runtimeDoc.filePath} 导入的基线配置`,
      subscriptionIds: importedSubIds,
      proxyGroupNames: importedGroupNames,
      ruleSetBindings: bindings,
      matchTarget,
    })
    store.saveBuilderAppliedState(profileId, Math.floor(Date.now() / 1000), "")

    return {
      message: `已从运行配置导入 ${importedSubIds.length} 个订阅、${importedGroupNames.length} 个代理组、${bindings.length} 组规则集，并生成方案「路由器当前方案」`,
      importedSubscriptions: importedSubIds.length,
      importedGroups: importedGroupNames.length,
      importedRuleSets: bindings.length,
      profileId,
    }
  }
