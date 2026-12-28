import { execFile } from "node:child_process"
import { readFile } from "node:fs/promises"
import net from "node:net"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { PublicOperationError } from "@server/common/public-error"
import { applyFlClashProfile } from "@server/flclash/builder"
import { getFlClashBuilderStore } from "@server/flclash/builder-store"
import { detectProxyClientKind } from "@server/flclash/host"
import { restartFlClashService } from "@server/flclash/service"
import { resolveEffectiveFlClashSettings } from "@server/server-config/service"
import type {
  ApplyProxyExitsResponse,
  CheckProxyExitsResponse,
  ProbeProxyExitsResponse,
  ProxyExit,
  ProxyExitCheckResult,
  ProxyExitProbeResult,
  ProxyExitsOverview,
  UpsertProxyExitBody,
} from "@shared/api-contract"
import { parse as parseYaml } from "yaml"
import {
  findProxyExitConflicts,
  formatProxyExitUrl,
  getProxyExitsStore,
  type ProxyExitsStore,
  renderMihomoListeners,
  type StoredProxyExit,
} from "./store"

const execFileAsync = promisify(execFile)

/** 选择局域网可达的主 IPv4 地址，用于拼出各出口对外的固定代理 URL。 */
export const resolveLanPublicHost = (): string => {
  const override = process.env.HOSTDECK_PUBLIC_HOST?.trim()
  if (override) return override
  const nets = os.networkInterfaces()
  const candidates: string[] = []
  for (const entries of Object.values(nets)) {
    if (!entries) continue
    for (const entry of entries) {
      if (entry.family !== "IPv4" || entry.internal) continue
      if (entry.address.startsWith("192.168.")) return entry.address
      candidates.push(entry.address)
    }
  }
  return candidates[0] ?? "127.0.0.1"
}

const toApiExit = (stored: StoredProxyExit, publicHost: string): ProxyExit => ({
  ...stored,
  proxyUrl: formatProxyExitUrl(stored.protocol, publicHost, stored.port),
})

const getEngineContext = () => {
  const dataDir = resolveEffectiveFlClashSettings().dataDir
  const engineSupported = detectProxyClientKind(dataDir) === "mihomo"
  const builderStore = getFlClashBuilderStore()
  const state = builderStore.getBuilderState()
  const activeProfile = state.activeProfileId
    ? builderStore.getProfile(state.activeProfileId)
    : null
  const availableTargets = activeProfile
    ? activeProfile.proxyGroupNames
    : builderStore.listProxyGroups().map((group) => group.name)
  return {
    engineSupported,
    activeProfile,
    availableTargets,
  }
}

export const getProxyExitsOverview = (
  store: ProxyExitsStore = getProxyExitsStore()
): ProxyExitsOverview => {
  const publicHost = resolveLanPublicHost()
  const stored = store.listExits()
  const engine = getEngineContext()
  return {
    exits: stored.map((item) => toApiExit(item, publicHost)),
    conflicts: findProxyExitConflicts(stored),
    availableTargets: engine.availableTargets,
    engineSupported: engine.engineSupported,
    publicHost,
    activeProfileId: engine.activeProfile?.id ?? null,
    activeProfileName: engine.activeProfile?.name ?? null,
  }
}

export const upsertProxyExitItem = (
  body: UpsertProxyExitBody,
  store: ProxyExitsStore = getProxyExitsStore()
): ProxyExit => {
  const publicHost = resolveLanPublicHost()
  const engine = getEngineContext()
  if (
    engine.engineSupported &&
    engine.availableTargets.length > 0 &&
    body.engineTarget !== "DIRECT" &&
    !engine.availableTargets.includes(body.engineTarget)
  ) {
    throw new PublicOperationError(
      400,
      `策略组「${body.engineTarget}」不在当前生效方案中（可选：${engine.availableTargets.join("、")}）`
    )
  }
  return toApiExit(store.upsertExit(body), publicHost)
}

export const deleteProxyExitItem = (
  id: string,
  store: ProxyExitsStore = getProxyExitsStore()
): string => {
  const removed = store.deleteExit(id)
  if (!removed) {
    throw new PublicOperationError(404, `代理出口「${id}」不存在`)
  }
  return `已删除代理出口「${id}」`
}

