import { execFileSync, spawn } from "node:child_process"
import { createHash } from "node:crypto"
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import { isIPv4 } from "node:net"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { logduck } from "@server/common/logduck/client"
import { PublicOperationError } from "@server/common/public-error"
import type { HostStore } from "@server/hosts/store"
import type {
  UpdateUrlcapConfigBody,
  UrlcapCertFormat,
  UrlcapConfig,
  UrlcapDownloadedFile,
  UrlcapDownloadUrlBody,
  UrlcapExportFormat,
  UrlcapNeighbor,
  UrlcapStatsQuery,
  UrlcapStatsResponse,
  UrlcapStatus,
  UrlcapUrlDetail,
  UrlcapUrlItem,
  UrlcapUrlsQuery,
  UrlcapUrlsResponse,
} from "@shared/api-contract"

const DEFAULT_BASE_DIR = path.join(os.homedir(), "urlcap")
const MIHOMO_PROXY_URL = "http://127.0.0.1:7897"
const CMD_TIMEOUT_MS = 8_000
const DOWNLOAD_TIMEOUT_SEC = 60

type RawRule = {
  id?: string
  name?: string
  enabled?: boolean
  url_regex?: string
  content_type_regex?: string
}

type RawConfig = {
  clients?: string[]
  ports?: number[]
  ignore_hosts?: string[]
  exclude_extensions?: string[]
  retention_days?: number
  auto_download_rules?: RawRule[]
  block_quic?: boolean
  download_dir?: string
  max_download_mb?: number
}

