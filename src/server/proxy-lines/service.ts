import { execFile } from "node:child_process"
import { readFile } from "node:fs/promises"
import net from "node:net"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { logduck } from "@server/common/logduck/client"
import { PublicOperationError } from "@server/common/public-error"
import { applyFlClashProfile } from "@server/flclash/builder"
import { getFlClashBuilderStore } from "@server/flclash/builder-store"
import { detectProxyClientKind } from "@server/flclash/host"
import { restartFlClashService } from "@server/flclash/service"
import { resolveEffectiveFlClashSettings } from "@server/server-config/service"
import type {
  ApplyProxyLinesResponse,
  CheckProxyLinesResponse,
  ProbeProxyLinesResponse,
  ProxyLine,
  ProxyLineCheckResult,
  ProxyLineProbeResult,
  ProxyLinesOverview,
  UpsertProxyLineBody,
} from "@shared/api-contract"
import { parse as parseYaml } from "yaml"
import {
  findProxyLineConflicts,
  formatProxyLineUrl,
  getProxyLinesStore,
  type ProxyLinesStore,
  renderMihomoListeners,
  type StoredProxyLine,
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

const toApiLine = (stored: StoredProxyLine, publicHost: string): ProxyLine => ({
  ...stored,
  proxyUrl: formatProxyLineUrl(stored.protocol, publicHost, stored.port),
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

export const getProxyLinesOverview = (
  store: ProxyLinesStore = getProxyLinesStore()
): ProxyLinesOverview => {
  const publicHost = resolveLanPublicHost()
  const stored = store.listLines()
  const engine = getEngineContext()
  return {
    lines: stored.map((item) => toApiLine(item, publicHost)),
    conflicts: findProxyLineConflicts(stored),
    availableTargets: engine.availableTargets,
    engineSupported: engine.engineSupported,
    publicHost,
    activeProfileId: engine.activeProfile?.id ?? null,
    activeProfileName: engine.activeProfile?.name ?? null,
  }
}

export const upsertProxyLineItem = (
  body: UpsertProxyLineBody,
  store: ProxyLinesStore = getProxyLinesStore()
): ProxyLine => {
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
  return toApiLine(store.upsertLine(body), publicHost)
}

export const deleteProxyLineItem = (
  id: string,
  store: ProxyLinesStore = getProxyLinesStore()
): string => {
  const removed = store.deleteLine(id)
  if (!removed) {
    throw new PublicOperationError(404, `代理线路「${id}」不存在`)
  }
  return `已删除代理线路「${id}」`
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

const probeSingleLine = async (
  line: StoredProxyLine
): Promise<ProxyLineProbeResult> => {
  const checkedAt = Math.floor(Date.now() / 1000)
  try {
    // 走 socks5-hostname 让远端解析域名，直接用 Cloudflare trace 回显真实线路 IP 与国家代码，避免第三方 API 429 限流。
    const { stdout } = await execFileAsync(
      "curl",
      [
        "--silent",
        "--show-error",
        "--fail",
        "--max-time",
        "10",
        "--socks5-hostname",
        `127.0.0.1:${line.port}`,
        "https://www.cloudflare.com/cdn-cgi/trace",
      ],
      { timeout: 12_000, maxBuffer: 64 * 1024 }
    )
    const { ip, countryCode } = parseCloudflareTrace(stdout)
    if (!ip) {
      return {
        id: line.id,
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
      id: line.id,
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
      id: line.id,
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

const checkSingleLine = async (
  line: StoredProxyLine
): Promise<ProxyLineCheckResult> => {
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
        `127.0.0.1:${line.port}`,
        GOOGLE_CHECK_URL,
      ],
      { timeout: 12_000, maxBuffer: 64 * 1024 }
    )
    const { statusCode, latencyMs } = parseCurlCheckOutput(stdout)
    const ok = statusCode !== null && statusCode >= 200 && statusCode < 400
    return {
      id: line.id,
      ok,
      targetUrl: GOOGLE_CHECK_URL,
      statusCode,
      latencyMs,
      checkedAt,
      error: ok ? null : `HTTP ${statusCode ?? "未知"}`,
    }
  } catch (error) {
    return {
      id: line.id,
      ok: false,
      targetUrl: GOOGLE_CHECK_URL,
      statusCode: null,
      latencyMs: null,
      checkedAt,
      error: formatCurlError(error),
    }
  }
}

export const checkProxyLinesByTarget = async (
  targetId?: string,
  store: ProxyLinesStore = getProxyLinesStore()
): Promise<CheckProxyLinesResponse> => {
  const lines = targetId ? [store.getLine(targetId)] : store.listLines()
  const targets = lines.filter((item): item is StoredProxyLine => item !== null)
  if (targetId && targets.length === 0) {
    throw new PublicOperationError(404, `代理线路「${targetId}」不存在`)
  }
  const results = await Promise.all(targets.map(checkSingleLine))
  for (const result of results) {
    store.saveCheckResult(result)
  }
  return { results }
}

export const probeProxyLinesByTarget = async (
  targetId?: string,
  store: ProxyLinesStore = getProxyLinesStore()
): Promise<ProbeProxyLinesResponse> => {
  const lines = targetId ? [store.getLine(targetId)] : store.listLines()
  const targets = lines.filter((item): item is StoredProxyLine => item !== null)
  if (targetId && targets.length === 0) {
    throw new PublicOperationError(404, `代理线路「${targetId}」不存在`)
  }
  const results = await Promise.all(targets.map(probeSingleLine))
  for (const result of results) {
    store.saveProbeResult(result)
  }
  return {
    results,
    conflicts: findProxyLineConflicts(store.listLines()),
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
  let text: string
  try {
    text = await readFile(configPath, "utf8")
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
      return null
    }
    throw error
  }
  try {
    const doc = parseYaml(text)
    if (doc && typeof doc === "object" && "listeners" in doc) {
      return (doc as Record<string, unknown>).listeners ?? []
    }
    return []
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(`解析代理配置 listeners 失败（${configPath}）：${detail}`, {
      tag: "proxy-lines",
    })
    throw error
  }
}

export const applyProxyLinesToEngine = async (
  store: ProxyLinesStore = getProxyLinesStore()
): Promise<ApplyProxyLinesResponse> => {
  const engine = getEngineContext()
  if (!engine.engineSupported) {
    throw new PublicOperationError(
      400,
      "当前宿主未运行可托管的 Mihomo 引擎，请在软路由主机上应用线路配置"
    )
  }
  if (!engine.activeProfile) {
    throw new PublicOperationError(
      400,
      "当前尚未激活配置组装方案，请先在 Mihomo/FLClash 配置组装中应用一个方案"
    )
  }
  const lines = store.listLines()
  const configPath = path.join(
    resolveEffectiveFlClashSettings().dataDir,
    "config.yaml"
  )
  const prevListeners = await readCurrentConfigListeners(configPath)
  const nextListeners = renderMihomoListeners(lines)
  const listenersChanged =
    prevListeners === null ||
    JSON.stringify(prevListeners) !== JSON.stringify(nextListeners)

  const applied = await applyFlClashProfile(engine.activeProfile.id)

  // Mihomo 热重载（PUT /configs?force=true）不会可靠地重新绑定被增删/改名/换组的 listeners。
  let restarted = false
  if (process.platform === "linux") {
    const portChecks = await Promise.all(
      lines.map((line) => isLocalPortOpen(line.port))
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
    message: `已应用 ${lines.length} 个代理线路监听并${suffix}`,
    listenerCount: lines.length,
    reloaded: applied.reloaded || restarted,
    backupPath: applied.backupPath,
    appliedAt: applied.appliedAt,
  }
}