export const parseCloudflareTrace = (
  raw: string
): { ip: string | null; countryCode: string | null } => {
  let ip: string | null = null
  let countryCode: string | null = null
  for (const line of raw.split(/\r?\n/)) {
    const idx = line.indexOf("=")
    if (idx === -1) continue
    const key = line.slice(0, idx).trim()
    const value = line.slice(idx + 1).trim()
    if (key === "ip" && value) ip = value
    if (key === "loc" && value) countryCode = value
  }
  return { ip, countryCode }
}

const formatCurlError = (error: unknown): string => {
  const raw =
    error && typeof error === "object" && "stderr" in error
      ? String((error as { stderr?: unknown }).stderr ?? "")
      : error instanceof Error
        ? error.message
        : String(error)
  const trimmed = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("Command failed:"))
    .join(" ")
  return (trimmed || "探测失败").slice(0, 180)
}

const probeSingleExit = async (
  exit: StoredProxyExit
): Promise<ProxyExitProbeResult> => {
  const checkedAt = Math.floor(Date.now() / 1000)
  try {
    // 走 socks5-hostname 让远端解析域名，直接用 Cloudflare trace 回显真实出口 IP 与国家代码，避免第三方 API 429 限流。
    const { stdout } = await execFileAsync(
      "curl",
      [
        "--silent",
        "--show-error",
        "--fail",
        "--max-time",
        "10",
        "--socks5-hostname",
        `127.0.0.1:${exit.port}`,
        "https://www.cloudflare.com/cdn-cgi/trace",
      ],
      { timeout: 12_000, maxBuffer: 64 * 1024 }
    )
    const { ip, countryCode } = parseCloudflareTrace(stdout)
    if (!ip) {
      return {
        id: exit.id,
        ok: false,
        ip: null,
        country: null,
        countryCode: null,
        city: null,
        org: null,
        checkedAt,
        error: "响应缺少 ip 字段",
      }
    }
    return {
      id: exit.id,
      ok: true,
      ip,
      country: countryCode,
      countryCode,
      city: null,
      org: null,
      checkedAt,
      error: null,
    }
  } catch (error) {
    return {
      id: exit.id,
      ok: false,
      ip: null,
      country: null,
      countryCode: null,
      city: null,
      org: null,
      checkedAt,
      error: formatCurlError(error),
    }
  }
}

export const GOOGLE_CHECK_URL = "https://www.google.com/generate_204"

export const parseCurlCheckOutput = (
  stdout: string
): { statusCode: number | null; latencyMs: number | null } => {
  const parts = stdout.trim().split(/\s+/)
  const code = Number(parts[0])
  const seconds = Number(parts[1])
  return {
    statusCode: Number.isInteger(code) && code > 0 ? code : null,
    latencyMs:
      Number.isFinite(seconds) && seconds >= 0
        ? Math.round(seconds * 1000)
        : null,
  }
}

const checkSingleExit = async (
  exit: StoredProxyExit
): Promise<ProxyExitCheckResult> => {
  const checkedAt = Math.floor(Date.now() / 1000)
  try {
    const { stdout } = await execFileAsync(
      "curl",
      [
        "--silent",
        "--show-error",
        "--output",
        "/dev/null",
        "--max-time",
        "10",
        "--write-out",
        "%{http_code} %{time_total}",
        "--socks5-hostname",
        `127.0.0.1:${exit.port}`,
        GOOGLE_CHECK_URL,
      ],
      { timeout: 12_000, maxBuffer: 64 * 1024 }
    )
    const { statusCode, latencyMs } = parseCurlCheckOutput(stdout)
    const ok = statusCode !== null && statusCode >= 200 && statusCode < 400
    return {
      id: exit.id,
      ok,
      targetUrl: GOOGLE_CHECK_URL,
      statusCode,
      latencyMs,
      checkedAt,
      error: ok ? null : `HTTP ${statusCode ?? "未知"}`,
    }
  } catch (error) {
    return {
      id: exit.id,
      ok: false,
      targetUrl: GOOGLE_CHECK_URL,
      statusCode: null,
      latencyMs: null,
      checkedAt,
      error: formatCurlError(error),
    }
  }
}