const EXTRA_COLUMNS: ReadonlyArray<readonly [string, string]> = [
  ["title", "TEXT"],
  ["meta_json", "TEXT"],
  ["media_kind", "TEXT"],
  ["req_headers_json", "TEXT"],
  ["resp_headers_json", "TEXT"],
  ["http_version", "TEXT"],
  ["page_url", "TEXT"],
  ["page_title", "TEXT"],
]

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS urls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts REAL NOT NULL,
  client_ip TEXT NOT NULL,
  method TEXT NOT NULL,
  scheme TEXT NOT NULL,
  host TEXT NOT NULL,
  port INTEGER NOT NULL,
  path TEXT NOT NULL,
  url TEXT NOT NULL,
  status INTEGER,
  content_type TEXT,
  content_length INTEGER,
  duration_ms INTEGER,
  referer TEXT,
  user_agent TEXT,
  rule_id TEXT,
  downloaded_file TEXT,
  title TEXT,
  meta_json TEXT,
  media_kind TEXT,
  req_headers_json TEXT,
  resp_headers_json TEXT,
  http_version TEXT,
  page_url TEXT,
  page_title TEXT
);
CREATE INDEX IF NOT EXISTS idx_urls_ts ON urls(ts DESC);
CREATE INDEX IF NOT EXISTS idx_urls_host ON urls(host);
CREATE INDEX IF NOT EXISTS idx_urls_client ON urls(client_ip);
CREATE INDEX IF NOT EXISTS idx_urls_ctype ON urls(content_type);
`

const safeParseRecord = (raw: unknown): Record<string, unknown> | null => {
  if (typeof raw !== "string" || !raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("JSON 值不是对象")
    }
    return parsed as Record<string, unknown>
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.error(`解析 urlcap 记录 JSON 字段失败：${detail}`, {
      tag: "urlcap",
    })
    throw new Error(`解析 urlcap 记录 JSON 字段失败：${detail}`, {
      cause: error,
    })
  }
}

const safeParseHeaders = (raw: unknown): Record<string, string> => {
  const obj = safeParseRecord(raw)
  if (!obj) return {}
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === "string") out[k] = v
  }
  return out
}

const mapUrlRow = (r: Record<string, unknown>): UrlcapUrlItem => {
  const reqHeaders = safeParseHeaders(r.req_headers_json)
  return {
    id: Number(r.id),
    ts: Number(r.ts),
    clientIp: String(r.client_ip ?? ""),
    method: String(r.method ?? ""),
    scheme: String(r.scheme ?? ""),
    host: String(r.host ?? ""),
    port: Number(r.port ?? 0),
    path: String(r.path ?? ""),
    url: String(r.url ?? ""),
    status:
      r.status === null || r.status === undefined ? null : Number(r.status),
    contentType: String(r.content_type ?? ""),
    contentLength: Number(r.content_length ?? 0),
    durationMs: Number(r.duration_ms ?? 0),
    hits: Number(r.hits ?? 1),
    ruleId: r.rule_id ? String(r.rule_id) : null,
    downloadedFile: r.downloaded_file ? String(r.downloaded_file) : null,
    title: r.title ? String(r.title) : null,
    mediaKind: r.media_kind ? String(r.media_kind) : null,
    meta: safeParseRecord(r.meta_json),
    hasAuth: Boolean(reqHeaders.authorization),
    hasCookie: Boolean(reqHeaders.cookie),
    httpVersion: r.http_version ? String(r.http_version) : null,
    pageUrl: r.page_url ? String(r.page_url) : null,
    pageTitle: r.page_title ? String(r.page_title) : null,
  }
}

const escapeCurlConfigValue = (val: string): string =>
  val
    .replaceAll("\r", " ")
    .replaceAll("\n", " ")
    .replaceAll("\\", "\\\\")
    .replaceAll('"', '\\"')

const FORWARDED_AUTH_HEADERS = [
  "cookie",
  "authorization",
  "origin",
  "referer",
  "user-agent",
  "accept",
  "accept-language",
  "x-requested-with",
] as const

const runCurlWithStdinConfig = (
  args: string[],
  configText: string,
  timeoutMs: number
): Promise<{ stdout: string; stderr: string }> =>
  new Promise((resolve, reject) => {
    const child = spawn("curl", args, {
      stdio: ["pipe", "pipe", "pipe"],
    })
    let stdout = ""
    let stderr = ""
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      child.kill("SIGKILL")
      reject(new Error("curl 下载超时"))
    }, timeoutMs)
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8")
    })
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8")
    })
    child.on("error", (err) => {
      clearTimeout(timer)
      if (!settled) {
        settled = true
        reject(err)
      }
    })
    child.on("close", (code) => {
      clearTimeout(timer)
      if (settled) return
      settled = true
      if (code === 0) {
        resolve({ stdout, stderr })
      } else {
        reject(
          new Error(stderr.trim() || `curl 退出码 ${String(code ?? "unknown")}`)
        )
      }
    })
    child.stdin.write(configText, "utf8")
    child.stdin.end()
  })

const EXT_BY_MIME: Record<string, string> = {
  "application/json": ".json",
  "text/html": ".html",
  "text/plain": ".txt",
  "application/pdf": ".pdf",
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "video/mp4": ".mp4",
  "audio/mpeg": ".mp3",
  "application/zip": ".zip",
}

const MIME_BY_EXT: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".pdf": "application/pdf",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".mp4": "video/mp4",
  ".mp3": "audio/mpeg",
  ".zip": "application/zip",
}

const CERT_FILE_MAP: Record<
  UrlcapCertFormat,
  { file: string; contentType: string }
> = {
  cer: {
    file: "mitmproxy-ca-cert.cer",
    contentType: "application/x-x509-ca-cert",
  },
  pem: {
    file: "mitmproxy-ca-cert.pem",
    contentType: "application/x-x509-ca-cert",
  },
  p12: { file: "mitmproxy-ca-cert.p12", contentType: "application/x-pkcs12" },
}

export const resolveUrlcapBaseDir = (override?: string): string =>
  path.resolve(override || process.env.URLCAP_DIR?.trim() || DEFAULT_BASE_DIR)

const fromRawConfig = (raw: RawConfig, baseDir: string): UrlcapConfig => ({
  clients: Array.isArray(raw.clients) ? raw.clients.map(String) : [],
  ports:
    Array.isArray(raw.ports) && raw.ports.length > 0
      ? raw.ports.map(Number)
      : [80, 443, 8080, 8443],
  ignoreHosts: Array.isArray(raw.ignore_hosts)
    ? raw.ignore_hosts.map(String)
    : [],
  excludeExtensions: Array.isArray(raw.exclude_extensions)
    ? raw.exclude_extensions.map(String)
    : [],
  retentionDays: Math.min(365, Math.max(1, Number(raw.retention_days ?? 14))),
  autoDownloadRules: Array.isArray(raw.auto_download_rules)
    ? raw.auto_download_rules.map((r, i) => ({
        id: String(r.id || `rule-${i + 1}`),
        name: String(r.name || ""),
        enabled: r.enabled !== false,
        urlRegex: String(r.url_regex || ""),
        contentTypeRegex: String(r.content_type_regex || ""),
      }))
    : [],
  blockQuic: raw.block_quic !== false,
  downloadDir: String(raw.download_dir || path.join(baseDir, "downloads")),
  maxDownloadMb: Math.min(
    2048,
    Math.max(1, Number(raw.max_download_mb ?? 200))
  ),
})

const toRawConfig = (cfg: UrlcapConfig): RawConfig => ({
  clients: cfg.clients,
  ports: cfg.ports,
  ignore_hosts: cfg.ignoreHosts,
  exclude_extensions: cfg.excludeExtensions,
  retention_days: cfg.retentionDays,
  auto_download_rules: cfg.autoDownloadRules.map((r) => ({
    id: r.id,
    name: r.name,
    enabled: r.enabled,
    url_regex: r.urlRegex,
    content_type_regex: r.contentTypeRegex,
  })),
  block_quic: cfg.blockQuic,
  download_dir: cfg.downloadDir,
  max_download_mb: cfg.maxDownloadMb,
})

const safeFilename = (rawUrl: string, contentType: string): string => {
  let pathname = "/"
  try {
    pathname = new URL(rawUrl).pathname
  } catch {
    pathname = "/"
  }
  const rawBase = path.basename(decodeURIComponent(pathname)) || "index"
  let name = rawBase
    .replace(/[^A-Za-z0-9._\-\u4e00-\u9fff]+/g, "_")
    .replace(/^[._]+|[._]+$/g, "")
  if (!name) name = "file"
  if (name.length > 100) {
    const ext = path.extname(name)
    if (ext && ext.length <= 10) {
      name = `${name.slice(0, 85)}${ext}`
    } else {
      name = name.slice(0, 100)
    }
  }
  const digest = createHash("sha1").update(rawUrl).digest("hex").slice(0, 8)
  if (!name.includes(".") && contentType) {
    const ct = contentType.split(";")[0]?.trim().toLowerCase() ?? ""
    name += EXT_BY_MIME[ct] ?? ""
  }
  return `${digest}_${name}`
}

const isContainedPath = (rootDir: string, candidate: string): boolean => {
  const rel = path.relative(rootDir, candidate)
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel)
}

const collectFiles = (
  rootDir: string,
  currentDir: string,
  out: UrlcapDownloadedFile[]
): void => {
  if (!existsSync(currentDir)) return
  for (const entry of readdirSync(currentDir, { withFileTypes: true })) {
    const full = path.join(currentDir, entry.name)
    if (entry.isDirectory()) {
      collectFiles(rootDir, full, out)
    } else if (entry.isFile() && !entry.name.endsWith(".part")) {
      const st = statSync(full)
      const rel = path.relative(rootDir, full).split(path.sep).join("/")
      out.push({
        path: rel,
        name: entry.name,
        size: st.size,
        mtime: st.mtimeMs / 1000,
      })
    }
  }
}

const runQuick = (cmd: string, args: string[]): string => {
  try {
    return execFileSync(cmd, args, {
      encoding: "utf8",
      timeout: CMD_TIMEOUT_MS,
      stdio: ["ignore", "pipe", "pipe"],
    }).trim()
  } catch (error) {
    if (error && typeof error === "object" && "stdout" in error) {
      const out = String((error as { stdout?: unknown }).stdout ?? "").trim()
      if (out) return out
    }
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(
      `urlcap 执行系统探测失败（${cmd} ${args.join(" ")}）：${detail}`,
      {
        tag: "urlcap",
      }
    )
    return ""
  }
}

const formatLocalHour = (unixSec: number): string => {
  const d = new Date(unixSec * 1000)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:00`
}

