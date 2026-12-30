import { readFile } from "node:fs/promises"
import path from "node:path"
import { logduck } from "@server/common/logduck/client"
import { env } from "@server/env"
import { resolveEffectiveFlClashSettings } from "@server/server-config/service"
import { parse as parseYaml } from "yaml"
import {
  ControllerError,
  type ControllerTarget,
  describeTarget,
  requestController,
} from "./transport"

/**
 * FlClash 外部控制器自动发现。
 *
 * 优先级：
 * 1. 显式环境变量 FLCLASH_CONTROLLER_URL（+ 可选 FLCLASH_SECRET）—— 存在即权威，严禁非回环地址。
 * 2. 自动读取 FlClash 运行时 config.yaml 中的 external-controller 与 secret。
 *    若 config.yaml 存在但 external-controller 为空，明确返回 controller_disabled，
 *    引导用户在 FlClash 设置中开启外部控制器。
 */

const TARGET_TTL_MS = 30_000
const BACKOFF_MS = 5_000
const PROBE_TIMEOUT_MS = 1200

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

export const parseYamlRecord = (text: string): Record<string, unknown> => {
  if (!text.trim()) return {}
  try {
    const parsed: unknown = parseYaml(text)
    if (parsed === null || parsed === undefined) return {}
    if (!isRecord(parsed)) {
      throw new Error("YAML 根节点不是映射对象")
    }
    return parsed
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(`解析 FlClash YAML 配置失败：${detail}`, { tag: "flclash" })
    throw new Error(`解析 FlClash YAML 配置失败：${detail}`, { cause: error })
  }
}

/** 只接受本机回环 HTTP 地址；其他主机、凭据 URL 一律拒绝，防止 secret 外泄。 */
export const parseLoopbackTcp = (
  value: string | undefined,
  secret: string | null,
  source: ControllerTarget["source"]
): ControllerTarget | null => {
  const text = (value ?? "").trim()
  if (!text) return null
  const withScheme = text.startsWith("http://") ? text : `http://${text}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    return null
  }
  if (url.protocol !== "http:" || url.username || url.password) return null
  if (!["127.0.0.1", "[::1]"].includes(url.hostname)) return null
  if (!url.port) return null
  return {
    kind: "tcp",
    baseUrl: new URL(`${url.protocol}//${url.host}`),
    secret,
    source,
  }
}

export const extractRuntimeConfigController = (
  configText: string
):
  | { kind: "target"; target: ControllerTarget }
  | { kind: "disabled" }
  | { kind: "invalid"; raw: string } => {
  const doc = parseYamlRecord(configText)
  const rawController =
    typeof doc["external-controller"] === "string"
      ? doc["external-controller"].trim()
      : ""
  if (rawController === "") return { kind: "disabled" }
  // 0.0.0.0 / [::] 表示控制器监听本机全网卡（如路由器 Mihomo），连回本机时归一到回环地址。
  const normalizedLoopback = rawController
    .replace(/^0\.0\.0\.0:/, "127.0.0.1:")
    .replace(/^\[::\]:/, "[::1]:")
  const secret =
    typeof doc.secret === "string" && doc.secret.trim() !== ""
      ? doc.secret.trim()
      : null
  const target = parseLoopbackTcp(normalizedLoopback, secret, "runtime_config")
  if (!target) return { kind: "invalid", raw: rawController }
  return { kind: "target", target }
}

export const isControllerVersionPayload = (value: unknown): boolean =>
  isRecord(value) &&
  typeof value.version === "string" &&
  typeof value.meta === "boolean"

export const explicitTarget = (): ControllerTarget | null => {
  const settings = resolveEffectiveFlClashSettings()
  const url = settings.controllerUrl
  if (!url) return null
  const secret = settings.secret || null
  const target = parseLoopbackTcp(url, secret, "env")
  if (!target) {
    throw new ControllerError(
      "FLCLASH_CONTROLLER_URL 必须是本机回环 HTTP 地址（http://127.0.0.1:<端口> 或 http://[::1]:<端口>）",
      "not_configured"
    )
  }
  return target
}

