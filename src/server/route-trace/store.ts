import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { logduck } from "@server/common/logduck/client"
import { CACHE_DATABASE_FILE } from "@server/env"
import type { RouteTraceExitInfo, RouteTraceResult } from "@shared/api-contract"

export type CachedIpMeta = {
  ip: string
  country: string | null
  countryCode: string | null
  city: string | null
  asn: string | null
  org: string | null
  isp: string | null
  updatedAt: number
}

const IP_CACHE_TTL_SEC = 7 * 24 * 60 * 60
const MAX_HISTORY_ITEMS = 50
const EXIT_CACHE_KEY = "self_exit_v4"

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS route_trace_ip_cache (
    ip TEXT PRIMARY KEY,
    country TEXT,
    country_code TEXT,
    city TEXT,
    asn TEXT,
    org TEXT,
    isp TEXT,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS route_trace_history (
    id TEXT PRIMARY KEY,
    target TEXT NOT NULL,
    executed_at INTEGER NOT NULL,
    result_json TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_route_trace_history_executed_at
    ON route_trace_history (executed_at DESC);
  CREATE TABLE IF NOT EXISTS route_trace_kv (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
`

type IpCacheRow = {
  ip: string
  country: string | null
  country_code: string | null
  city: string | null
  asn: string | null
  org: string | null
  isp: string | null
  updated_at: number
}

type HistoryRow = {
  result_json: string
}

type KvRow = {
  value_json: string
}

const nowSeconds = (): number => Math.floor(Date.now() / 1000)

export class RouteTraceStore {
  private readonly db: DatabaseSync

  constructor(dbFile: string = CACHE_DATABASE_FILE) {
    if (dbFile !== ":memory:") {
      mkdirSync(path.dirname(dbFile), { recursive: true })
    }
    this.db = new DatabaseSync(dbFile)
    this.db.exec("PRAGMA journal_mode = WAL;")
    this.db.exec("PRAGMA synchronous = NORMAL;")
    this.db.exec(SCHEMA)
  }

  getCachedIps(ips: readonly string[]): Map<string, CachedIpMeta> {
    const result = new Map<string, CachedIpMeta>()
    if (ips.length === 0) return result
    const cutoff = nowSeconds() - IP_CACHE_TTL_SEC
    const stmt = this.db.prepare(
      `SELECT ip, country, country_code, city, asn, org, isp, updated_at
       FROM route_trace_ip_cache
       WHERE ip = ? AND updated_at >= ?`
    )
    for (const ip of ips) {
      const row = stmt.get(ip, cutoff) as IpCacheRow | undefined
      if (!row) continue
      result.set(row.ip, {
        ip: row.ip,
        country: row.country,
        countryCode: row.country_code,
        city: row.city,
        asn: row.asn,
        org: row.org,
        isp: row.isp,
        updatedAt: row.updated_at,
      })
    }
    return result
  }

  saveCachedIps(entries: readonly Omit<CachedIpMeta, "updatedAt">[]): void {
    if (entries.length === 0) return
    const ts = nowSeconds()
    const stmt = this.db.prepare(
      `INSERT INTO route_trace_ip_cache
         (ip, country, country_code, city, asn, org, isp, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(ip) DO UPDATE SET
         country = excluded.country,
         country_code = excluded.country_code,
         city = excluded.city,
         asn = excluded.asn,
         org = excluded.org,
         isp = excluded.isp,
         updated_at = excluded.updated_at`
    )
    this.db.exec("BEGIN")
    try {
      for (const entry of entries) {
        stmt.run(
          entry.ip,
          entry.country,
          entry.countryCode,
          entry.city,
          entry.asn,
          entry.org,
          entry.isp,
          ts
        )
      }
      this.db.exec("COMMIT")
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
  }

  saveHistory(result: RouteTraceResult): void {
    const insert = this.db.prepare(
      `INSERT INTO route_trace_history (id, target, executed_at, result_json)
       VALUES (?, ?, ?, ?)`
    )
    this.db.exec("BEGIN")
    try {
      insert.run(
        result.id,
        result.target,
        result.executedAt,
        JSON.stringify(result)
      )
      this.db
        .prepare(
          `DELETE FROM route_trace_history
           WHERE id NOT IN (
             SELECT id FROM route_trace_history
             ORDER BY executed_at DESC
             LIMIT ?
           )`
        )
        .run(MAX_HISTORY_ITEMS)
      this.db.exec("COMMIT")
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
  }

  listHistory(limit: number = 25): RouteTraceResult[] {
    const rows = this.db
      .prepare(
        `SELECT result_json FROM route_trace_history
         ORDER BY executed_at DESC
         LIMIT ?`
      )
      .all(Math.max(1, Math.min(limit, MAX_HISTORY_ITEMS))) as HistoryRow[]
    const items: RouteTraceResult[] = []
    for (const row of rows) {
      try {
        items.push(JSON.parse(row.result_json) as RouteTraceResult)
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error)
        logduck.error(`解析路由追踪历史记录失败：${detail}`, {
          tag: "route-trace",
        })
        throw new Error(`解析路由追踪历史记录失败：${detail}`, {
          cause: error,
        })
      }
    }
    return items
  }

  clearHistory(): void {
    this.db.exec("DELETE FROM route_trace_history")
  }

  getCachedExit(): RouteTraceExitInfo | null {
    const row = this.db
      .prepare("SELECT value_json FROM route_trace_kv WHERE key = ?")
      .get(EXIT_CACHE_KEY) as KvRow | undefined
    if (!row) return null
    try {
      return JSON.parse(row.value_json) as RouteTraceExitInfo
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      logduck.error(`解析路由追踪出口缓存失败：${detail}`, {
        tag: "route-trace",
      })
      throw new Error(`解析路由追踪出口缓存失败：${detail}`, { cause: error })
    }
  }

  saveCachedExit(info: RouteTraceExitInfo): void {
    this.db
      .prepare(
        `INSERT INTO route_trace_kv (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           value_json = excluded.value_json,
           updated_at = excluded.updated_at`
      )
      .run(EXIT_CACHE_KEY, JSON.stringify(info), nowSeconds())
  }
}

let defaultStore: RouteTraceStore | null = null

export const getRouteTraceStore = (): RouteTraceStore => {
  if (!defaultStore) {
    defaultStore = new RouteTraceStore()
  }
  return defaultStore
}
