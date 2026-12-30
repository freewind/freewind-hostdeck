import { randomBytes, timingSafeEqual } from "node:crypto"
import { mkdirSync } from "node:fs"
import { readFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { logduck } from "@server/common/logduck/client"
import { PublicOperationError } from "@server/common/public-error"
import { SETTINGS_DATABASE_FILE } from "@server/env"
import { resolveLocalLanInterfaces } from "@server/hosts/lan-scan"
import { resolveEffectiveFlClashSettings } from "@server/server-config/service"
import type {
  FlClashLanSubscription,
  UpdateFlClashLanSubscriptionBody,
} from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import { validateHostAddress } from "@shared/hosts"
import { requestControllerRead } from "./controller"
import { parseYamlRecord } from "./discovery"

const TABLE = "flclash_lan_subscription"
const LOCAL_ROW_ID = "local"
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,64}$/

type LanSubRow = {
  enabled: number
  token: string | null
  updated_at: number | null
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const generateToken = (): string => randomBytes(24).toString("base64url")

const safeEqualToken = (left: string, right: string): boolean => {
  const a = Buffer.from(left, "utf8")
  const b = Buffer.from(right, "utf8")
  return a.length === b.length && timingSafeEqual(a, b)
}

export class FlClashLanSubscriptionStore {
  private readonly db: DatabaseSync

  constructor(dbFile: string = SETTINGS_DATABASE_FILE) {
    mkdirSync(path.dirname(dbFile), { recursive: true })
    this.db = new DatabaseSync(dbFile, { timeout: 5000 })
    this.db.exec("PRAGMA journal_mode = WAL")
    this.db.exec("PRAGMA synchronous = NORMAL")
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS ${TABLE} (
        id TEXT PRIMARY KEY,
        enabled INTEGER NOT NULL DEFAULT 0,
        token TEXT,
        updated_at INTEGER NOT NULL DEFAULT 0
      );
    `)
  }

  close(): void {
    this.db.close()
  }

  getState(): {
    enabled: boolean
    token: string | null
    updatedAt: number | null
  } {
    const row = this.db
      .prepare(`SELECT enabled, token, updated_at FROM ${TABLE} WHERE id = ?`)
      .get(LOCAL_ROW_ID) as LanSubRow | undefined
    if (!row) return { enabled: false, token: null, updatedAt: null }
    return {
      enabled:
        row.enabled === 1 && typeof row.token === "string" && row.token !== "",
      token: row.token,
      updatedAt: row.updated_at && row.updated_at > 0 ? row.updated_at : null,
    }
  }

  applyAction(action: UpdateFlClashLanSubscriptionBody["action"]): {
    enabled: boolean
    token: string | null
    updatedAt: number | null
  } {
    const current = this.getState()
    const now = Math.floor(Date.now() / 1000)
    const nextEnabled = action === "disable" ? 0 : 1
    const nextToken =
      action === "rotate"
        ? generateToken()
        : action === "enable"
          ? current.token && TOKEN_PATTERN.test(current.token)
            ? current.token
            : generateToken()
          : current.token
    this.db
      .prepare(
        `INSERT INTO ${TABLE} (id, enabled, token, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           enabled = excluded.enabled,
           token = excluded.token,
           updated_at = excluded.updated_at`
      )
      .run(LOCAL_ROW_ID, nextEnabled, nextToken, now)
    return {
      enabled: nextEnabled === 1 && nextToken !== null,
      token: nextToken,
      updatedAt: now,
    }
  }

  verifyToken(candidate: string): boolean {
    if (!TOKEN_PATTERN.test(candidate)) return false
    const state = this.getState()
    if (!state.enabled || !state.token) return false
    return safeEqualToken(candidate, state.token)
  }
}

let sharedStore: FlClashLanSubscriptionStore | null = null

export const getFlClashLanSubscriptionStore =
  (): FlClashLanSubscriptionStore => {
    sharedStore ??= new FlClashLanSubscriptionStore()
    return sharedStore
  }

const extractProxyConfigFields = (
  doc: Record<string, unknown>
): {
  allowLan: boolean | null
  proxyPort: number | null
  proxyType: "socks5" | "http" | null
} => {
  const allowLan =
    typeof doc["allow-lan"] === "boolean" ? doc["allow-lan"] : null
  const positiveInt = (value: unknown): number | null =>
    typeof value === "number" && Number.isInteger(value) && value > 0
      ? value
      : null
  const mixedPort = positiveInt(doc["mixed-port"])
  if (mixedPort !== null) {
    return { allowLan, proxyPort: mixedPort, proxyType: "socks5" }
  }
  const socksPort = positiveInt(doc["socks-port"])
  if (socksPort !== null) {
    return { allowLan, proxyPort: socksPort, proxyType: "socks5" }
  }
  const httpPort = positiveInt(doc.port)
  if (httpPort !== null) {
    return { allowLan, proxyPort: httpPort, proxyType: "http" }
  }
  return { allowLan, proxyPort: null, proxyType: null }
}

export const readLanProxyEndpoint = async (
  explicitDataDir?: string
): Promise<{
  allowLan: boolean | null
  proxyPort: number | null
  proxyType: "socks5" | "http" | null
}> => {
  if (!explicitDataDir) {
    try {
      const { value } = await requestControllerRead("configs")
      if (isRecord(value)) {
        return extractProxyConfigFields(value)
      }
    } catch {
      // 控制器暂不可达时回退解析运行时 config.yaml
    }
  }
  const dataDir = explicitDataDir ?? resolveEffectiveFlClashSettings().dataDir
  if (!dataDir) {
    return { allowLan: null, proxyPort: null, proxyType: null }
  }
  let raw: string
  try {
    raw = await readFile(path.join(dataDir, "config.yaml"), "utf8")
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
      return { allowLan: null, proxyPort: null, proxyType: null }
    }
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(`读取 FlClash 局域网代理配置失败：${detail}`, {
      tag: "flclash",
    })
    throw error
  }
  return extractProxyConfigFields(parseYamlRecord(raw))
}

export const buildSubscriptionPath = (token: string | null): string | null =>
  token ? ApiPath.flclashLanSubYaml.replace(":file", `${token}.yaml`) : null

export const defaultNodeLabel = (hostname = os.hostname()): string => {
  const clean = hostname.replace(/\.local$/i, "").trim() || "Router"
  return `🏠 ${clean} 统一出口`
}

export const renderLanSubscriptionYaml = (options: {
  serverHost: string
  port: number
  proxyType: "socks5" | "http"
  nodeName: string
}): string => {
  const udpLine = options.proxyType === "socks5" ? "\n    udp: true" : ""
  return [
    "# 由 HostDeck 生成：局域网统一出口配置（规则与出口节点均由该主机实时调度）",
    "mixed-port: 7890",
    "allow-lan: false",
    "mode: rule",
    "dns:",
    "  enable: true",
    "  enhanced-mode: fake-ip",
    "  nameserver:",
    '    - "223.5.5.5"',
    '    - "119.29.29.29"',
    "proxies:",
    `  - name: ${JSON.stringify(options.nodeName)}`,
    `    type: ${options.proxyType}`,
    `    server: ${JSON.stringify(options.serverHost)}`,
    `    port: ${options.port}${udpLine}`,
    "proxy-groups:",
    '  - name: "统一出口"',
    "    type: select",
    "    proxies:",
    `      - ${JSON.stringify(options.nodeName)}`,
    "      - DIRECT",
    "rules:",
    '  - "IP-CIDR,192.168.0.0/16,DIRECT,no-resolve"',
    '  - "IP-CIDR,10.0.0.0/8,DIRECT,no-resolve"',
    '  - "IP-CIDR,172.16.0.0/12,DIRECT,no-resolve"',
    '  - "IP-CIDR,127.0.0.0/8,DIRECT,no-resolve"',
    '  - "MATCH,统一出口"',
    "",
  ].join("\n")
}

const parseRequestHostname = (
  hostHeader: string | undefined
): string | null => {
  const raw = (hostHeader ?? "").trim()
  if (!raw) return null
  try {
    const url = new URL(`http://${raw}`)
    const hostname = url.hostname.replace(/^\[|\]$/g, "")
    const checked = validateHostAddress(hostname)
    return checked.ok ? checked.value : null
  } catch {
    return null
  }
}

const isLoopbackHost = (host: string): boolean => {
  const lower = host.toLowerCase()
  return (
    lower === "localhost" ||
    lower === "127.0.0.1" ||
    lower === "::1" ||
    lower.startsWith("127.")
  )
}

export const resolveLanServerHost = async (
  hostHeader: string | undefined
): Promise<string> => {
  const fromHeader = parseRequestHostname(hostHeader)
  if (fromHeader && !isLoopbackHost(fromHeader)) return fromHeader
  const interfaces = await resolveLocalLanInterfaces()
  return interfaces[0]?.address ?? fromHeader ?? "127.0.0.1"
}

export const getFlClashLanSubscriptionStatus = async (options?: {
  hostHeader?: string
  store?: FlClashLanSubscriptionStore
  dataDir?: string
}): Promise<FlClashLanSubscription> => {
  const store = options?.store ?? getFlClashLanSubscriptionStore()
  const state = store.getState()
  const endpoint = await readLanProxyEndpoint(options?.dataDir)
  const serverHost = await resolveLanServerHost(options?.hostHeader)
  const nodeName = defaultNodeLabel()
  const sampleYaml = renderLanSubscriptionYaml({
    serverHost,
    port: endpoint.proxyPort ?? 7897,
    proxyType: endpoint.proxyType ?? "socks5",
    nodeName,
  })
  return {
    enabled: state.enabled,
    subscriptionPath: state.enabled ? buildSubscriptionPath(state.token) : null,
    allowLan: endpoint.allowLan,
    proxyPort: endpoint.proxyPort,
    proxyType: endpoint.proxyType,
    nodeName,
    sampleYaml,
    updatedAt: state.updatedAt,
  }
}

export const updateFlClashLanSubscription = async (
  action: UpdateFlClashLanSubscriptionBody["action"],
  options?: {
    hostHeader?: string
    store?: FlClashLanSubscriptionStore
    dataDir?: string
  }
): Promise<FlClashLanSubscription> => {
  const endpoint = await readLanProxyEndpoint(options?.dataDir)
  if (action !== "disable" && endpoint.allowLan !== true) {
    throw new PublicOperationError(
      409,
      "当前主机 Mihomo 未开启 allow-lan，无法开启局域网统一出口订阅"
    )
  }
  if (action !== "disable" && endpoint.proxyPort === null) {
    throw new PublicOperationError(
      409,
      "当前主机未配置 mixed-port / socks-port / port 监听端口"
    )
  }
  const store = options?.store ?? getFlClashLanSubscriptionStore()
  store.applyAction(action)
  return getFlClashLanSubscriptionStatus(options)
}

export const serveFlClashLanSubscriptionYaml = async (
  fileParam: string,
  options?: {
    hostHeader?: string
    store?: FlClashLanSubscriptionStore
    dataDir?: string
  }
): Promise<{ yaml: string; filename: string }> => {
  if (!fileParam.endsWith(".yaml")) {
    throw new PublicOperationError(404, "订阅不存在或已关闭")
  }
  const token = fileParam.slice(0, -".yaml".length)
  const store = options?.store ?? getFlClashLanSubscriptionStore()
  if (!store.verifyToken(token)) {
    throw new PublicOperationError(404, "订阅不存在或已关闭")
  }
  const endpoint = await readLanProxyEndpoint(options?.dataDir)
  if (
    endpoint.allowLan !== true ||
    endpoint.proxyPort === null ||
    !endpoint.proxyType
  ) {
    throw new PublicOperationError(
      409,
      "当前主机未开启 allow-lan 或代理端口不可用"
    )
  }
  const serverHost = await resolveLanServerHost(options?.hostHeader)
  const safeHostName =
    os
      .hostname()
      .replace(/[^A-Za-z0-9_-]+/g, "-")
      .replace(/^-|-$/g, "") || "router"
  return {
    yaml: renderLanSubscriptionYaml({
      serverHost,
      port: endpoint.proxyPort,
      proxyType: endpoint.proxyType,
      nodeName: defaultNodeLabel(),
    }),
    filename: `hostdeck-${safeHostName}.yaml`,
  }
}
