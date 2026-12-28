import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { PublicOperationError } from "@server/common/public-error"
import { SETTINGS_DATABASE_FILE } from "@server/env"
import type {
  ProxyLine,
  ProxyLineCheckResult,
  ProxyLineConflict,
  ProxyLineProbeResult,
  ProxyLineProtocol,
  UpsertProxyLineBody,
} from "@shared/api-contract"
import { PROXY_LINE_ID_PATTERN } from "@shared/api-contract/schemas/proxy-lines"

const RESERVED_PORTS = new Set([53, 7897, 9090, 18765, 51509, 51510, 50400])

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS proxy_lines (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    port INTEGER NOT NULL UNIQUE,
    protocol TEXT NOT NULL DEFAULT 'socks5',
    engine_target TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    last_ip TEXT,
    last_country TEXT,
    last_country_code TEXT,
    last_city TEXT,
    last_org TEXT,
    last_checked_at INTEGER,
    last_error TEXT,
    last_check_ok INTEGER,
    last_check_latency_ms INTEGER,
    last_check_status INTEGER,
    last_check_at INTEGER,
    last_check_error TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
`

export type StoredProxyLine = Omit<ProxyLine, "proxyUrl">

type ProxyLineRow = {
  id: string
  name: string
  port: number
  protocol: string
  engine_target: string
  description: string
  last_ip: string | null
  last_country: string | null
  last_country_code: string | null
  last_city: string | null
  last_org: string | null
  last_checked_at: number | null
  last_error: string | null
  last_check_ok: number | null
  last_check_latency_ms: number | null
  last_check_status: number | null
  last_check_at: number | null
  last_check_error: string | null
  created_at: number
  updated_at: number
}

const nowSeconds = (): number => Math.floor(Date.now() / 1000)

const toStoredLine = (row: ProxyLineRow): StoredProxyLine => ({
  id: row.id,
  name: row.name,
  port: row.port,
  protocol: row.protocol === "socks5" ? "socks5" : "socks5",
  engineTarget: row.engine_target,
  description: row.description,
  lastIp: row.last_ip,
  lastCountry: row.last_country,
  lastCountryCode: row.last_country_code,
  lastCity: row.last_city,
  lastOrg: row.last_org,
  lastCheckedAt: row.last_checked_at,
  lastError: row.last_error,
  lastCheckOk: row.last_check_ok === null ? null : row.last_check_ok === 1,
  lastCheckLatencyMs: row.last_check_latency_ms,
  lastCheckStatus: row.last_check_status,
  lastCheckAt: row.last_check_at,
  lastCheckError: row.last_check_error,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

export const formatProxyLineUrl = (
  protocol: ProxyLineProtocol,
  host: string,
  port: number
): string => `${protocol}://${host}:${port}`

export const findProxyLineConflicts = (
  lines: readonly Pick<StoredProxyLine, "id" | "lastIp">[]
): ProxyLineConflict[] => {
  const byIp = new Map<string, string[]>()
  for (const line of lines) {
    const ip = line.lastIp?.trim()
    if (!ip) continue
    const list = byIp.get(ip) ?? []
    list.push(line.id)
    byIp.set(ip, list)
  }
  const conflicts: ProxyLineConflict[] = []
  for (const [ip, lineIds] of byIp) {
    if (lineIds.length >= 2) {
      conflicts.push({ ip, lineIds })
    }
  }
  return conflicts.sort((a, b) => b.lineIds.length - a.lineIds.length)
}

export type MihomoListenerSpec = {
  name: string
  type: "socks"
  listen: "0.0.0.0"
  port: number
  proxy: string
}

/** 将稳定的代理线路契约渲染为当前 Mihomo 引擎的 listeners 配置项。 */
export const renderMihomoListeners = (
  lines: readonly Pick<StoredProxyLine, "id" | "port" | "engineTarget">[]
): MihomoListenerSpec[] =>
  [...lines]
    .sort((a, b) => a.port - b.port)
    .map((line) => ({
      name: `line-${line.id}`,
      type: "socks" as const,
      listen: "0.0.0.0" as const,
      port: line.port,
      proxy: line.engineTarget,
    }))

export class ProxyLinesStore {
  private readonly db: DatabaseSync

  constructor(dbFile: string = SETTINGS_DATABASE_FILE) {
    if (dbFile !== ":memory:") {
      mkdirSync(path.dirname(dbFile), { recursive: true })
    }
    this.db = new DatabaseSync(dbFile)
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;")
    this.renameLegacyTable()
    this.db.exec(SCHEMA)
    this.ensureCheckColumns()
  }

  private renameLegacyTable(): void {
    const hasOld = this.db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'proxy_exits'"
      )
      .get()
    const hasNew = this.db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'proxy_lines'"
      )
      .get()
    if (hasOld && !hasNew) {
      this.db.exec("ALTER TABLE proxy_exits RENAME TO proxy_lines")
    }
  }

  private ensureCheckColumns(): void {
    const existing = new Set(
      (
        this.db.prepare("PRAGMA table_info(proxy_lines)").all() as Array<{
          name: string
        }>
      ).map((col) => col.name)
    )
    const columns: Array<[string, string]> = [
      ["last_check_ok", "INTEGER"],
      ["last_check_latency_ms", "INTEGER"],
      ["last_check_status", "INTEGER"],
      ["last_check_at", "INTEGER"],
      ["last_check_error", "TEXT"],
    ]
    for (const [col, sqlType] of columns) {
      if (!existing.has(col)) {
        this.db.exec(`ALTER TABLE proxy_lines ADD COLUMN ${col} ${sqlType}`)
      }
    }
  }

  listLines(): StoredProxyLine[] {
    const rows = this.db
      .prepare("SELECT * FROM proxy_lines ORDER BY port ASC, id ASC")
      .all() as unknown as ProxyLineRow[]
    return rows.map(toStoredLine)
  }

  getLine(id: string): StoredProxyLine | null {
    const row = this.db
      .prepare("SELECT * FROM proxy_lines WHERE id = ?")
      .get(id) as ProxyLineRow | undefined
    return row ? toStoredLine(row) : null
  }

  upsertLine(body: UpsertProxyLineBody): StoredProxyLine {
    const id = body.id.trim()
    if (!PROXY_LINE_ID_PATTERN.test(id)) {
      throw new PublicOperationError(400, "线路 ID 格式不合法")
    }
    if (RESERVED_PORTS.has(body.port)) {
      throw new PublicOperationError(
        400,
        `端口 ${body.port} 为本机保留端口，请换用其他端口（如 10001–10099）`
      )
    }
    const existingByPort = this.db
      .prepare("SELECT id FROM proxy_lines WHERE port = ? AND id != ?")
      .get(body.port, id) as { id: string } | undefined
    if (existingByPort) {
      throw new PublicOperationError(
        409,
        `端口 ${body.port} 已被线路「${existingByPort.id}」占用`
      )
    }

    const existing = this.getLine(id)
    const now = nowSeconds()
    if (existing) {
      const targetChanged =
        existing.engineTarget !== body.engineTarget ||
        existing.port !== body.port
      this.db
        .prepare(
          `UPDATE proxy_lines
           SET name = ?, port = ?, protocol = ?, engine_target = ?, description = ?,
               last_ip = ?, last_country = ?, last_country_code = ?, last_city = ?,
               last_org = ?, last_checked_at = ?, last_error = ?,
               last_check_ok = ?, last_check_latency_ms = ?, last_check_status = ?,
               last_check_at = ?, last_check_error = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          body.name,
          body.port,
          body.protocol,
          body.engineTarget,
          body.description,
          targetChanged ? null : existing.lastIp,
          targetChanged ? null : existing.lastCountry,
          targetChanged ? null : existing.lastCountryCode,
          targetChanged ? null : existing.lastCity,
          targetChanged ? null : existing.lastOrg,
          targetChanged ? null : existing.lastCheckedAt,
          targetChanged ? null : existing.lastError,
          targetChanged
            ? null
            : existing.lastCheckOk === null
              ? null
              : existing.lastCheckOk
                ? 1
                : 0,
          targetChanged ? null : existing.lastCheckLatencyMs,
          targetChanged ? null : existing.lastCheckStatus,
          targetChanged ? null : existing.lastCheckAt,
          targetChanged ? null : existing.lastCheckError,
          now,
          id
        )
    } else {
      this.db
        .prepare(
          `INSERT INTO proxy_lines (
            id, name, port, protocol, engine_target, description, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          body.name,
          body.port,
          body.protocol,
          body.engineTarget,
          body.description,
          now,
          now
        )
    }
    const saved = this.getLine(id)
    if (!saved) {
      throw new Error(`[hostdeck] 保存代理线路 ${id} 后无法读取`)
    }
    return saved
  }

  deleteLine(id: string): boolean {
    const result = this.db
      .prepare("DELETE FROM proxy_lines WHERE id = ?")
      .run(id)
    return result.changes > 0
  }

  saveProbeResult(result: ProxyLineProbeResult): void {
    this.db
      .prepare(
        `UPDATE proxy_lines
         SET last_ip = ?, last_country = ?, last_country_code = ?, last_city = ?,
             last_org = ?, last_checked_at = ?, last_error = ?
         WHERE id = ?`
      )
      .run(
        result.ip,
        result.country,
        result.countryCode,
        result.city,
        result.org,
        result.checkedAt,
        result.error,
        result.id
      )
  }

  saveCheckResult(result: ProxyLineCheckResult): void {
    this.db
      .prepare(
        `UPDATE proxy_lines
         SET last_check_ok = ?, last_check_latency_ms = ?, last_check_status = ?,
             last_check_at = ?, last_check_error = ?
         WHERE id = ?`
      )
      .run(
        result.ok ? 1 : 0,
        result.latencyMs,
        result.statusCode,
        result.checkedAt,
        result.error,
        result.id
      )
  }
}

let cachedStore: ProxyLinesStore | null = null

export const getProxyLinesStore = (): ProxyLinesStore => {
  if (!cachedStore) {
    cachedStore = new ProxyLinesStore()
  }
  return cachedStore
}
