import { existsSync, statSync } from "node:fs"
import { readdir, stat } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { logduck } from "@server/common/logduck/client"
import {
  APP_VERSION,
  CACHE_DATABASE_FILE,
  DATA_DIR,
  IS_ROUTER_BUNDLE,
  LOGDUCK_QUEUE_DIR,
  LOGDUCK_URL,
  MODELS_DIR,
  SETTINGS_DATABASE_FILE,
} from "@server/env"
import type {
  SelfInspectDatabase,
  SelfInspectDirectory,
  SelfInspectLogduck,
  SelfInspectLogduckEntry,
  SelfInspectLogduckInstance,
  SelfInspectLogduckStat,
  SelfInspectOverview,
} from "@shared/api-contract"
import { openApiRoutes } from "@shared/api-contract/contract"
import { API_BASE } from "@shared/api-path"
import { FEATURE_KEYS, FEATURE_LABELS } from "@shared/features"

const LOGDUCK_APP_NAME = "freewind-hostdeck"
const LOGDUCK_TIMEOUT_MS = 4_000

const safeFileSize = (filePath: string): number => {
  try {
    return statSync(filePath).size
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
      return 0
    }
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(`读取文件大小失败（${filePath}）：${detail}`, {
      tag: "self-inspect",
    })
    throw error
  }
}

const quoteIdentifier = (name: string): string =>
  `"${name.replaceAll('"', '""')}"`

/** 只读检查单个 SQLite 库文件大小、WAL/SHM 与各表行数。 */
export const inspectSqliteDatabase = (
  key: "settings" | "cache",
  label: string,
  filePath: string
): SelfInspectDatabase => {
  const fileName = path.basename(filePath)
  const exists = existsSync(filePath)
  const base: SelfInspectDatabase = {
    key,
    label,
    fileName,
    exists,
    sizeBytes: exists ? safeFileSize(filePath) : 0,
    walBytes: exists ? safeFileSize(`${filePath}-wal`) : 0,
    shmBytes: exists ? safeFileSize(`${filePath}-shm`) : 0,
    tableCount: 0,
    tables: [],
  }
  if (!exists) return base

  let db: DatabaseSync | null = null
  try {
    db = new DatabaseSync(filePath, { readOnly: true })
    const rawTables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
      )
      .all() as { name: string }[]
    const tables = rawTables
      .map((row) => {
        const countRow = db
          ?.prepare(
            `SELECT COUNT(*) AS count FROM ${quoteIdentifier(row.name)}`
          )
          .get() as { count: number } | undefined
        return {
          name: row.name,
          rowCount: Number(countRow?.count ?? 0),
        }
      })
      .sort((a, b) => b.rowCount - a.rowCount)
    return {
      ...base,
      tableCount: tables.length,
      tables,
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.error(`检查 SQLite 数据库失败（${filePath}）：${detail}`, {
      tag: "self-inspect",
    })
    throw error
  } finally {
    db?.close()
  }
}

/** 统计目录内文件数量与总字节数（最多递归 6 层）。 */
export const measureDirectory = async (
  key: string,
  label: string,
  dirPath: string,
  depth = 0
): Promise<SelfInspectDirectory> => {
  if (!existsSync(dirPath)) {
    return { key, label, exists: false, fileCount: 0, totalBytes: 0 }
  }
  let fileCount = 0
  let totalBytes = 0

  const walk = async (current: string, level: number): Promise<void> => {
    if (level > 6) return
    let entries: import("node:fs").Dirent[]
    try {
      entries = await readdir(current, { withFileTypes: true })
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return
      const detail = error instanceof Error ? error.message : String(error)
      logduck.warn(`扫描目录失败（${current}）：${detail}`, {
        tag: "self-inspect",
      })
      throw error
    }
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name)
      if (entry.isDirectory()) {
        await walk(fullPath, level + 1)
      } else if (entry.isFile()) {
        try {
          const info = await stat(fullPath)
          fileCount += 1
          totalBytes += info.size
        } catch {
          // 并发清理时忽略瞬间消失的缓存文件
        }
      }
    }
  }

  await walk(dirPath, depth)
  return { key, label, exists: true, fileCount, totalBytes }
}

/** 从 openApiRoutes 唯一来源汇总路由数量、HTTP 方法分布与域分布。 */
export const summarizeOpenApiRoutes = (): SelfInspectOverview["routes"] => {
  const methodCounts = new Map<string, number>()
  const domainCounts = new Map<string, number>()
  const routes = Object.values(openApiRoutes)
  for (const route of routes) {
    const method = route.method.toUpperCase()
    methodCounts.set(method, (methodCounts.get(method) ?? 0) + 1)
    const stripped = route.path.startsWith(`${API_BASE}/`)
      ? route.path.slice(API_BASE.length + 1)
      : route.path.replace(/^\/+/, "")
    const domain = stripped.split("/")[0] || "root"
    domainCounts.set(domain, (domainCounts.get(domain) ?? 0) + 1)
  }
  return {
    total: routes.length,
    byMethod: [...methodCounts.entries()]
      .map(([method, count]) => ({ method, count }))
      .sort((a, b) => b.count - a.count),
    byDomain: [...domainCounts.entries()]
      .map(([domain, count]) => ({ domain, count }))
      .sort((a, b) => b.count - a.count),
  }
}