const csvCell = (val: unknown): string => {
  const s = String(val ?? "")
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}

const buildFilterSql = (
  query: UrlcapUrlsQuery
): { where: string; args: Array<string | number> } => {
  const clauses: string[] = []
  const args: Array<string | number> = []

  const q = query.q?.trim()
  if (q) {
    clauses.push(
      "(url LIKE ? OR host LIKE ? OR path LIKE ? OR COALESCE(title,'') LIKE ? OR COALESCE(page_title,'') LIKE ? OR COALESCE(meta_json,'') LIKE ?)"
    )
    const like = `%${q}%`
    args.push(like, like, like, like, like, like)
  }

  const host = query.host?.trim()
  if (host) {
    clauses.push("host LIKE ?")
    args.push(`%${host}%`)
  }

  const clientIp = query.clientIp?.trim()
  if (clientIp) {
    clauses.push("client_ip = ?")
    args.push(clientIp)
  }

  const method = query.method?.trim().toUpperCase()
  if (method) {
    clauses.push("method = ?")
    args.push(method)
  }

  const status = query.status?.trim()
  if (status) {
    if (/^[1-5]xx$/i.test(status)) {
      const base = Number(status[0]) * 100
      clauses.push("(status >= ? AND status < ?)")
      args.push(base, base + 100)
    } else if (/^\d{3}$/.test(status)) {
      clauses.push("status = ?")
      args.push(Number(status))
    }
  }

  const ctype = query.contentType?.trim()
  if (ctype) {
    clauses.push("content_type LIKE ?")
    args.push(`%${ctype}%`)
  }

  const mediaKind = query.mediaKind?.trim()
  if (mediaKind && mediaKind !== "all") {
    if (mediaKind === "media") {
      clauses.push("media_kind IN ('video', 'hls', 'audio', 'image')")
    } else {
      clauses.push("media_kind = ?")
      args.push(mediaKind)
    }
  }

  const hours = Number(query.hours ?? "")
  if (Number.isFinite(hours) && hours > 0) {
    clauses.push("ts >= ?")
    args.push(Date.now() / 1000 - hours * 3600)
  }

  return {
    where: clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "",
    args,
  }
}

type MihomoClientInfo = {
  activeConnections: number
  topHosts: string[]
}

const compareIpv4 = (a: string, b: string): number => {
  const ap = a.split(".").map(Number)
  const bp = b.split(".").map(Number)
  for (let i = 0; i < 4; i += 1) {
    if ((ap[i] ?? 0) !== (bp[i] ?? 0)) return (ap[i] ?? 0) - (bp[i] ?? 0)
  }
  return 0
}

const readMihomoController = (): { url: string; secret: string } => {
  const cfgFile = path.join(os.homedir(), ".config", "mihomo", "config.yaml")
  let secret = ""
  let port = "9090"
  if (existsSync(cfgFile)) {
    const content = readFileSync(cfgFile, "utf8")
    const secMatch = /^secret:\s*['"]?([^\s'"]+)['"]?/m.exec(content)
    if (secMatch?.[1]) secret = secMatch[1]
    const ctlMatch = /^external-controller:\s*['"]?[^:'"\s]+:(\d+)/m.exec(
      content
    )
    if (ctlMatch?.[1]) port = ctlMatch[1]
  }
  return { url: `http://127.0.0.1:${port}`, secret }
}

const fetchMihomoConnectionsByIp = async (): Promise<
  Map<string, MihomoClientInfo>