export const checkProxyExitsByTarget = async (
  targetId?: string,
  store: ProxyExitsStore = getProxyExitsStore()
): Promise<CheckProxyExitsResponse> => {
  const exits = targetId ? [store.getExit(targetId)] : store.listExits()
  const targets = exits.filter((item): item is StoredProxyExit => item !== null)
  if (targetId && targets.length === 0) {
    throw new PublicOperationError(404, `代理出口「${targetId}」不存在`)
  }
  const results = await Promise.all(targets.map(checkSingleExit))
  for (const result of results) {
    store.saveCheckResult(result)
  }
  return { results }
}

export const probeProxyExitsByTarget = async (
  targetId?: string,
  store: ProxyExitsStore = getProxyExitsStore()
): Promise<ProbeProxyExitsResponse> => {
  const exits = targetId ? [store.getExit(targetId)] : store.listExits()
  const targets = exits.filter((item): item is StoredProxyExit => item !== null)
  if (targetId && targets.length === 0) {
    throw new PublicOperationError(404, `代理出口「${targetId}」不存在`)
  }
  const results = await Promise.all(targets.map(probeSingleExit))
  for (const result of results) {
    store.saveProbeResult(result)
  }
  return {
    results,
    conflicts: findProxyExitConflicts(store.listExits()),
  }
}

const isLocalPortOpen = (port: number, timeoutMs = 400): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = net.createConnection({ host: "127.0.0.1", port })
    let settled = false
    const finish = (ok: boolean) => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve(ok)
    }
    socket.setTimeout(timeoutMs)
    socket.once("connect", () => finish(true))
    socket.once("timeout", () => finish(false))
    socket.once("error", () => finish(false))
  })

const readCurrentConfigListeners = async (
  configPath: string
): Promise<unknown> => {
  try {
    const text = await readFile(configPath, "utf8")
    const doc = parseYaml(text)
    if (doc && typeof doc === "object" && "listeners" in doc) {
      return (doc as Record<string, unknown>).listeners ?? []
    }
    return []
  } catch {
    return null
  }
}

export const applyProxyExitsToEngine = async (
  store: ProxyExitsStore = getProxyExitsStore()
): Promise<ApplyProxyExitsResponse> => {
  const engine = getEngineContext()
  if (!engine.engineSupported) {
    throw new PublicOperationError(
      400,
      "当前宿主未运行可托管的 Mihomo 引擎，请在软路由主机上应用出口配置"
    )
  }
  if (!engine.activeProfile) {
    throw new PublicOperationError(
      400,
      "当前尚未激活配置组装方案，请先在 Mihomo/FLClash 配置组装中应用一个方案"
    )
  }
  const exits = store.listExits()
  const configPath = path.join(
    resolveEffectiveFlClashSettings().dataDir,
    "config.yaml"
  )
  const prevListeners = await readCurrentConfigListeners(configPath)
  const nextListeners = renderMihomoListeners(exits)
  const listenersChanged =
    prevListeners === null ||
    JSON.stringify(prevListeners) !== JSON.stringify(nextListeners)

  const applied = await applyFlClashProfile(engine.activeProfile.id)

  // Mihomo 热重载（PUT /configs?force=true）不会可靠地重新绑定被增删/改名/换组的 listeners。
  let restarted = false
  if (process.platform === "linux") {
    const portChecks = await Promise.all(
      exits.map((exit) => isLocalPortOpen(exit.port))
    )
    const missingPort = portChecks.some((ok) => !ok)
    if (listenersChanged || missingPort) {
      await restartFlClashService()
      restarted = true
    }
  }

  const suffix = restarted
    ? "自动重启 Mihomo 使端口生效"
    : applied.reloaded
      ? "热重载引擎（listeners 未变动，无需重启）"
      : "写入配置（未确认热重载）"

  return {
    message: `已应用 ${exits.length} 个代理出口监听并${suffix}`,
    listenerCount: exits.length,
    reloaded: applied.reloaded || restarted,
    backupPath: applied.backupPath,
    appliedAt: applied.appliedAt,
  }
}