export const collectSelfInspectOverview =
  async (): Promise<SelfInspectOverview> => {
    const memory = process.memoryUsage()
    const thumbsDir =
      process.env.HOSTDECK_THUMB_CACHE_DIR ??
      path.join(DATA_DIR, "media-thumbs")
    const backupsDir = path.join(DATA_DIR, "backups")

    const directories = await Promise.all([
      measureDirectory("media-thumbs", "缩略图缓存", thumbsDir),
      measureDirectory("logduck-queue", "LogDuck 待发队列", LOGDUCK_QUEUE_DIR),
      measureDirectory("backups", "数据库备份", backupsDir),
      measureDirectory("models", "本地模型", MODELS_DIR),
    ])

    const databases = [
      inspectSqliteDatabase("settings", "设置库", SETTINGS_DATABASE_FILE),
      inspectSqliteDatabase("cache", "缓存库", CACHE_DATABASE_FILE),
    ]

    const resources = process.getActiveResourcesInfo()
    const activeSockets = resources.filter(
      (item) => item === "TCPSocketWrap"
    ).length

    return {
      collectedAt: Date.now(),
      runtime: {
        appVersion: APP_VERSION,
        pid: process.pid,
        nodeVersion: process.version,
        platform: process.platform,
        arch: process.arch,
        hostname: os.hostname(),
        osUptimeSeconds: Math.round(os.uptime()),
        processUptimeSeconds: Math.round(process.uptime()),
        isRouterBundle: IS_ROUTER_BUNDLE,
        nodeEnv: process.env.NODE_ENV ?? "development",
        rssBytes: memory.rss,
        heapUsedBytes: memory.heapUsed,
        heapTotalBytes: memory.heapTotal,
        externalBytes: memory.external,
        arrayBuffersBytes: memory.arrayBuffers,
        activeHandles: resources.length,
        activeSockets,
        logduckConfigured: LOGDUCK_URL.length > 0,
        logduckPendingCount: logduck.pendingCount(),
      },
      databases,
      directories,
      routes: summarizeOpenApiRoutes(),
      features: {
        total: FEATURE_KEYS.length,
        items: FEATURE_KEYS.map((key) => ({
          key,
          label: FEATURE_LABELS[key],
        })),
      },
    }
  }

const toNumberOrNull = (value: unknown): number | null => {
  const num = Number(value)
  return Number.isFinite(num) ? num : null
}

const toStringSafe = (value: unknown): string =>
  typeof value === "string" ? value : ""

const mapLogEntry = (
  item: Record<string, unknown>
): SelfInspectLogduckEntry => ({
  id: Math.trunc(Number(item.id ?? 0)),
  timestamp: Math.trunc(Number(item.timestamp ?? 0)),
  version: toStringSafe(item.version),
  platform: toStringSafe(item.platform),
  level: toStringSafe(item.level),
  tag: toStringSafe(item.tag),
  durationMs:
    item.duration_ms === null || item.duration_ms === undefined
      ? null
      : toNumberOrNull(item.duration_ms),
  message: toStringSafe(item.message),
})

const mapLogStat = (item: Record<string, unknown>): SelfInspectLogduckStat => ({
  tag: toStringSafe(item.tag),
  message: toStringSafe(item.message),
  version: toStringSafe(item.version),
  count: Math.trunc(Number(item.count ?? 0)),
  errorCount: Math.trunc(Number(item.error_count ?? 0)),
  warnCount: Math.trunc(Number(item.warn_count ?? 0)),
  avgMs:
    item.avg_ms === null || item.avg_ms === undefined
      ? null
      : toNumberOrNull(item.avg_ms),
  maxMs:
    item.max_ms === null || item.max_ms === undefined
      ? null
      : toNumberOrNull(item.max_ms),
})

const fetchLogduckJson = async (
  baseUrl: string,
  endpoint: string,
  fetchImpl: typeof fetch
): Promise<unknown> => {
  const response = await fetchImpl(`${baseUrl}${endpoint}`, {
    method: "GET",
    signal: AbortSignal.timeout(LOGDUCK_TIMEOUT_MS),
  })
  if (!response.ok) {
    throw new Error(`LogDuck 返回 HTTP ${response.status}`)
  }
  return response.json()
}