> => {
  const map = new Map<string, MihomoClientInfo>()
  const { url, secret } = readMihomoController()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 1500)
  try {
    const res = await fetch(`${url}/connections`, {
      headers: secret ? { Authorization: `Bearer ${secret}` } : {},
      signal: controller.signal,
    })
    if (!res.ok) return map
    const json = (await res.json()) as {
      connections?: Array<{
        metadata?: {
          sourceIP?: string
          host?: string
          destinationIP?: string
        }
      }>
    }
    const hostsByIp = new Map<string, Map<string, number>>()
    for (const conn of json.connections ?? []) {
      const ip = conn.metadata?.sourceIP ?? ""
      if (!ip.startsWith("192.168.")) continue
      const host = conn.metadata?.host || conn.metadata?.destinationIP || ""
      let counts = hostsByIp.get(ip)
      if (!counts) {
        counts = new Map<string, number>()
        hostsByIp.set(ip, counts)
      }
      if (host) counts.set(host, (counts.get(host) ?? 0) + 1)
      const prev = map.get(ip) ?? { activeConnections: 0, topHosts: [] }
      prev.activeConnections += 1
      map.set(ip, prev)
    }
    for (const [ip, counts] of hostsByIp.entries()) {
      const info = map.get(ip)
      if (!info) continue
      info.topHosts = [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([h]) => h)
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(`读取 Mihomo 实时连接信息失败：${detail}`, { tag: "urlcap" })
  } finally {
    clearTimeout(timer)
  }
  return map
}

export type UrlcapServiceDeps = {
  baseDir?: string
  applyNftFn?: () => Promise<string>
  proxyUrl?: string
  hostStore?: HostStore
  mihomoConnectionsFn?: () => Promise<Map<string, MihomoClientInfo>>
}