type ProbeResult = "ok" | "needs_secret" | "reject"

const probe = async (
  target: ControllerTarget,
  timeoutMs: number
): Promise<ProbeResult> => {
  try {
    const payload = await requestController(target, "/version", { timeoutMs })
    return isControllerVersionPayload(payload) ? "ok" : "reject"
  } catch (error) {
    if (error instanceof ControllerError && error.kind === "unauthorized") {
      return "needs_secret"
    }
    return "reject"
  }
}

let cached: { target: ControllerTarget; at: number } | null = null
let lastFailure: { error: ControllerError; at: number } | null = null

export const resetControllerTarget = (): void => {
  cached = null
  lastFailure = null
}

export const resolveControllerTarget = async (
  options: {
    dataDir?: string
    now?: () => number
    probeTimeoutMs?: number
  } = {}
): Promise<ControllerTarget> => {
  const now = options.now ?? Date.now
  const explicit = explicitTarget()
  if (explicit) return explicit

  if (cached && now() - cached.at < TARGET_TTL_MS) return cached.target
  if (lastFailure && now() - lastFailure.at < BACKOFF_MS) {
    throw lastFailure.error
  }

  const enabled = env.FLCLASH_AUTO_DISCOVER !== "0"
  if (!enabled) {
    const error = new ControllerError(
      "代理控制接口自动发现已关闭，且未配置 Controller URL",
      "not_configured"
    )
    lastFailure = { error, at: now() }
    throw error
  }

  const settings = resolveEffectiveFlClashSettings()
  const dataDir = options.dataDir ?? settings.dataDir
  const configFile = path.join(dataDir, "config.yaml")
  let configText: string
  try {
    configText = await readFile(configFile, "utf8")
  } catch {
    const error = new ControllerError(
      `找不到 FlClash / Mihomo 运行时配置：${configFile}（请先启动代理服务）`,
      "not_configured"
    )
    lastFailure = { error, at: now() }
    throw error
  }

  try {
    parseYaml(configText)
  } catch (yamlError) {
    const reason =
      yamlError instanceof Error ? yamlError.message : String(yamlError)
    const error = new ControllerError(
      `解析 FlClash / Mihomo 配置文件失败（${configFile}）：${reason}`,
      "not_configured"
    )
    lastFailure = { error, at: now() }
    throw error
  }
  const extracted = extractRuntimeConfigController(configText)
  if (extracted.kind === "disabled") {
    const error = new ControllerError(
      `外部控制器未开启（${configFile}）；请在 FlClash 设置或该配置文件中开启 external-controller`,
      "controller_disabled"
    )
    lastFailure = { error, at: now() }
    throw error
  }
  if (extracted.kind === "invalid") {
    const error = new ControllerError(
      `${configFile} 中的 external-controller 不是本机可连接地址：${extracted.raw}`,
      "not_configured"
    )
    lastFailure = { error, at: now() }
    throw error
  }

  // 允许主机配置或环境变量单独覆盖 secret（未配置时使用 config.yaml 自动提取的 secret）
  const overrideSecret = settings.secret
  const candidate: ControllerTarget = overrideSecret
    ? { ...extracted.target, secret: overrideSecret }
    : extracted.target

  const timeoutMs = options.probeTimeoutMs ?? PROBE_TIMEOUT_MS
  const result = await probe(candidate, timeoutMs)
  if (result !== "reject") {
    cached = { target: candidate, at: now() }
    lastFailure = null
    return candidate
  }

  const error = new ControllerError(
    `FlClash / Mihomo 控制接口暂不可达（${describeTarget(candidate)}），请确认代理核心正在运行`,
    "unavailable"
  )
  lastFailure = { error, at: now() }
  logduck.warn(
    `FlClash / Mihomo 控制接口不可达：${describeTarget(candidate)}`,
    {
      tag: "fallback",
    }
  )
  throw error
}