export const collectSelfInspectLogduck = async (options?: {
  hours?: number
  level?: "all" | "warn" | "error"
  baseUrl?: string
  fetchImpl?: typeof fetch
}): Promise<SelfInspectLogduck> => {
  const baseUrl = (options?.baseUrl ?? LOGDUCK_URL).trim().replace(/\/+$/, "")
  const hours = options?.hours ?? 24
  const level = options?.level ?? "warn"
  const fetchImpl = options?.fetchImpl ?? fetch
  const fetchedAt = Date.now()

  if (!baseUrl) {
    return {
      configured: false,
      reachable: false,
      error: null,
      fetchedAt,
      hours,
      overview: null,
      instances: [],
      slowOps: [],
      hotOps: [],
      recentIssues: [],
    }
  }

  const fromMs = fetchedAt - hours * 3_600_000
  const levelQuery = level === "all" ? "" : `&level=${level}`

  try {
    const [overviewRaw, heartbeatsRaw, slowRaw, hotRaw, issuesRaw] =
      await Promise.all([
        fetchLogduckJson(baseUrl, "/api/overview", fetchImpl),
        fetchLogduckJson(baseUrl, "/api/heartbeats", fetchImpl),
        fetchLogduckJson(
          baseUrl,
          `/api/logs?app=${LOGDUCK_APP_NAME}&from=${fromMs}&min_duration_ms=200&sort=duration_desc&limit=15`,
          fetchImpl
        ),
        fetchLogduckJson(
          baseUrl,
          `/api/stats?app=${LOGDUCK_APP_NAME}&hours=${hours}&sort=count_desc&limit=15`,
          fetchImpl
        ),
        fetchLogduckJson(
          baseUrl,
          `/api/logs?app=${LOGDUCK_APP_NAME}&from=${fromMs}${levelQuery}&limit=25`,
          fetchImpl
        ),
      ])

    const overviewApps = Array.isArray((overviewRaw as { apps?: unknown }).apps)
      ? (overviewRaw as { apps: Record<string, unknown>[] }).apps
      : []
    const appRow = overviewApps.find((row) => row.app === LOGDUCK_APP_NAME)
    const overview: SelfInspectLogduck["overview"] = appRow
      ? {
          latestVersion: toStringSafe(appRow.latest_version),
          instancesOnline: Math.trunc(Number(appRow.instances_online ?? 0)),
          errors1h: Math.trunc(Number(appRow.errors_1h ?? 0)),
          errors24h: Math.trunc(Number(appRow.errors_24h ?? 0)),
          latestVersionError24h: Math.trunc(
            Number(appRow.latest_version_error_24h ?? 0)
          ),
          warns24h: Math.trunc(Number(appRow.warns_24h ?? 0)),
        }
      : null

    const heartbeatItems = Array.isArray(
      (heartbeatsRaw as { items?: unknown }).items
    )
      ? (heartbeatsRaw as { items: Record<string, unknown>[] }).items
      : []
    const instances: SelfInspectLogduckInstance[] = heartbeatItems
      .filter((row) => row.app === LOGDUCK_APP_NAME)
      .map((row) => {
        const metrics =
          typeof row.metrics === "object" && row.metrics !== null
            ? (row.metrics as Record<string, unknown>)
            : {}
        return {
          instanceId: toStringSafe(row.instance_id),
          state: toStringSafe(row.state),
          status: toStringSafe(row.status),
          version: toStringSafe(row.version),
          uptimeSec: toNumberOrNull(row.uptime_sec),
          silentMs: toNumberOrNull(row.silent_ms),
          memMb: toNumberOrNull(metrics.mem_mb),
          activeHandles: toNumberOrNull(metrics.active_handles),
          pendingLogs: toNumberOrNull(metrics.pending_logs),
          activeConns: toNumberOrNull(metrics.active_conns),
        }
      })

    const slowItems = Array.isArray((slowRaw as { items?: unknown }).items)
      ? (slowRaw as { items: Record<string, unknown>[] }).items
      : []
    const hotItems = Array.isArray((hotRaw as { items?: unknown }).items)
      ? (hotRaw as { items: Record<string, unknown>[] }).items
      : []
    const issueItems = Array.isArray((issuesRaw as { items?: unknown }).items)
      ? (issuesRaw as { items: Record<string, unknown>[] }).items
      : []

    return {
      configured: true,
      reachable: true,
      error: null,
      fetchedAt,
      hours,
      overview,
      instances,
      slowOps: slowItems.map(mapLogEntry),
      hotOps: hotItems.map(mapLogStat),
      recentIssues: issueItems.map(mapLogEntry),
    }
  } catch (error) {
    return {
      configured: true,
      reachable: false,
      error: error instanceof Error ? error.message : String(error),
      fetchedAt,
      hours,
      overview: null,
      instances: [],
      slowOps: [],
      hotOps: [],
      recentIssues: [],
    }
  }
}