export const createUrlcapService = (deps: UrlcapServiceDeps = {}) => {
  const baseDir = resolveUrlcapBaseDir(deps.baseDir)
  const configPath = path.join(baseDir, "config.json")
  const dbPath = path.join(baseDir, "data", "urls.db")
  const certDir = path.join(baseDir, "certs")
  const applyNftScript = path.join(baseDir, "apply_nft.sh")
  const proxyUrl = deps.proxyUrl ?? MIHOMO_PROXY_URL

  const getCapturedCounts = (): Map<string, number> => {
    const map = new Map<string, number>()
    if (!existsSync(dbPath)) return map
    const db = openDb()
    try {
      const rows = db
        .prepare(
          "SELECT client_ip, COUNT(*) AS cnt FROM urls GROUP BY client_ip"
        )
        .all() as Array<{ client_ip: string; cnt: number }>
      for (const r of rows) {
        if (r.client_ip) map.set(r.client_ip, Number(r.cnt))
      }
    } finally {
      db.close()
    }
    return map
  }

  const listHosts = async (): Promise<UrlcapNeighbor[]> => {
    const enabledSet = new Set<string>(
      existsSync(configPath) ? getConfig().clients : []
    )
    const mihomoMap = await (
      deps.mihomoConnectionsFn ?? fetchMihomoConnectionsByIp
    )()
    const capturedMap = getCapturedCounts()
    const byIp = new Map<string, UrlcapNeighbor>()

    const ensure = (
      ip: string,
      name = "",
      fromHosts = false
    ): UrlcapNeighbor => {
      let item = byIp.get(ip)
      if (!item) {
        item = {
          ip,
          name,
          online: false,
          routingViaRouter: false,
          activeConnections: 0,
          topHosts: [],
          capturedCount: capturedMap.get(ip) ?? 0,
          enabled: enabledSet.has(ip),
          fromHosts,
        }
        byIp.set(ip, item)
      } else if (name && !item.name) {
        item.name = name
      }
      if (fromHosts) item.fromHosts = true
      return item
    }

    for (const remote of deps.hostStore?.listRemoteHosts() ?? []) {
      if (
        !remote.enabled ||
        !isIPv4(remote.host) ||
        !remote.host.startsWith("192.168.")
      ) {
        continue
      }
      ensure(remote.host, remote.name, true)
    }

    for (const ip of enabledSet) {
      ensure(ip)
    }

    for (const [ip, info] of mihomoMap.entries()) {
      const item = byIp.get(ip)
      if (!item) continue
      item.routingViaRouter = info.activeConnections > 0
      item.activeConnections = info.activeConnections
      item.topHosts = info.topHosts
      item.online = true
    }

    const list = [...byIp.values()]
    list.sort((a, b) => {
      if (a.enabled !== b.enabled) return a.enabled ? -1 : 1
      if (a.routingViaRouter !== b.routingViaRouter) {
        return a.routingViaRouter ? -1 : 1
      }
      if (a.activeConnections !== b.activeConnections) {
        return b.activeConnections - a.activeConnections
      }
      return compareIpv4(a.ip, b.ip)
    })
    return list
  }

  const openDb = (): DatabaseSync => {
    mkdirSync(path.dirname(dbPath), { recursive: true })
    const db = new DatabaseSync(dbPath)
    db.exec("PRAGMA journal_mode=WAL;")
    db.exec("PRAGMA busy_timeout=5000;")
    db.exec(SCHEMA_SQL)
    const existing = new Set(
      (
        db.prepare("PRAGMA table_info(urls)").all() as Array<{ name: string }>
      ).map((row) => row.name)
    )
    for (const [col, colType] of EXTRA_COLUMNS) {
      if (!existing.has(col)) {
        db.exec(`ALTER TABLE urls ADD COLUMN ${col} ${colType}`)
      }
    }
    db.exec(
      "CREATE INDEX IF NOT EXISTS idx_urls_media_kind ON urls(media_kind)"
    )
    return db
  }

  const getConfig = (): UrlcapConfig => {
    if (!existsSync(configPath)) {
      throw new PublicOperationError(
        404,
        `未找到 urlcap 配置文件（${configPath}）`
      )
    }
    const raw = JSON.parse(readFileSync(configPath, "utf8")) as RawConfig
    return fromRawConfig(raw, baseDir)
  }

  const getDownloadDir = (cfg?: UrlcapConfig): string => {
    const resolved = path.resolve(
      (cfg ?? (existsSync(configPath) ? getConfig() : null))?.downloadDir ||
        path.join(baseDir, "downloads")
    )
    mkdirSync(resolved, { recursive: true })
    return resolved
  }

  const applyNft = async (): Promise<string> => {
    if (deps.applyNftFn) return deps.applyNftFn()
    try {
      const out = execFileSync("sudo", ["-n", applyNftScript], {
        encoding: "utf8",
        timeout: CMD_TIMEOUT_MS,
      })
      return out.trim()
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      throw new PublicOperationError(
        500,
        `配置已保存，但应用 nftables 失败：${msg}`
      )
    }
  }

  const updateConfig = async (
    patch: UpdateUrlcapConfigBody
  ): Promise<{ config: UrlcapConfig; nftResult: string }> => {
    const next: UrlcapConfig = { ...getConfig() }

    if (patch.clients !== undefined) {
      const cleaned: string[] = []
      for (const raw of patch.clients) {
        const ip = raw.trim()
        if (!ip) continue
        if (!isIPv4(ip)) {
          throw new PublicOperationError(400, `无效的 IPv4 地址：${ip}`)
        }
        cleaned.push(ip)
      }
      next.clients = [...new Set(cleaned)].sort()
    }

    if (patch.ports !== undefined) {
      const ports = [...new Set(patch.ports)].sort((a, b) => a - b)
      if (ports.length === 0) {
        throw new PublicOperationError(400, "拦截端口列表不能为空")
      }
      next.ports = ports
    }

    if (patch.ignoreHosts !== undefined) {
      const cleaned: string[] = []
      for (const raw of patch.ignoreHosts) {
        const pat = raw.trim()
        if (!pat) continue
        try {
          new RegExp(pat)
        } catch (error) {
          throw new PublicOperationError(
            400,
            `无效的忽略域名正则 "${pat}"：${error instanceof Error ? error.message : String(error)}`
          )
        }
        cleaned.push(pat)
      }
      next.ignoreHosts = cleaned
    }

    if (patch.excludeExtensions !== undefined) {
      next.excludeExtensions = patch.excludeExtensions
        .map((x) => x.trim().toLowerCase().replace(/^\./, ""))
        .filter(Boolean)
    }

    if (patch.autoDownloadRules !== undefined) {
      for (const r of patch.autoDownloadRules) {
        if (r.urlRegex.trim()) {
          try {
            new RegExp(r.urlRegex.trim())
          } catch (error) {
            throw new PublicOperationError(
              400,
              `规则 "${r.name || r.id}" 的 URL 正则无效：${error instanceof Error ? error.message : String(error)}`
            )
          }
        }
        if (r.contentTypeRegex.trim()) {
          try {
            new RegExp(r.contentTypeRegex.trim())
          } catch (error) {
            throw new PublicOperationError(
              400,
              `规则 "${r.name || r.id}" 的 Content-Type 正则无效：${error instanceof Error ? error.message : String(error)}`
            )
          }
        }
      }
      next.autoDownloadRules = patch.autoDownloadRules
    }

    if (patch.blockQuic !== undefined) next.blockQuic = patch.blockQuic
    if (patch.retentionDays !== undefined) {
      next.retentionDays = patch.retentionDays
    }
    if (patch.maxDownloadMb !== undefined) {
      next.maxDownloadMb = patch.maxDownloadMb
    }

    const tmpPath = `${configPath}.tmp`
    writeFileSync(
      tmpPath,
      `${JSON.stringify(toRawConfig(next), null, 2)}\n`,
      "utf8"
    )
    renameSync(tmpPath, configPath)
    const nftResult = await applyNft()
    return { config: next, nftResult }
  }

  const getStatus = async (): Promise<UrlcapStatus> => {
    const isLinux = process.platform === "linux"
    const mitmService = isLinux
      ? runQuick("systemctl", ["is-active", "urlcap-mitm"])
      : "unknown"
    const nftTable = isLinux
      ? runQuick("sudo", ["-n", "nft", "list", "table", "inet", "urlcap"])
      : ""
    const pemPath = path.join(certDir, "mitmproxy-ca-cert.pem")
    const certExists = existsSync(pemPath)
    const certDetails = certExists
      ? runQuick("openssl", [
          "x509",
          "-in",
          pemPath,
          "-noout",
          "-dates",
          "-fingerprint",
          "-sha256",
        ]) || null
      : null
    const dbSize = existsSync(dbPath) ? statSync(dbPath).size : 0
    const dlDir = getDownloadDir()
    const files: UrlcapDownloadedFile[] = []
    collectFiles(dlDir, dlDir, files)
    const downloadSize = files.reduce((acc, f) => acc + f.size, 0)
    return {
      mitmService: mitmService || "unknown",
      nftTable,
      certExists,
      certDetails,
      dbSize,
      downloadCount: files.length,
      downloadSize,
      neighbors: await listHosts(),
    }
  }

  const listUrls = (query: UrlcapUrlsQuery): UrlcapUrlsResponse => {
    const db = openDb()
    try {
      const { where, args } = buildFilterSql(query)
      const limit = Math.min(
        500,
        Math.max(1, Number(query.limit ?? 100) || 100)
      )
      const offset = Math.max(0, Number(query.offset ?? 0) || 0)
      const dedupe = query.dedupe === "1"

      const countSql = dedupe
        ? `SELECT COUNT(DISTINCT url) AS cnt FROM urls ${where}`
        : `SELECT COUNT(*) AS cnt FROM urls ${where}`
      const totalRow = db.prepare(countSql).get(...args) as { cnt: number }

      const listSql = dedupe
        ? `
          SELECT MAX(id) AS id, MAX(ts) AS ts, client_ip, method, scheme,
                 host, port, path, url, status, content_type,
                 MAX(content_length) AS content_length,
                 MAX(duration_ms) AS duration_ms,
                 COUNT(*) AS hits,
                 MAX(rule_id) AS rule_id,
                 MAX(downloaded_file) AS downloaded_file,
                 MAX(title) AS title,
                 MAX(media_kind) AS media_kind,
                 MAX(meta_json) AS meta_json,
                 MAX(req_headers_json) AS req_headers_json,
                 MAX(http_version) AS http_version,
                 MAX(page_url) AS page_url,
                 MAX(page_title) AS page_title
          FROM urls ${where}
          GROUP BY url
          ORDER BY ts DESC
          LIMIT ? OFFSET ?
        `
        : `
          SELECT id, ts, client_ip, method, scheme, host, port, path, url,
                 status, content_type, content_length, duration_ms,
                 1 AS hits, rule_id, downloaded_file, title, media_kind,
                 meta_json, req_headers_json, http_version, page_url, page_title
          FROM urls ${where}
          ORDER BY id DESC
          LIMIT ? OFFSET ?
        `
      const rows = db.prepare(listSql).all(...args, limit, offset) as Array<
        Record<string, unknown>
      >

      const items: UrlcapUrlItem[] = rows.map(mapUrlRow)

      return { total: Number(totalRow.cnt), items, limit, offset }
    } finally {
      db.close()
    }
  }

  const getUrlDetail = (id: number): UrlcapUrlDetail => {
    const db = openDb()
    try {
      const row = db.prepare("SELECT * FROM urls WHERE id = ?").get(id) as
        | Record<string, unknown>
        | undefined
      if (!row) {
        throw new PublicOperationError(404, "未找到对应的 URL 记录")
      }
      return {
        ...mapUrlRow({ ...row, hits: 1 }),
        referer: String(row.referer ?? ""),
        userAgent: String(row.user_agent ?? ""),
        reqHeaders: safeParseHeaders(row.req_headers_json),
        respHeaders: safeParseHeaders(row.resp_headers_json),
      }
    } finally {
      db.close()
    }
  }

  const getStats = (query: UrlcapStatsQuery): UrlcapStatsResponse => {
    const db = openDb()
    try {
      const clauses: string[] = []
      const args: Array<string | number> = []
      const hours = Number(query.hours ?? 24)
      if (Number.isFinite(hours) && hours > 0) {
        clauses.push("ts >= ?")
        args.push(Date.now() / 1000 - hours * 3600)
      }
      const clientIp = query.clientIp?.trim()
      if (clientIp) {
        clauses.push("client_ip = ?")
        args.push(clientIp)
      }
      const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : ""

      const summaryRow = db
        .prepare(
          `SELECT COUNT(*) AS total,
                  COUNT(DISTINCT url) AS unique_urls,
                  COUNT(DISTINCT host) AS unique_hosts,
                  COALESCE(SUM(content_length), 0) AS total_bytes,
                  COUNT(downloaded_file) AS auto_downloaded
           FROM urls ${where}`
        )
        .get(...args) as Record<string, number>

      const topHosts = (
        db
          .prepare(
            `SELECT host, COUNT(*) AS cnt, COALESCE(SUM(content_length), 0) AS bytes
             FROM urls ${where}
             GROUP BY host ORDER BY cnt DESC LIMIT 20`
          )
          .all(...args) as Array<Record<string, unknown>>
      ).map((r) => ({
        host: String(r.host),
        cnt: Number(r.cnt),
        bytes: Number(r.bytes),
      }))

      const topTypes = (
        db
          .prepare(
            `SELECT COALESCE(NULLIF(content_type, ''), '(unknown)') AS content_type,
                    COUNT(*) AS cnt, COALESCE(SUM(content_length), 0) AS bytes
             FROM urls ${where}
             GROUP BY 1 ORDER BY cnt DESC LIMIT 15`
          )
          .all(...args) as Array<Record<string, unknown>>
      ).map((r) => ({
        contentType: String(r.content_type),
        cnt: Number(r.cnt),
        bytes: Number(r.bytes),
      }))

      const clients = (
        db
          .prepare(
            `SELECT client_ip, COUNT(*) AS cnt, MAX(ts) AS last_ts
             FROM urls ${where}
             GROUP BY client_ip ORDER BY cnt DESC`
          )
          .all(...args) as Array<Record<string, unknown>>
      ).map((r) => ({
        clientIp: String(r.client_ip),
        cnt: Number(r.cnt),
        lastTs: Number(r.last_ts),
      }))

      const hourlyRows = db
        .prepare(`SELECT ts FROM urls ${where} ORDER BY ts ASC`)
        .all(...args) as Array<{ ts: number }>
      const bucketMap = new Map<string, number>()
      for (const row of hourlyRows) {
        const key = formatLocalHour(Number(row.ts))
        bucketMap.set(key, (bucketMap.get(key) ?? 0) + 1)
      }
      const hourly = [...bucketMap.entries()]
        .slice(-48)
        .map(([hour, cnt]) => ({ hour, cnt }))

      return {
        summary: {
          total: Number(summaryRow.total ?? 0),
          uniqueUrls: Number(summaryRow.unique_urls ?? 0),
          uniqueHosts: Number(summaryRow.unique_hosts ?? 0),
          totalBytes: Number(summaryRow.total_bytes ?? 0),
          autoDownloaded: Number(summaryRow.auto_downloaded ?? 0),
        },
        topHosts,
        topTypes,
        clients,
        hourly,
      }
    } finally {
      db.close()
    }
  }

  const clearUrls = (beforeDays?: number): { deleted: number } => {
    const db = openDb()
    try {
      if (beforeDays && beforeDays > 0) {
        const cutoff = Date.now() / 1000 - beforeDays * 86400
        const res = db.prepare("DELETE FROM urls WHERE ts < ?").run(cutoff)
        return { deleted: Number(res.changes) }
      }
      const res = db.prepare("DELETE FROM urls").run()
      return { deleted: Number(res.changes) }
    } finally {
      db.close()
    }
  }

  const downloadUrl = async (
    body: UrlcapDownloadUrlBody
  ): Promise<{ file: string; size: number }> => {
    let targetUrl = (body.url ?? "").trim()
    let referer = ""
    let userAgent = "Mozilla/5.0"
    let savedHeaders: Record<string, string> = {}
    let hintName = ""
    const useAuth = body.useAuthHeaders !== false

    if (body.id) {
      const db = openDb()
      try {
        const row = db
          .prepare(
            "SELECT url, referer, user_agent, req_headers_json, meta_json FROM urls WHERE id = ?"
          )
          .get(body.id) as
          | {
              url: string
              referer?: string
              user_agent?: string
              req_headers_json?: string
              meta_json?: string
            }
          | undefined
        if (!row) {
          throw new PublicOperationError(404, "未找到对应的 URL 记录")
        }
        targetUrl = row.url
        referer = row.referer ?? ""
        if (row.user_agent) userAgent = row.user_agent
        savedHeaders = safeParseHeaders(row.req_headers_json)
        const meta = safeParseRecord(row.meta_json)
        if (meta && typeof meta.filename === "string") {
          hintName = meta.filename
        }
      } finally {
        db.close()
      }
    }

    if (!targetUrl.startsWith("http://") && !targetUrl.startsWith("https://")) {
      throw new PublicOperationError(400, "仅支持 http:// 或 https:// URL")
    }

    const cfg = getConfig()
    const dlDir = getDownloadDir(cfg)
    const maxBytes = cfg.maxDownloadMb * 1024 * 1024
    const day = new Date().toISOString().slice(0, 10)
    const tmpDir = path.join(dlDir, "manual", day)
    mkdirSync(tmpDir, { recursive: true })
    const tmpPart = path.join(
      tmpDir,
      `.tmp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.part`
    )

    const args = [
      "-fSL",
      "--max-time",
      String(DOWNLOAD_TIMEOUT_SEC),
      "--max-filesize",
      String(maxBytes),
      "-x",
      proxyUrl,
      "-o",
      tmpPart,
      "-w",
      "%{content_type}",
      "--config",
      "-",
    ]

    const configLines: string[] = []
    if (useAuth && Object.keys(savedHeaders).length > 0) {
      for (const name of FORWARDED_AUTH_HEADERS) {
        const val = savedHeaders[name]
        if (val) {
          configLines.push(
            `header = "${escapeCurlConfigValue(`${name}: ${val}`)}"`
          )
        }
      }
    } else {
      configLines.push(
        `header = "${escapeCurlConfigValue(`user-agent: ${userAgent}`)}"`
      )
      if (referer) {
        configLines.push(
          `header = "${escapeCurlConfigValue(`referer: ${referer}`)}"`
        )
      }
    }
    configLines.push(`url = "${escapeCurlConfigValue(targetUrl)}"`)

    let contentType = ""
    try {
      const { stdout } = await runCurlWithStdinConfig(
        args,
        `${configLines.join("\n")}\n`,
        (DOWNLOAD_TIMEOUT_SEC + 5) * 1000
      )
      contentType = stdout.trim()
    } catch (error) {
      if (existsSync(tmpPart)) unlinkSync(tmpPart)
      throw new PublicOperationError(
        500,
        `下载失败：${error instanceof Error ? error.message : String(error)}`
      )
    }

    const baseName = safeFilename(targetUrl, contentType || "")
    const resolvedName = hintName
      ? baseName.replace(
          /^([a-f0-9]{8})_.*$/,
          `$1_${hintName.replace(/[^A-Za-z0-9._\-\u4e00-\u9fff]+/g, "_")}`
        )
      : baseName
    const rel = `manual/${day}/${resolvedName}`
    const dest = path.join(dlDir, rel)
    renameSync(tmpPart, dest)
    const size = statSync(dest).size

    if (body.id) {
      const db = openDb()
      try {
        db.prepare("UPDATE urls SET downloaded_file = ? WHERE id = ?").run(
          rel,
          body.id
        )
      } finally {
        db.close()
      }
    }

    return { file: rel, size }
  }

  const listDownloads = (): { items: UrlcapDownloadedFile[] } => {
    const dlDir = getDownloadDir()
    const items: UrlcapDownloadedFile[] = []
    collectFiles(dlDir, dlDir, items)
    items.sort((a, b) => b.mtime - a.mtime)
    return { items }
  }

  const resolveDownloadFile = (
    relPath: string
  ): { fullPath: string; name: string; size: number; contentType: string } => {
    const clean = relPath.replace(/^\/+/, "")
    if (!clean) {
      throw new PublicOperationError(400, "缺少文件路径")
    }
    const dlDir = getDownloadDir()
    const target = path.resolve(dlDir, clean)
    if (!isContainedPath(dlDir, target) || !existsSync(target)) {
      throw new PublicOperationError(404, "文件不存在")
    }
    const st = statSync(target)
    if (!st.isFile()) {
      throw new PublicOperationError(404, "文件不存在")
    }
    const ext = path.extname(target).toLowerCase()
    return {
      fullPath: target,
      name: path.basename(target),
      size: st.size,
      contentType: MIME_BY_EXT[ext] ?? "application/octet-stream",
    }
  }

  const deleteDownload = (relPath: string): { message: string } => {
    const file = resolveDownloadFile(relPath)
    unlinkSync(file.fullPath)
    return { message: `已删除 ${relPath}` }
  }

  const openDownloadStream = (relPath: string) => {
    const file = resolveDownloadFile(relPath)
    return {
      ...file,
      stream: createReadStream(file.fullPath),
    }
  }

  const readCertFile = (format: string) => {
    const key = format.trim().toLowerCase() as UrlcapCertFormat
    const entry = CERT_FILE_MAP[key]
    if (!entry) {
      throw new PublicOperationError(
        400,
        "不支持的证书格式（仅支持 cer/pem/p12）"
      )
    }
    const fullPath = path.join(certDir, entry.file)
    if (!existsSync(fullPath)) {
      throw new PublicOperationError(
        404,
        `证书文件尚未生成（${entry.file}），请先确认 urlcap-mitm 服务已启动`
      )
    }
    return {
      filename: entry.file,
      contentType: entry.contentType,
      bytes: readFileSync(fullPath),
    }
  }

  const exportUrls = (
    format: UrlcapExportFormat,
    query: UrlcapUrlsQuery
  ): { filename: string; contentType: string; content: string } => {
    const dedupe = query.dedupe ?? "1"
    const db = openDb()
    let rows: Array<Record<string, unknown>>
    try {
      const { where, args } = buildFilterSql(query)
      const sql =
        dedupe === "1"
          ? `SELECT MAX(ts) AS ts, client_ip, method, host, status, content_type,
                    MAX(content_length) AS content_length, COUNT(*) AS hits, url
             FROM urls ${where} GROUP BY url ORDER BY ts DESC LIMIT 50000`
          : `SELECT ts, client_ip, method, host, status, content_type,
                    content_length, 1 AS hits, url
             FROM urls ${where} ORDER BY id DESC LIMIT 50000`
      rows = db.prepare(sql).all(...args) as Array<Record<string, unknown>>
    } finally {
      db.close()
    }
    const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 15)
    if (format === "json") {
      return {
        filename: `urls_${stamp}.json`,
        contentType: "application/json; charset=utf-8",
        content: JSON.stringify(rows, null, 2),
      }
    }
    if (format === "csv") {
      const lines = [
        "time,client_ip,method,status,content_type,bytes,hits,host,url",
        ...rows.map((r) =>
          [
            new Date(Number(r.ts) * 1000).toISOString(),
            r.client_ip,
            r.method,
            r.status,
            r.content_type,
            r.content_length,
            r.hits,
            r.host,
            r.url,
          ]
            .map(csvCell)
            .join(",")
        ),
      ]
      return {
        filename: `urls_${stamp}.csv`,
        contentType: "text/csv; charset=utf-8",
        content: `${lines.join("\n")}\n`,
      }
    }
    const txt = rows.map((r) => String(r.url ?? "")).join("\n")
    return {
      filename: `urls_${stamp}.txt`,
      contentType: "text/plain; charset=utf-8",
      content: txt ? `${txt}\n` : "",
    }
  }

  return {
    getStatus,
    getConfig,
    updateConfig,
    getStats,
    listUrls,
    getUrlDetail,
    clearUrls,
    downloadUrl,
    listDownloads,
    deleteDownload,
    openDownloadStream,
    readCertFile,
    exportUrls,
  }
}

export type UrlcapService = ReturnType<typeof createUrlcapService>
