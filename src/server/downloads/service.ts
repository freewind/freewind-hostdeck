import { type ChildProcess, spawn } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import path from "node:path"
import type { DatabaseSync } from "node:sqlite"
import { Readable } from "node:stream"
import type { ReadableStream as NodeReadableStream } from "node:stream/web"
import { logduck } from "@server/common/logduck/client"
import {
  CACHE_DATABASE_FILE,
  DATA_DIR,
  SETTINGS_DATABASE_FILE,
} from "@server/env"
import type {
  AddDownloadResourcesBody,
  CreateDownloadGroupBody,
  DownloadEngineInfo,
  DownloadGroup,
  DownloadGroupKind,
  DownloadOverviewResponse,
  DownloadPlatform,
  DownloadResource,
  DownloadResourceListQuery,
  DownloadResourceStatus,
  DownloadSettings,
  DownloadsSyncGroup,
  DownloadsSyncResource,
  DownloadsSyncSnapshot,
  DownloadTask,
  DownloadTaskKind,
  DownloadTaskStatus,
  UpdateDownloadGroupBody,
  UpdateDownloadResourceBody,
  UpdateDownloadSettingsBody,
} from "@shared/api-contract/schemas/downloads"
import {
  formatDownloadDuration,
  sanitizeDownloadFilename,
} from "@shared/downloads"
import {
  buildDownloadsFtsQuery,
  defaultDownloadSettings,
  type GroupRow,
  openDownloadsCacheDb,
  openDownloadsSettingsDb,
  type ResourceRow,
  rowToGroup,
  rowToResource,
  rowToTask,
  safeJsonParse,
  type TaskRow,
} from "./db"
import { probeDownloadEngines } from "./engines"
import {
  detectDownloadPlatform,
  extractFilenameFromUrl,
  inferDownloadGroupKind,
  inferDownloadResourceKind,
  parseMagnetUri,
  parseTorrentBuffer,
} from "./parsers"

type RunningHandle = {
  cancel: () => void
}

type YtdlpFlatEntry = {
  id?: string | number
  title?: string
  url?: string
  webpage_url?: string
  uploader?: string
  channel?: string
  description?: string
  duration?: number
  thumbnail?: string
  thumbnails?: Array<{ url?: string }>
  upload_date?: string
  filesize?: number
  filesize_approx?: number
}

type YtdlpFlatOutput = YtdlpFlatEntry & {
  entries?: YtdlpFlatEntry[] | null
}

const nowIso = (): string => new Date().toISOString()

const appendLog = (prev: string, chunk: string, maxChars = 6000): string => {
  const next = prev ? `${prev}\n${chunk}` : chunk
  return next.length > maxChars ? next.slice(next.length - maxChars) : next
}

const parseUploadDate = (raw: string | undefined): string | null => {
  if (!raw || !/^\d{8}$/.test(raw)) return null
  return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}T00:00:00.000Z`
}

const normalizeYtdlpEntryUrl = (
  platform: DownloadPlatform,
  entry: YtdlpFlatEntry,
  fallbackUrl: string
): string => {
  if (entry.webpage_url && /^https?:\/\//i.test(entry.webpage_url)) {
    return entry.webpage_url
  }
  if (entry.url && /^https?:\/\//i.test(entry.url)) {
    return entry.url
  }
  const id = entry.id !== undefined ? String(entry.id) : ""
  if (platform === "youtube" && id) {
    return `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`
  }
  if (platform === "bilibili" && id) {
    if (id.toUpperCase().startsWith("BV")) {
      return `https://www.bilibili.com/video/${id}`
    }
    return `https://www.bilibili.com/video/av${id}`
  }
  return fallbackUrl
}

const splitCliArgs = (raw: string): string[] => {
  const args: string[] = []
  let current = ""
  let quote: "'" | '"' | null = null
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]
    if (!ch) continue
    if (quote) {
      if (ch === quote) quote = null
      else current += ch
      continue
    }
    if (ch === "'" || ch === '"') {
      quote = ch
    } else if (/\s/.test(ch)) {
      if (current) {
        args.push(current)
        current = ""
      }
    } else {
      current += ch
    }
  }
  if (current) args.push(current)
  return args
}

const parseYtdlpProgressLine = (
  line: string
): {
  progress?: number
  speedText?: string
  etaText?: string
  destination?: string
} => {
  const merged = /\[Merger\] Merging formats into "(.+)"/.exec(line)
  if (merged?.[1]) return { destination: merged[1] }

  const already = /\[download\] (.+) has already been downloaded/.exec(line)
  if (already?.[1]) return { destination: already[1], progress: 100 }

  const dest = /\[download\] Destination: (.+)/.exec(line)
  if (dest?.[1]) return { destination: dest[1] }

  const pct = /\[download\]\s+(\d+(?:\.\d+)?)%/.exec(line)
  if (pct?.[1]) {
    const speed = /\bat\s+([^\s]+)/.exec(line)?.[1]
    const eta = /\bETA\s+([^\s]+)/.exec(line)?.[1]
    return {
      progress: Math.min(100, Math.max(0, Number(pct[1]))),
      ...(speed ? { speedText: speed } : {}),
      ...(eta ? { etaText: eta } : {}),
    }
  }
  return {}
}

const parseAria2ProgressLine = (
  line: string
): {
  progress?: number
  speedText?: string
  etaText?: string
} => {
  const pct = /\((\d{1,3})%\)/.exec(line)
  const dl = /DL:([^\s\]]+)/.exec(line)?.[1]
  const eta = /ETA:([^\s\]]+)/.exec(line)?.[1]
  if (!pct?.[1] && !dl && !eta) return {}
  return {
    ...(pct?.[1] ? { progress: Math.min(100, Number(pct[1])) } : {}),
    ...(dl ? { speedText: dl } : {}),
    ...(eta ? { etaText: eta } : {}),
  }
}

/** 规范化同步数据并计算 SHA-256 摘要（与 host-config 同一机制，排除本地下载状态与文件路径）。 */
export const computeDownloadsSyncDigest = (
  groups: readonly DownloadsSyncGroup[],
  resources: readonly DownloadsSyncResource[]
): string => {
  const normalizedGroups = [...groups]
    .map((g) => ({
      id: g.id,
      name: g.name,
      platform: g.platform,
      kind: g.kind,
      url: g.url,
      description: g.description,
      saveSubdir: g.saveSubdir,
      tags: [...g.tags].sort(),
    }))
    .sort((a, b) => a.id.localeCompare(b.id))

  const normalizedResources = [...resources]
    .map((r) => ({
      id: r.id,
      groupId: r.groupId,
      platform: r.platform,
      kind: r.kind,
      externalId: r.externalId,
      title: r.title,
      author: r.author,
      url: r.url,
      thumbnailUrl: r.thumbnailUrl,
      description: r.description,
      durationSec: r.durationSec,
      sizeBytes: r.sizeBytes,
      publishedAt: r.publishedAt,
      infoHash: r.infoHash,
      magnetUri: r.magnetUri,
      torrentSha256: r.torrentBase64
        ? createHash("sha256")
            .update(Buffer.from(r.torrentBase64, "base64"))
            .digest("hex")
        : null,
      torrentFiles: r.torrentFiles,
      trackers: r.trackers,
      tags: [...r.tags].sort(),
      notes: r.notes,
    }))
    .sort((a, b) => a.id.localeCompare(b.id))

  return createHash("sha256")
    .update(
      JSON.stringify({
        groups: normalizedGroups,
        resources: normalizedResources,
      })
    )
    .digest("hex")
}

export type DownloadsServiceOptions = {
  settingsDbPath?: string
  cacheDbPath?: string
  torrentsDir?: string
}

export class DownloadsService {
  readonly settingsDbPath: string
  readonly cacheDbPath: string
  readonly torrentsDir: string
  private readonly settingsDb: DatabaseSync
  private readonly cacheDb: DatabaseSync
  private readonly running = new Map<string, RunningHandle>()
  private closed = false

  constructor(options: DownloadsServiceOptions = {}) {
    this.settingsDbPath = path.resolve(
      options.settingsDbPath ?? SETTINGS_DATABASE_FILE
    )
    this.cacheDbPath = path.resolve(options.cacheDbPath ?? CACHE_DATABASE_FILE)
    this.torrentsDir = path.resolve(
      options.torrentsDir ?? path.join(DATA_DIR, "downloads-torrents")
    )
    mkdirSync(this.torrentsDir, { recursive: true })
    this.settingsDb = openDownloadsSettingsDb(this.settingsDbPath)
    this.cacheDb = openDownloadsCacheDb(this.cacheDbPath)
    this.recoverInterruptedTasks()
  }

  private recoverInterruptedTasks(): void {
    const now = nowIso()
    this.cacheDb
      .prepare(
        `UPDATE downloads_tasks
         SET status = 'failed',
             error = '服务重启导致任务中断，可手动重试',
             finished_at = ?,
             updated_at = ?
         WHERE status IN ('queued', 'running')`
      )
      .run(now, now)
    this.settingsDb
      .prepare(
        `UPDATE downloads_resources
         SET status = 'indexed', updated_at = ?
         WHERE status IN ('queued', 'downloading')`
      )
      .run(now)
    this.settingsDb
      .prepare(
        `UPDATE downloads_groups
         SET sync_status = 'idle', updated_at = ?
         WHERE sync_status = 'syncing'`
      )
      .run(now)
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    for (const handle of this.running.values()) {
      handle.cancel()
    }
    this.running.clear()
    this.settingsDb.close()
    this.cacheDb.close()
  }

  // ==================== Settings ====================

  getSettings(): DownloadSettings {
    const defaults = defaultDownloadSettings()
    const rows = this.settingsDb
      .prepare("SELECT key, value FROM downloads_settings")
      .all() as Array<{ key: string; value: string }>
    const map = new Map(rows.map((r) => [r.key, r.value]))
    return {
      downloadDir: map.get("downloadDir") ?? defaults.downloadDir,
      ytdlpExtraArgs: map.get("ytdlpExtraArgs") ?? defaults.ytdlpExtraArgs,
      douyinDownloaderDir:
        map.get("douyinDownloaderDir") ?? defaults.douyinDownloaderDir,
      douyinManifestPath:
        map.get("douyinManifestPath") ?? defaults.douyinManifestPath,
      maxConcurrentDownloads: Math.max(
        1,
        Math.min(
          8,
          Number(map.get("maxConcurrentDownloads")) ||
            defaults.maxConcurrentDownloads
        )
      ),
      autoProbeDirectLinks: map.has("autoProbeDirectLinks")
        ? map.get("autoProbeDirectLinks") === "true"
        : defaults.autoProbeDirectLinks,
    }
  }

  updateSettings(patch: UpdateDownloadSettingsBody): DownloadSettings {
    const current = this.getSettings()
    const next: DownloadSettings = {
      downloadDir:
        typeof patch.downloadDir === "string" && patch.downloadDir.trim()
          ? path.resolve(patch.downloadDir.trim())
          : current.downloadDir,
      ytdlpExtraArgs:
        typeof patch.ytdlpExtraArgs === "string"
          ? patch.ytdlpExtraArgs.trim()
          : current.ytdlpExtraArgs,
      douyinDownloaderDir:
        typeof patch.douyinDownloaderDir === "string" &&
        patch.douyinDownloaderDir.trim()
          ? path.resolve(patch.douyinDownloaderDir.trim())
          : current.douyinDownloaderDir,
      douyinManifestPath:
        typeof patch.douyinManifestPath === "string" &&
        patch.douyinManifestPath.trim()
          ? path.resolve(patch.douyinManifestPath.trim())
          : current.douyinManifestPath,
      maxConcurrentDownloads:
        typeof patch.maxConcurrentDownloads === "number" &&
        Number.isFinite(patch.maxConcurrentDownloads)
          ? Math.max(1, Math.min(8, Math.floor(patch.maxConcurrentDownloads)))
          : current.maxConcurrentDownloads,
      autoProbeDirectLinks:
        typeof patch.autoProbeDirectLinks === "boolean"
          ? patch.autoProbeDirectLinks
          : current.autoProbeDirectLinks,
    }

    const stmt = this.settingsDb.prepare(
      `INSERT INTO downloads_settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    )
    this.settingsDb.exec("BEGIN")
    try {
      stmt.run("downloadDir", next.downloadDir)
      stmt.run("ytdlpExtraArgs", next.ytdlpExtraArgs)
      stmt.run("douyinDownloaderDir", next.douyinDownloaderDir)
      stmt.run("douyinManifestPath", next.douyinManifestPath)
      stmt.run("maxConcurrentDownloads", String(next.maxConcurrentDownloads))
      stmt.run("autoProbeDirectLinks", String(next.autoProbeDirectLinks))
      this.settingsDb.exec("COMMIT")
    } catch (error) {
      this.settingsDb.exec("ROLLBACK")
      throw error
    }
    return next
  }

  async getEngines(): Promise<DownloadEngineInfo[]> {
    return probeDownloadEngines(this.getSettings().douyinDownloaderDir)
  }

  // ==================== Groups ====================

  listGroups(): DownloadGroup[] {
    const rows = this.settingsDb
      .prepare(
        `SELECT g.*,
                COUNT(r.id) AS item_count,
                SUM(CASE WHEN r.status = 'downloaded' THEN 1 ELSE 0 END) AS downloaded_count
         FROM downloads_groups g
         LEFT JOIN downloads_resources r ON r.group_id = g.id
         GROUP BY g.id
         ORDER BY g.updated_at DESC`
      )
      .all() as unknown as GroupRow[]
    return rows.map(rowToGroup)
  }

  getGroup(id: string): DownloadGroup | null {
    const row = this.settingsDb
      .prepare(
        `SELECT g.*,
                COUNT(r.id) AS item_count,
                SUM(CASE WHEN r.status = 'downloaded' THEN 1 ELSE 0 END) AS downloaded_count
         FROM downloads_groups g
         LEFT JOIN downloads_resources r ON r.group_id = g.id
         WHERE g.id = ?
         GROUP BY g.id`
      )
      .get(id) as unknown as GroupRow | undefined
    return row ? rowToGroup(row) : null
  }

  createGroup(input: CreateDownloadGroupBody): DownloadGroup {
    const name = input.name.trim()
    if (!name) throw new Error("分组名称不能为空")
    const url = input.url?.trim() || null
    const platform: DownloadPlatform =
      input.platform ?? (url ? detectDownloadPlatform(url) : "other")
    const kind: DownloadGroupKind =
      input.kind ?? inferDownloadGroupKind(platform, url)
    const saveSubdir = sanitizeDownloadFilename(
      input.saveSubdir?.trim() || name
    )
    const tags = [
      ...new Set((input.tags ?? []).map((t) => t.trim()).filter(Boolean)),
    ]
    const id = randomUUID()
    const now = nowIso()

    this.settingsDb
      .prepare(
        `INSERT INTO downloads_groups (
          id, name, platform, kind, url, description, save_subdir, tags_json,
          sync_status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'idle', ?, ?)`
      )
      .run(
        id,
        name,
        platform,
        kind,
        url,
        input.description?.trim() ?? "",
        saveSubdir,
        JSON.stringify(tags),
        now,
        now
      )

    const created = this.getGroup(id)
    if (!created) throw new Error("创建分组后读取失败")
    return created
  }

  updateGroup(id: string, input: UpdateDownloadGroupBody): DownloadGroup {
    const existing = this.getGroup(id)
    if (!existing) throw new Error("分组不存在")

    const name = input.name !== undefined ? input.name.trim() : existing.name
    if (!name) throw new Error("分组名称不能为空")
    const url =
      input.url !== undefined ? input.url?.trim() || null : existing.url
    const platform = input.platform ?? existing.platform
    const kind = input.kind ?? existing.kind
    const description =
      input.description !== undefined
        ? input.description.trim()
        : existing.description
    const saveSubdir =
      input.saveSubdir !== undefined
        ? sanitizeDownloadFilename(input.saveSubdir.trim() || name)
        : existing.saveSubdir
    const tags =
      input.tags !== undefined
        ? [...new Set(input.tags.map((t) => t.trim()).filter(Boolean))]
        : existing.tags

    this.settingsDb
      .prepare(
        `UPDATE downloads_groups
         SET name = ?, platform = ?, kind = ?, url = ?, description = ?,
             save_subdir = ?, tags_json = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        name,
        platform,
        kind,
        url,
        description,
        saveSubdir,
        JSON.stringify(tags),
        nowIso(),
        id
      )

    const updated = this.getGroup(id)
    if (!updated) throw new Error("更新分组后读取失败")
    return updated
  }

  deleteGroup(id: string): void {
    const existing = this.getGroup(id)
    if (!existing) throw new Error("分组不存在")
    this.settingsDb.prepare("DELETE FROM downloads_groups WHERE id = ?").run(id)
  }

  // ==================== Resources ====================

  listResources(query: DownloadResourceListQuery = {}): {
    items: DownloadResource[]
    total: number
  } {
    const conditions: string[] = []
    const params: Array<string | number> = []

    if (query.platform && query.platform !== "all") {
      conditions.push("r.platform = ?")
      params.push(query.platform)
    }
    if (query.status && query.status !== "all") {
      conditions.push("r.status = ?")
      params.push(query.status)
    }
    if (query.groupId === "none") {
      conditions.push("r.group_id IS NULL")
    } else if (query.groupId && query.groupId !== "all") {
      conditions.push("r.group_id = ?")
      params.push(query.groupId)
    }

    const q = query.q?.trim() ?? ""
    if (q) {
      const ftsQuery = buildDownloadsFtsQuery(q)
      const like = `%${q}%`
      if (ftsQuery) {
        conditions.push(
          `(r.rowid IN (SELECT rowid FROM downloads_resources_fts WHERE downloads_resources_fts MATCH ?)
            OR r.title LIKE ? OR r.author LIKE ? OR r.description LIKE ?
            OR r.notes LIKE ? OR r.tags_json LIKE ? OR r.url LIKE ?
            OR COALESCE(r.info_hash, '') LIKE ? OR r.torrent_files_json LIKE ?)`
        )
        params.push(ftsQuery, like, like, like, like, like, like, like, like)
      } else {
        conditions.push(
          `(r.title LIKE ? OR r.author LIKE ? OR r.description LIKE ?
            OR r.notes LIKE ? OR r.tags_json LIKE ? OR r.url LIKE ?
            OR COALESCE(r.info_hash, '') LIKE ? OR r.torrent_files_json LIKE ?)`
        )
        params.push(like, like, like, like, like, like, like, like)
      }
    }

    const where =
      conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : ""
    const countRow = this.settingsDb
      .prepare(`SELECT COUNT(*) AS cnt FROM downloads_resources r ${where}`)
      .get(...params) as { cnt: number }

    const parsedLimit = Number(query.limit)
    const limit = Math.max(
      1,
      Math.min(500, Number.isFinite(parsedLimit) ? parsedLimit : 100)
    )
    const parsedOffset = Number(query.offset)
    const offset = Math.max(0, Number.isFinite(parsedOffset) ? parsedOffset : 0)

    const rows = this.settingsDb
      .prepare(
        `SELECT r.*, g.name AS group_name
         FROM downloads_resources r
         LEFT JOIN downloads_groups g ON g.id = r.group_id
         ${where}
         ORDER BY r.updated_at DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as unknown as ResourceRow[]

    return { items: rows.map(rowToResource), total: countRow.cnt }
  }

  getResource(id: string): DownloadResource | null {
    const row = this.getResourceRow(id)
    return row ? rowToResource(row) : null
  }

  getResourceRow(id: string): ResourceRow | null {
    const row = this.settingsDb
      .prepare(
        `SELECT r.*, g.name AS group_name
         FROM downloads_resources r
         LEFT JOIN downloads_groups g ON g.id = r.group_id
         WHERE r.id = ?`
      )
      .get(id) as unknown as ResourceRow | undefined
    return row ?? null
  }

  getTorrentFile(id: string): { buffer: Buffer; filename: string } | null {
    const row = this.getResourceRow(id)
    if (!row?.torrent_path || !existsSync(row.torrent_path)) return null
    const filename = `${sanitizeDownloadFilename(row.title)}.torrent`
    return { buffer: readFileSync(row.torrent_path), filename }
  }

  async addResources(input: AddDownloadResourcesBody): Promise<{
    created: DownloadResource[]
    skipped: Array<{ url: string; reason: string }>
    tasks: DownloadTask[]
  }> {
    const urls = [...new Set(input.urls.map((u) => u.trim()).filter(Boolean))]
    if (urls.length === 0) throw new Error("请至少提供一条资源链接")
    if (input.groupId && !this.getGroup(input.groupId)) {
      throw new Error("目标分组不存在")
    }

    const settings = this.getSettings()
    const shouldProbe = input.probeMetadata ?? settings.autoProbeDirectLinks
    const tags = [
      ...new Set((input.tags ?? []).map((t) => t.trim()).filter(Boolean)),
    ]
    const notes = input.notes?.trim() ?? ""

    const created: DownloadResource[] = []
    const skipped: Array<{ url: string; reason: string }> = []
    const tasks: DownloadTask[] = []

    for (const rawUrl of urls) {
      const platform = detectDownloadPlatform(rawUrl)
      if (platform === "magnet") {
        let parsed: ReturnType<typeof parseMagnetUri>
        try {
          parsed = parseMagnetUri(rawUrl)
        } catch (error) {
          skipped.push({
            url: rawUrl,
            reason: error instanceof Error ? error.message : String(error),
          })
          continue
        }
        const existing = this.settingsDb
          .prepare("SELECT id FROM downloads_resources WHERE info_hash = ?")
          .get(parsed.infoHash) as { id: string } | undefined
        if (existing) {
          skipped.push({
            url: rawUrl,
            reason: `已存在相同 infohash (${parsed.infoHash.slice(0, 8)})`,
          })
          continue
        }
        const now = nowIso()
        const id = randomUUID()
        this.settingsDb
          .prepare(
            `INSERT INTO downloads_resources (
              id, group_id, platform, kind, external_id, title, author, url,
              description, size_bytes, status, info_hash, magnet_uri, trackers_json,
              tags_json, notes, created_at, updated_at
            ) VALUES (?, ?, 'magnet', 'magnet', ?, ?, '', ?, '', ?, 'indexed', ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            id,
            input.groupId ?? null,
            parsed.infoHash,
            parsed.displayName ?? `magnet:${parsed.infoHash.slice(0, 12)}`,
            parsed.magnetUri,
            parsed.exactLength,
            parsed.infoHash,
            parsed.magnetUri,
            JSON.stringify(parsed.trackers),
            JSON.stringify(tags),
            notes,
            now,
            now
          )
        const item = this.getResource(id)
        if (item) {
          created.push(item)
          if (input.autoDownload) {
            tasks.push(await this.startDownloadResource(item.id))
          }
        }
        continue
      }

      const dup = this.settingsDb
        .prepare("SELECT id FROM downloads_resources WHERE url = ?")
        .get(rawUrl) as { id: string } | undefined
      if (dup) {
        skipped.push({ url: rawUrl, reason: "该链接已在索引库中" })
        continue
      }

      let title = extractFilenameFromUrl(rawUrl)
      let sizeBytes: number | null = null
      let description = ""
      if (platform === "direct" && shouldProbe) {
        const probed = await this.probeDirectUrl(rawUrl)
        if (probed.filename) title = probed.filename
        if (probed.sizeBytes !== null) sizeBytes = probed.sizeBytes
        if (probed.contentType) {
          description = `Content-Type: ${probed.contentType}`
        }
      }

      const id = randomUUID()
      const now = nowIso()
      const kind = inferDownloadResourceKind(platform, rawUrl)

      this.settingsDb
        .prepare(
          `INSERT INTO downloads_resources (
            id, group_id, platform, kind, title, author, url, description,
            size_bytes, status, tags_json, notes, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, '', ?, ?, ?, 'indexed', ?, ?, ?, ?)`
        )
        .run(
          id,
          input.groupId ?? null,
          platform,
          kind,
          title,
          rawUrl,
          description,
          sizeBytes,
          JSON.stringify(tags),
          notes,
          now,
          now
        )

      const item = this.getResource(id)
      if (item) {
        created.push(item)
        if (input.autoDownload) {
          tasks.push(await this.startDownloadResource(item.id))
        }
      }
    }

    return { created, skipped, tasks }
  }

  addTorrentFile(options: {
    buffer: Buffer
    originalName: string
    groupId?: string | null
    tags?: string[]
    notes?: string
  }): { item: DownloadResource; duplicate: boolean } {
    if (options.groupId && !this.getGroup(options.groupId)) {
      throw new Error("目标分组不存在")
    }
    const parsed = parseTorrentBuffer(options.buffer)
    const existing = this.settingsDb
      .prepare("SELECT id FROM downloads_resources WHERE info_hash = ?")
      .get(parsed.infoHash) as { id: string } | undefined
    if (existing) {
      const item = this.getResource(existing.id)
      if (item) return { item, duplicate: true }
    }

    const id = randomUUID()
    const torrentPath = path.join(
      this.torrentsDir,
      `${parsed.infoHash}.torrent`
    )
    writeFileSync(torrentPath, options.buffer)

    const tags = [
      ...new Set((options.tags ?? []).map((t) => t.trim()).filter(Boolean)),
    ]
    const now = nowIso()
    this.settingsDb
      .prepare(
        `INSERT INTO downloads_resources (
          id, group_id, platform, kind, external_id, title, author, url,
          description, size_bytes, published_at, status, info_hash, magnet_uri,
          torrent_path, torrent_files_json, trackers_json, tags_json, notes,
          raw_meta_json, created_at, updated_at
        ) VALUES (?, ?, 'torrent', 'torrent', ?, ?, '', ?, ?, ?, ?, 'indexed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        options.groupId ?? null,
        parsed.infoHash,
        parsed.name || options.originalName.replace(/\.torrent$/i, ""),
        parsed.magnetUri,
        parsed.comment ?? "",
        parsed.totalSize,
        parsed.createdAt,
        parsed.infoHash,
        parsed.magnetUri,
        torrentPath,
        JSON.stringify(parsed.files),
        JSON.stringify(parsed.trackers),
        JSON.stringify(tags),
        options.notes?.trim() ?? "",
        JSON.stringify({
          originalName: options.originalName,
          fileCount: parsed.files.length,
        }),
        now,
        now
      )

    const item = this.getResource(id)
    if (!item) throw new Error("写入种子索引后读取失败")
    return { item, duplicate: false }
  }

  updateResource(
    id: string,
    input: UpdateDownloadResourceBody
  ): DownloadResource {
    const existing = this.getResource(id)
    if (!existing) throw new Error("资源不存在")
    if (
      input.groupId !== undefined &&
      input.groupId !== null &&
      !this.getGroup(input.groupId)
    ) {
      throw new Error("目标分组不存在")
    }

    const title =
      input.title !== undefined ? input.title.trim() : existing.title
    if (!title) throw new Error("资源标题不能为空")
    const author =
      input.author !== undefined ? input.author.trim() : existing.author
    const groupId =
      input.groupId !== undefined ? input.groupId : existing.groupId
    const tags =
      input.tags !== undefined
        ? [...new Set(input.tags.map((t) => t.trim()).filter(Boolean))]
        : existing.tags
    const notes = input.notes !== undefined ? input.notes : existing.notes
    const status = input.status ?? existing.status

    this.settingsDb
      .prepare(
        `UPDATE downloads_resources
         SET title = ?, author = ?, group_id = ?, tags_json = ?, notes = ?, status = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        title,
        author,
        groupId,
        JSON.stringify(tags),
        notes,
        status,
        nowIso(),
        id
      )

    const updated = this.getResource(id)
    if (!updated) throw new Error("更新资源后读取失败")
    return updated
  }

  deleteResource(
    id: string,
    deleteLocalFile = false
  ): { deletedFile: boolean } {
    const row = this.getResourceRow(id)
    if (!row) throw new Error("资源不存在")

    let deletedFile = false
    if (deleteLocalFile && row.local_path && existsSync(row.local_path)) {
      unlinkSync(row.local_path)
      deletedFile = true
    }
    if (row.torrent_path && existsSync(row.torrent_path)) {
      unlinkSync(row.torrent_path)
    }

    this.settingsDb
      .prepare("DELETE FROM downloads_resources WHERE id = ?")
      .run(id)
    return { deletedFile }
  }

  private async probeDirectUrl(url: string): Promise<{
    filename: string | null
    sizeBytes: number | null
    contentType: string | null
  }> {
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 5000)
      const res = await fetch(url, {
        method: "HEAD",
        signal: controller.signal,
        redirect: "follow",
      })
      clearTimeout(timer)
      const lenRaw = res.headers.get("content-length")
      const len = lenRaw ? Number(lenRaw) : Number.NaN
      const contentDisposition = res.headers.get("content-disposition") ?? ""
      const filenameMatch =
        /filename\*=UTF-8''([^;]+)|filename="?([^";]+)"?/i.exec(
          contentDisposition
        )
      const filename = filenameMatch?.[1]
        ? decodeURIComponent(filenameMatch[1])
        : filenameMatch?.[2]
          ? filenameMatch[2]
          : null
      return {
        filename,
        sizeBytes: Number.isFinite(len) && len >= 0 ? Math.floor(len) : null,
        contentType: res.headers.get("content-type"),
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      logduck.warn(`探测直链响应头失败（${url}）：${detail}`, {
        tag: "downloads",
      })
      return { filename: null, sizeBytes: null, contentType: null }
    }
  }

  // ==================== Cross-Host Sync ====================

  buildSyncSnapshot(): DownloadsSyncSnapshot {
    const groupRows = this.settingsDb
      .prepare("SELECT * FROM downloads_groups ORDER BY id ASC")
      .all() as unknown as GroupRow[]
    const resourceRows = this.settingsDb
      .prepare("SELECT * FROM downloads_resources ORDER BY id ASC")
      .all() as unknown as ResourceRow[]

    const groups: DownloadsSyncGroup[] = groupRows.map((g) => ({
      id: g.id,
      name: g.name,
      platform: g.platform,
      kind: g.kind,
      url: g.url,
      description: g.description,
      saveSubdir: g.save_subdir,
      tags: safeJsonParse<string[]>(g.tags_json, []),
      createdAt: g.created_at,
      updatedAt: g.updated_at,
    }))

    const resources: DownloadsSyncResource[] = resourceRows.map((r) => {
      let torrentBase64: string | null = null
      if (r.torrent_path && existsSync(r.torrent_path)) {
        torrentBase64 = readFileSync(r.torrent_path).toString("base64")
      }
      return {
        id: r.id,
        groupId: r.group_id,
        platform: r.platform,
        kind: r.kind,
        externalId: r.external_id,
        title: r.title,
        author: r.author,
        url: r.url,
        thumbnailUrl: r.thumbnail_url,
        description: r.description,
        durationSec: r.duration_sec,
        sizeBytes: r.size_bytes,
        publishedAt: r.published_at,
        infoHash: r.info_hash,
        magnetUri: r.magnet_uri,
        torrentBase64,
        torrentFiles: safeJsonParse(r.torrent_files_json, []),
        trackers: safeJsonParse(r.trackers_json, []),
        tags: safeJsonParse(r.tags_json, []),
        notes: r.notes,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }
    })

    const digest = computeDownloadsSyncDigest(groups, resources)
    let maxUpdatedMs = 0
    for (const g of groups) {
      const ms = Date.parse(g.updatedAt)
      if (Number.isFinite(ms) && ms > maxUpdatedMs) maxUpdatedMs = ms
    }
    for (const r of resources) {
      const ms = Date.parse(r.updatedAt)
      if (Number.isFinite(ms) && ms > maxUpdatedMs) maxUpdatedMs = ms
    }

    return {
      digest,
      updatedAt: maxUpdatedMs,
      groups,
      resources,
    }
  }

  applySyncSnapshot(
    snapshot: DownloadsSyncSnapshot,
    expectedDigest: string
  ):
    | {
        ok: true
        applied: boolean
        previousDigest: string
        digest: string
        groupCount: number
        resourceCount: number
      }
    | { ok: false; status: 400 | 409; digest: string; message: string } {
    const current = this.buildSyncSnapshot()
    const recomputedIncoming = computeDownloadsSyncDigest(
      snapshot.groups,
      snapshot.resources
    )
    if (recomputedIncoming !== snapshot.digest) {
      return {
        ok: false,
        status: 400,
        digest: current.digest,
        message: "传入的资源索引快照摘要校验失败，已中止写入",
      }
    }
    if (current.digest !== expectedDigest) {
      return {
        ok: false,
        status: 409,
        digest: current.digest,
        message: "目标主机资源索引已被修改（摘要不匹配），已拒绝覆盖",
      }
    }
    if (current.digest === snapshot.digest) {
      return {
        ok: true,
        applied: false,
        previousDigest: current.digest,
        digest: current.digest,
        groupCount: current.groups.length,
        resourceCount: current.resources.length,
      }
    }

    // 保留本机已下载状态与本地文件路径，同步绝不覆盖本机落盘状态
    const existingRows = this.settingsDb
      .prepare(
        "SELECT id, info_hash, url, status, local_path, downloaded_at FROM downloads_resources"
      )
      .all() as Array<{
      id: string
      info_hash: string | null
      url: string
      status: DownloadResourceStatus
      local_path: string | null
      downloaded_at: string | null
    }>
    const localStateById = new Map(existingRows.map((r) => [r.id, r]))
    const localStateByHash = new Map(
      existingRows
        .filter((r): r is typeof r & { info_hash: string } =>
          Boolean(r.info_hash)
        )
        .map((r) => [r.info_hash, r])
    )
    const localStateByUrl = new Map(existingRows.map((r) => [r.url, r]))

    const existingGroupSync = this.settingsDb
      .prepare(
        "SELECT id, last_synced_at, sync_status, sync_error FROM downloads_groups"
      )
      .all() as Array<{
      id: string
      last_synced_at: string | null
      sync_status: "idle" | "syncing" | "ok" | "error"
      sync_error: string | null
    }>
    const localGroupState = new Map(existingGroupSync.map((g) => [g.id, g]))

    // 先把传入的 .torrent 文件写盘（只写索引种子，绝不触发下载）
    const torrentPathByResourceId = new Map<string, string>()
    for (const r of snapshot.resources) {
      if (r.torrentBase64 && r.infoHash) {
        const safeHash = r.infoHash.replace(/[^0-9a-fA-F]/g, "").toLowerCase()
        if (safeHash.length >= 32) {
          const targetPath = path.join(this.torrentsDir, `${safeHash}.torrent`)
          writeFileSync(targetPath, Buffer.from(r.torrentBase64, "base64"))
          torrentPathByResourceId.set(r.id, targetPath)
        }
      }
    }

    this.settingsDb.exec("BEGIN")
    try {
      this.settingsDb.prepare("DELETE FROM downloads_resources").run()
      this.settingsDb.prepare("DELETE FROM downloads_groups").run()

      const insertGroup = this.settingsDb.prepare(
        `INSERT INTO downloads_groups (
          id, name, platform, kind, url, description, save_subdir, tags_json,
          last_synced_at, sync_status, sync_error, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      for (const g of snapshot.groups) {
        const prev = localGroupState.get(g.id)
        insertGroup.run(
          g.id,
          g.name,
          g.platform,
          g.kind,
          g.url,
          g.description,
          g.saveSubdir,
          JSON.stringify(g.tags),
          prev?.last_synced_at ?? null,
          prev?.sync_status ?? "idle",
          prev?.sync_error ?? null,
          g.createdAt,
          g.updatedAt
        )
      }

      const insertResource = this.settingsDb.prepare(
        `INSERT INTO downloads_resources (
          id, group_id, platform, kind, external_id, title, author, url,
          thumbnail_url, description, duration_sec, size_bytes, published_at,
          status, local_path, info_hash, magnet_uri, torrent_path,
          torrent_files_json, trackers_json, tags_json, notes,
          downloaded_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      for (const r of snapshot.resources) {
        const prev =
          localStateById.get(r.id) ??
          (r.infoHash ? localStateByHash.get(r.infoHash) : undefined) ??
          localStateByUrl.get(r.url)
        const hasLocalFile =
          prev?.status === "downloaded" &&
          prev.local_path !== null &&
          existsSync(prev.local_path)
        const status: DownloadResourceStatus = hasLocalFile
          ? "downloaded"
          : "indexed"
        const localPath = hasLocalFile ? prev.local_path : null
        const downloadedAt = hasLocalFile ? prev.downloaded_at : null
        const torrentPath = torrentPathByResourceId.get(r.id) ?? null

        insertResource.run(
          r.id,
          r.groupId,
          r.platform,
          r.kind,
          r.externalId,
          r.title,
          r.author,
          r.url,
          r.thumbnailUrl,
          r.description,
          r.durationSec,
          r.sizeBytes,
          r.publishedAt,
          status,
          localPath,
          r.infoHash,
          r.magnetUri,
          torrentPath,
          JSON.stringify(r.torrentFiles),
          JSON.stringify(r.trackers),
          JSON.stringify(r.tags),
          r.notes,
          downloadedAt,
          r.createdAt,
          r.updatedAt
        )
      }
      this.settingsDb.exec("COMMIT")
    } catch (error) {
      this.settingsDb.exec("ROLLBACK")
      throw error
    }

    const updated = this.buildSyncSnapshot()
    return {
      ok: true,
      applied: true,
      previousDigest: current.digest,
      digest: updated.digest,
      groupCount: updated.groups.length,
      resourceCount: updated.resources.length,
    }
  }

  // ==================== Tasks ====================

  listTasks(limit = 100): DownloadTask[] {
    const rows = this.cacheDb
      .prepare("SELECT * FROM downloads_tasks ORDER BY created_at DESC LIMIT ?")
      .all(Math.max(1, Math.min(500, limit))) as unknown as TaskRow[]
    return rows.map(rowToTask)
  }

  getTask(id: string): DownloadTask | null {
    const row = this.cacheDb
      .prepare("SELECT * FROM downloads_tasks WHERE id = ?")
      .get(id) as TaskRow | undefined
    return row ? rowToTask(row) : null
  }

  private createTask(input: {
    kind: DownloadTaskKind
    targetType: "group" | "resource"
    targetId: string
    title: string
    platform: DownloadPlatform
    engine: string
  }): DownloadTask {
    const id = randomUUID()
    const now = nowIso()
    this.cacheDb
      .prepare(
        `INSERT INTO downloads_tasks (
          id, kind, target_type, target_id, title, platform, engine, status,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?)`
      )
      .run(
        id,
        input.kind,
        input.targetType,
        input.targetId,
        input.title,
        input.platform,
        input.engine,
        now,
        now
      )
    const task = this.getTask(id)
    if (!task) throw new Error("创建任务失败")
    return task
  }

  private updateTask(
    id: string,
    patch: Partial<{
      status: DownloadTaskStatus
      progress: number | null
      speedText: string
      etaText: string
      downloadedBytes: number | null
      totalBytes: number | null
      outputPath: string | null
      error: string | null
      logLine: string
      startedAt: string
      finishedAt: string
    }>
  ): void {
    const current = this.cacheDb
      .prepare("SELECT * FROM downloads_tasks WHERE id = ?")
      .get(id) as TaskRow | undefined
    if (!current) return
    const logTail = patch.logLine
      ? appendLog(current.log_tail, patch.logLine)
      : current.log_tail
    this.cacheDb
      .prepare(
        `UPDATE downloads_tasks
         SET status = ?, progress = ?, speed_text = ?, eta_text = ?,
             downloaded_bytes = ?, total_bytes = ?, output_path = ?,
             error = ?, log_tail = ?, started_at = ?, finished_at = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        patch.status ?? current.status,
        patch.progress !== undefined ? patch.progress : current.progress,
        patch.speedText ?? current.speed_text,
        patch.etaText ?? current.eta_text,
        patch.downloadedBytes !== undefined
          ? patch.downloadedBytes
          : current.downloaded_bytes,
        patch.totalBytes !== undefined ? patch.totalBytes : current.total_bytes,
        patch.outputPath !== undefined ? patch.outputPath : current.output_path,
        patch.error !== undefined ? patch.error : current.error,
        logTail,
        patch.startedAt ?? current.started_at,
        patch.finishedAt ?? current.finished_at,
        nowIso(),
        id
      )
  }

  cancelTask(id: string): DownloadTask {
    const task = this.getTask(id)
    if (!task) throw new Error("任务不存在")
    const handle = this.running.get(id)
    if (handle) {
      handle.cancel()
      this.running.delete(id)
    }
    if (task.status === "queued" || task.status === "running") {
      const now = nowIso()
      this.updateTask(id, {
        status: "cancelled",
        error: "用户已取消",
        finishedAt: now,
        logLine: "[hostdeck] 任务已被用户取消",
      })
      if (task.targetType === "resource") {
        this.settingsDb
          .prepare(
            `UPDATE downloads_resources
             SET status = 'indexed', updated_at = ?
             WHERE id = ? AND status IN ('queued', 'downloading')`
          )
          .run(now, task.targetId)
      } else {
        this.settingsDb
          .prepare(
            "UPDATE downloads_groups SET sync_status = 'idle', updated_at = ? WHERE id = ?"
          )
          .run(now, task.targetId)
      }
    }
    return this.getTask(id) ?? task
  }

  clearFinishedTasks(): number {
    const res = this.cacheDb
      .prepare(
        "DELETE FROM downloads_tasks WHERE status IN ('completed', 'failed', 'cancelled')"
      )
      .run()
    return Number(res.changes)
  }

  // ==================== Sync / Index Group ====================

  async syncGroup(groupId: string): Promise<DownloadTask> {
    const group = this.getGroup(groupId)
    if (!group) throw new Error("分组不存在")
    if (!group.url) throw new Error("该分组未设置主页/合集链接，无法同步")

    const engines = await this.getEngines()
    const settings = this.getSettings()

    if (group.platform === "douyin") {
      const douyinEngine = engines.find((e) => e.id === "douyin-downloader")
      if (!douyinEngine?.available) {
        throw new Error(
          `抖音不能使用 yt-dlp 或 API 直连；未找到 douyin-downloader（${settings.douyinDownloaderDir}）`
        )
      }
      const task = this.createTask({
        kind: "sync_douyin_group",
        targetType: "group",
        targetId: group.id,
        title: `抖音采集：${group.name}`,
        platform: "douyin",
        engine: "douyin-downloader",
      })
      void this.runDouyinSyncTask(task.id, group, settings)
      return task
    }

    if (
      group.platform === "bilibili" ||
      group.platform === "youtube" ||
      group.platform === "direct"
    ) {
      const ytdlp = engines.find((e) => e.id === "yt-dlp")
      if (!ytdlp?.available) {
        throw new Error("未检测到 yt-dlp，请先执行 brew install yt-dlp")
      }
      const task = this.createTask({
        kind: "index_group",
        targetType: "group",
        targetId: group.id,
        title: `索引分组：${group.name}`,
        platform: group.platform,
        engine: "yt-dlp",
      })
      void this.runYtdlpIndexTask(task.id, group, settings)
      return task
    }

    throw new Error(
      `暂不支持自动同步「${group.platform}」类型的分组，请手动添加链接或上传种子`
    )
  }

  private async runYtdlpIndexTask(
    taskId: string,
    group: DownloadGroup,
    settings: DownloadSettings
  ): Promise<void> {
    if (!group.url) return
    const now = nowIso()
    this.updateTask(taskId, {
      status: "running",
      startedAt: now,
      logLine: `[yt-dlp] 开始拉取列表元数据：${group.url}`,
    })
    this.settingsDb
      .prepare(
        "UPDATE downloads_groups SET sync_status = 'syncing', sync_error = NULL, updated_at = ? WHERE id = ?"
      )
      .run(now, group.id)

    const args = [
      "--flat-playlist",
      "--dump-single-json",
      "--no-warnings",
      "--ignore-errors",
      ...splitCliArgs(settings.ytdlpExtraArgs),
      group.url,
    ]

    try {
      const { stdout, stderr } = await this.execCancellable(
        taskId,
        "yt-dlp",
        args
      )
      const parsed = JSON.parse(stdout) as YtdlpFlatOutput
      const entries: YtdlpFlatEntry[] = Array.isArray(parsed.entries)
        ? parsed.entries.filter((e): e is YtdlpFlatEntry => Boolean(e))
        : [parsed]

      let inserted = 0
      let updated = 0
      const ts = nowIso()
      this.settingsDb.exec("BEGIN")
      try {
        for (const entry of entries) {
          const itemUrl = normalizeYtdlpEntryUrl(
            group.platform,
            entry,
            group.url
          )
          const externalId = entry.id !== undefined ? String(entry.id) : null
          const title = entry.title?.trim() || externalId || itemUrl
          const author =
            entry.uploader ??
            entry.channel ??
            parsed.uploader ??
            parsed.channel ??
            ""
          const thumbnail =
            entry.thumbnail ??
            entry.thumbnails?.[entry.thumbnails.length - 1]?.url ??
            null
          const sizeBytes = entry.filesize ?? entry.filesize_approx ?? null
          const durationSec =
            typeof entry.duration === "number" ? entry.duration : null
          const publishedAt = parseUploadDate(entry.upload_date)

          const existing = externalId
            ? (this.settingsDb
                .prepare(
                  "SELECT id FROM downloads_resources WHERE platform = ? AND external_id = ?"
                )
                .get(group.platform, externalId) as { id: string } | undefined)
            : (this.settingsDb
                .prepare("SELECT id FROM downloads_resources WHERE url = ?")
                .get(itemUrl) as { id: string } | undefined)

          if (existing) {
            this.settingsDb
              .prepare(
                `UPDATE downloads_resources
                 SET group_id = COALESCE(group_id, ?), title = ?, author = ?,
                     thumbnail_url = COALESCE(?, thumbnail_url),
                     duration_sec = COALESCE(?, duration_sec),
                     size_bytes = COALESCE(?, size_bytes),
                     published_at = COALESCE(?, published_at),
                     updated_at = ?
                 WHERE id = ?`
              )
              .run(
                group.id,
                title,
                author,
                thumbnail,
                durationSec,
                sizeBytes,
                publishedAt,
                ts,
                existing.id
              )
            updated += 1
          } else {
            this.settingsDb
              .prepare(
                `INSERT INTO downloads_resources (
                  id, group_id, platform, kind, external_id, title, author, url,
                  thumbnail_url, description, duration_sec, size_bytes, published_at,
                  status, raw_meta_json, created_at, updated_at
                ) VALUES (?, ?, ?, 'video', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'indexed', ?, ?, ?)`
              )
              .run(
                randomUUID(),
                group.id,
                group.platform,
                externalId,
                title,
                author,
                itemUrl,
                thumbnail,
                entry.description ?? "",
                durationSec,
                sizeBytes,
                publishedAt,
                JSON.stringify(entry),
                ts,
                ts
              )
            inserted += 1
          }
        }
        this.settingsDb.exec("COMMIT")
      } catch (err) {
        this.settingsDb.exec("ROLLBACK")
        throw err
      }

      const doneAt = nowIso()
      this.settingsDb
        .prepare(
          "UPDATE downloads_groups SET sync_status = 'ok', sync_error = NULL, last_synced_at = ?, updated_at = ? WHERE id = ?"
        )
        .run(doneAt, doneAt, group.id)
      this.updateTask(taskId, {
        status: "completed",
        progress: 100,
        finishedAt: doneAt,
        logLine: `[yt-dlp] 索引完成：新增 ${inserted} 条，更新 ${updated} 条${stderr ? `\n${stderr.slice(0, 500)}` : ""}`,
      })
    } catch (error) {
      if (this.getTask(taskId)?.status === "cancelled") return
      const msg = error instanceof Error ? error.message : String(error)
      const doneAt = nowIso()
      this.settingsDb
        .prepare(
          "UPDATE downloads_groups SET sync_status = 'error', sync_error = ?, updated_at = ? WHERE id = ?"
        )
        .run(msg, doneAt, group.id)
      this.updateTask(taskId, {
        status: "failed",
        error: msg,
        finishedAt: doneAt,
        logLine: `[yt-dlp] 索引失败：${msg}`,
      })
    } finally {
      this.running.delete(taskId)
    }
  }

  private async runDouyinSyncTask(
    taskId: string,
    group: DownloadGroup,
    settings: DownloadSettings
  ): Promise<void> {
    if (!group.url) return
    const now = nowIso()
    this.updateTask(taskId, {
      status: "running",
      startedAt: now,
      logLine:
        "[douyin] 调用 ~/workspace/douyin-downloader：已按规范走浏览器兜底采集，Chromium 弹出后请扫码登录（最长等待 900s）",
    })
    this.settingsDb
      .prepare(
        "UPDATE downloads_groups SET sync_status = 'syncing', sync_error = NULL, updated_at = ? WHERE id = ?"
      )
      .run(now, group.id)

    try {
      await this.execCancellable(
        taskId,
        path.join(settings.douyinDownloaderDir, "run.sh"),
        [group.url],
        { cwd: settings.douyinDownloaderDir }
      )
      await this.execCancellable(
        taskId,
        path.join(settings.douyinDownloaderDir, ".venv/bin/python"),
        ["run.py", "-c", "config.yml", "--show-warnings"],
        { cwd: settings.douyinDownloaderDir },
        (line) => this.updateTask(taskId, { logLine: line })
      )
      const imported = this.importDouyinManifest(group.id)
      const doneAt = nowIso()
      this.settingsDb
        .prepare(
          "UPDATE downloads_groups SET sync_status = 'ok', sync_error = NULL, last_synced_at = ?, updated_at = ? WHERE id = ?"
        )
        .run(doneAt, doneAt, group.id)
      this.updateTask(taskId, {
        status: "completed",
        progress: 100,
        finishedAt: doneAt,
        logLine: `[douyin] 采集结束，已从 manifest 同步：新增 ${imported.inserted} 条，更新 ${imported.updated} 条`,
      })
    } catch (error) {
      if (this.getTask(taskId)?.status === "cancelled") return
      const msg = error instanceof Error ? error.message : String(error)
      const doneAt = nowIso()
      this.settingsDb
        .prepare(
          "UPDATE downloads_groups SET sync_status = 'error', sync_error = ?, updated_at = ? WHERE id = ?"
        )
        .run(msg, doneAt, group.id)
      this.updateTask(taskId, {
        status: "failed",
        error: msg,
        finishedAt: doneAt,
        logLine: `[douyin] 失败：${msg}`,
      })
    } finally {
      this.running.delete(taskId)
    }
  }

  // ==================== Download Resource ====================

  async startDownloadResource(resourceId: string): Promise<DownloadTask> {
    const row = this.getResourceRow(resourceId)
    if (!row) throw new Error("资源不存在")

    const engines = await this.getEngines()
    const settings = this.getSettings()
    const groupSubdir = row.group_id
      ? (this.getGroup(row.group_id)?.saveSubdir ?? "")
      : ""
    const destDir = groupSubdir
      ? path.join(settings.downloadDir, groupSubdir)
      : settings.downloadDir

    if (row.platform === "douyin") {
      const douyinEngine = engines.find((e) => e.id === "douyin-downloader")
      if (!douyinEngine?.available) {
        throw new Error(
          `抖音不支持 yt-dlp 或直连下载；未找到 douyin-downloader（${settings.douyinDownloaderDir}）`
        )
      }
      const task = this.createTask({
        kind: "download_resource",
        targetType: "resource",
        targetId: row.id,
        title: row.title,
        platform: row.platform,
        engine: "douyin-downloader",
      })
      this.settingsDb
        .prepare(
          "UPDATE downloads_resources SET status = 'queued', updated_at = ? WHERE id = ?"
        )
        .run(nowIso(), row.id)
      void this.runDouyinSingleDownload(task.id, row.id, row.url, settings)
      return task
    }

    if (row.platform === "torrent" || row.platform === "magnet") {
      const aria2 = engines.find((e) => e.id === "aria2c")
      if (!aria2?.available) {
        throw new Error(
          "当前未安装 BT 下载引擎（aria2c）。种子与磁力已安全保存在本地索引中（零占用），如需下载请先执行 `brew install aria2`，或直接复制磁力链接 / 导出 .torrent 文件交给外部下载器。"
        )
      }
      const task = this.createTask({
        kind: "download_resource",
        targetType: "resource",
        targetId: row.id,
        title: row.title,
        platform: row.platform,
        engine: "aria2c",
      })
      this.settingsDb
        .prepare(
          "UPDATE downloads_resources SET status = 'queued', updated_at = ? WHERE id = ?"
        )
        .run(nowIso(), row.id)
      void this.runAria2DownloadTask(task.id, row, destDir)
      return task
    }

    if (row.platform === "direct") {
      const task = this.createTask({
        kind: "download_resource",
        targetType: "resource",
        targetId: row.id,
        title: row.title,
        platform: row.platform,
        engine: "http",
      })
      this.settingsDb
        .prepare(
          "UPDATE downloads_resources SET status = 'queued', updated_at = ? WHERE id = ?"
        )
        .run(nowIso(), row.id)
      void this.runDirectDownloadTask(task.id, row, destDir)
      return task
    }

    const ytdlp = engines.find((e) => e.id === "yt-dlp")
    if (!ytdlp?.available) {
      throw new Error("未检测到 yt-dlp，请先执行 brew install yt-dlp")
    }
    const task = this.createTask({
      kind: "download_resource",
      targetType: "resource",
      targetId: row.id,
      title: row.title,
      platform: row.platform,
      engine: "yt-dlp",
    })
    this.settingsDb
      .prepare(
        "UPDATE downloads_resources SET status = 'queued', updated_at = ? WHERE id = ?"
      )
      .run(nowIso(), row.id)
    void this.runYtdlpDownloadTask(task.id, row, destDir, settings)
    return task
  }

  private async runDouyinSingleDownload(
    taskId: string,
    resourceId: string,
    url: string,
    settings: DownloadSettings
  ): Promise<void> {
    const now = nowIso()
    this.updateTask(taskId, {
      status: "running",
      startedAt: now,
      logLine:
        "[douyin] 已写入链接到 douyin-downloader，等待浏览器扫码登录并下载…",
    })
    this.settingsDb
      .prepare(
        "UPDATE downloads_resources SET status = 'downloading', updated_at = ? WHERE id = ?"
      )
      .run(now, resourceId)

    try {
      await this.execCancellable(
        taskId,
        path.join(settings.douyinDownloaderDir, "run.sh"),
        [url],
        { cwd: settings.douyinDownloaderDir }
      )
      await this.execCancellable(
        taskId,
        path.join(settings.douyinDownloaderDir, ".venv/bin/python"),
        ["run.py", "-c", "config.yml", "--show-warnings"],
        { cwd: settings.douyinDownloaderDir },
        (line) => this.updateTask(taskId, { logLine: line })
      )
      this.importDouyinManifest(null)
      const doneAt = nowIso()
      this.settingsDb
        .prepare(
          "UPDATE downloads_resources SET status = 'downloaded', downloaded_at = ?, updated_at = ? WHERE id = ?"
        )
        .run(doneAt, doneAt, resourceId)
      this.updateTask(taskId, {
        status: "completed",
        progress: 100,
        finishedAt: doneAt,
      })
    } catch (error) {
      if (this.getTask(taskId)?.status === "cancelled") return
      const msg = error instanceof Error ? error.message : String(error)
      const doneAt = nowIso()
      this.settingsDb
        .prepare(
          "UPDATE downloads_resources SET status = 'failed', updated_at = ? WHERE id = ?"
        )
        .run(doneAt, resourceId)
      this.updateTask(taskId, {
        status: "failed",
        error: msg,
        finishedAt: doneAt,
        logLine: msg,
      })
    } finally {
      this.running.delete(taskId)
    }
  }

  private async runYtdlpDownloadTask(
    taskId: string,
    row: ResourceRow,
    destDir: string,
    settings: DownloadSettings
  ): Promise<void> {
    mkdirSync(destDir, { recursive: true })
    const now = nowIso()
    this.updateTask(taskId, {
      status: "running",
      startedAt: now,
      outputPath: destDir,
      logLine: `[yt-dlp] 开始下载到 ${destDir}`,
    })
    this.settingsDb
      .prepare(
        "UPDATE downloads_resources SET status = 'downloading', updated_at = ? WHERE id = ?"
      )
      .run(now, row.id)

    const args = [
      "--newline",
      "--progress",
      "--no-color",
      "-P",
      destDir,
      "-o",
      "%(title).100B [%(id)s].%(ext)s",
      ...splitCliArgs(settings.ytdlpExtraArgs),
      row.url,
    ]

    let detectedFile: string | null = null
    try {
      await this.execCancellable(taskId, "yt-dlp", args, {}, (line) => {
        const p = parseYtdlpProgressLine(line)
        if (p.destination) detectedFile = p.destination
        if (
          p.progress !== undefined ||
          p.speedText ||
          p.etaText ||
          p.destination
        ) {
          this.updateTask(taskId, {
            ...(p.progress !== undefined ? { progress: p.progress } : {}),
            ...(p.speedText ? { speedText: p.speedText } : {}),
            ...(p.etaText ? { etaText: p.etaText } : {}),
            ...(p.destination ? { outputPath: p.destination } : {}),
          })
        } else if (line.trim()) {
          this.updateTask(taskId, { logLine: line })
        }
      })

      const finalPath =
        detectedFile && existsSync(detectedFile) ? detectedFile : destDir
      const sizeBytes =
        detectedFile &&
        existsSync(detectedFile) &&
        statSync(detectedFile).isFile()
          ? statSync(detectedFile).size
          : row.size_bytes
      const doneAt = nowIso()
      this.settingsDb
        .prepare(
          `UPDATE downloads_resources
           SET status = 'downloaded', local_path = ?, size_bytes = COALESCE(?, size_bytes),
               downloaded_at = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(finalPath, sizeBytes, doneAt, doneAt, row.id)
      this.updateTask(taskId, {
        status: "completed",
        progress: 100,
        outputPath: finalPath,
        finishedAt: doneAt,
        logLine: `[yt-dlp] 下载完成：${finalPath}`,
      })
    } catch (error) {
      if (this.getTask(taskId)?.status === "cancelled") return
      const msg = error instanceof Error ? error.message : String(error)
      const doneAt = nowIso()
      this.settingsDb
        .prepare(
          "UPDATE downloads_resources SET status = 'failed', updated_at = ? WHERE id = ?"
        )
        .run(doneAt, row.id)
      this.updateTask(taskId, {
        status: "failed",
        error: msg,
        finishedAt: doneAt,
        logLine: `[yt-dlp] 下载失败：${msg}`,
      })
    } finally {
      this.running.delete(taskId)
    }
  }

  private async runAria2DownloadTask(
    taskId: string,
    row: ResourceRow,
    destDir: string
  ): Promise<void> {
    mkdirSync(destDir, { recursive: true })
    const target =
      row.torrent_path && existsSync(row.torrent_path)
        ? row.torrent_path
        : (row.magnet_uri ?? row.url)
    const now = nowIso()
    this.updateTask(taskId, {
      status: "running",
      startedAt: now,
      outputPath: destDir,
      logLine: `[aria2c] 开始下载到 ${destDir}`,
    })
    this.settingsDb
      .prepare(
        "UPDATE downloads_resources SET status = 'downloading', updated_at = ? WHERE id = ?"
      )
      .run(now, row.id)

    try {
      await this.execCancellable(
        taskId,
        "aria2c",
        [
          "--seed-time=0",
          "--summary-interval=1",
          "--console-log-level=notice",
          "-d",
          destDir,
          target,
        ],
        {},
        (line) => {
          const p = parseAria2ProgressLine(line)
          if (p.progress !== undefined || p.speedText || p.etaText) {
            this.updateTask(taskId, {
              ...(p.progress !== undefined ? { progress: p.progress } : {}),
              ...(p.speedText ? { speedText: p.speedText } : {}),
              ...(p.etaText ? { etaText: p.etaText } : {}),
            })
          } else if (line.trim()) {
            this.updateTask(taskId, { logLine: line })
          }
        }
      )
      const doneAt = nowIso()
      this.settingsDb
        .prepare(
          "UPDATE downloads_resources SET status = 'downloaded', local_path = ?, downloaded_at = ?, updated_at = ? WHERE id = ?"
        )
        .run(destDir, doneAt, doneAt, row.id)
      this.updateTask(taskId, {
        status: "completed",
        progress: 100,
        outputPath: destDir,
        finishedAt: doneAt,
        logLine: `[aria2c] 下载完成：${destDir}`,
      })
    } catch (error) {
      if (this.getTask(taskId)?.status === "cancelled") return
      const msg = error instanceof Error ? error.message : String(error)
      const doneAt = nowIso()
      this.settingsDb
        .prepare(
          "UPDATE downloads_resources SET status = 'failed', updated_at = ? WHERE id = ?"
        )
        .run(doneAt, row.id)
      this.updateTask(taskId, {
        status: "failed",
        error: msg,
        finishedAt: doneAt,
        logLine: `[aria2c] 下载失败：${msg}`,
      })
    } finally {
      this.running.delete(taskId)
    }
  }

  private async runDirectDownloadTask(
    taskId: string,
    row: ResourceRow,
    destDir: string
  ): Promise<void> {
    mkdirSync(destDir, { recursive: true })
    const filename = sanitizeDownloadFilename(
      row.title || extractFilenameFromUrl(row.url)
    )
    const finalPath = path.join(destDir, filename)
    const partPath = `${finalPath}.part`
    const controller = new AbortController()
    this.running.set(taskId, { cancel: () => controller.abort() })

    const startedAt = nowIso()
    this.updateTask(taskId, {
      status: "running",
      startedAt,
      outputPath: finalPath,
      logLine: `[http] 开始下载：${row.url}`,
    })
    this.settingsDb
      .prepare(
        "UPDATE downloads_resources SET status = 'downloading', updated_at = ? WHERE id = ?"
      )
      .run(startedAt, row.id)

    try {
      const res = await fetch(row.url, {
        signal: controller.signal,
        redirect: "follow",
      })
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`)
      }
      if (!res.body) {
        throw new Error("响应体为空")
      }

      const lenHeader = res.headers.get("content-length")
      const totalBytes = lenHeader ? Number(lenHeader) : null
      const writer = createWriteStream(partPath)
      const readable = Readable.fromWeb(
        res.body as NodeReadableStream<Uint8Array>
      )

      let downloadedBytes = 0
      let lastReportAt = Date.now()
      let lastBytes = 0

      await new Promise<void>((resolvePromise, rejectPromise) => {
        const onAbort = () => {
          readable.destroy(new Error("用户已取消"))
          writer.destroy()
        }
        controller.signal.addEventListener("abort", onAbort, { once: true })

        readable.on("data", (chunk: Buffer) => {
          downloadedBytes += chunk.length
          const nowMs = Date.now()
          if (nowMs - lastReportAt >= 300) {
            const elapsedSec = (nowMs - lastReportAt) / 1000
            const speedBps =
              (downloadedBytes - lastBytes) / Math.max(elapsedSec, 0.001)
            const speedMb = speedBps / (1024 * 1024)
            const progress =
              totalBytes && totalBytes > 0
                ? Math.min(100, (downloadedBytes / totalBytes) * 100)
                : null
            const etaSec =
              totalBytes && speedBps > 0
                ? Math.max(0, (totalBytes - downloadedBytes) / speedBps)
                : null
            this.updateTask(taskId, {
              progress,
              downloadedBytes,
              totalBytes,
              speedText:
                speedMb >= 1
                  ? `${speedMb.toFixed(1)} MB/s`
                  : `${(speedBps / 1024).toFixed(0)} KB/s`,
              etaText: etaSec !== null ? formatDownloadDuration(etaSec) : "",
            })
            lastReportAt = nowMs
            lastBytes = downloadedBytes
          }
        })

        readable.on("error", rejectPromise)
        writer.on("error", rejectPromise)
        writer.on("finish", () => {
          controller.signal.removeEventListener("abort", onAbort)
          resolvePromise()
        })
        readable.pipe(writer)
      })

      renameSync(partPath, finalPath)
      const doneAt = nowIso()
      this.settingsDb
        .prepare(
          `UPDATE downloads_resources
           SET status = 'downloaded', local_path = ?, size_bytes = ?, downloaded_at = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(finalPath, downloadedBytes, doneAt, doneAt, row.id)
      this.updateTask(taskId, {
        status: "completed",
        progress: 100,
        downloadedBytes,
        totalBytes: totalBytes ?? downloadedBytes,
        outputPath: finalPath,
        finishedAt: doneAt,
        logLine: `[http] 下载完成：${finalPath}`,
      })
    } catch (error) {
      if (existsSync(partPath)) {
        try {
          unlinkSync(partPath)
        } catch {
          // 忽略临时文件清理异常
        }
      }
      if (
        controller.signal.aborted ||
        this.getTask(taskId)?.status === "cancelled"
      ) {
        return
      }
      const msg = error instanceof Error ? error.message : String(error)
      const doneAt = nowIso()
      this.settingsDb
        .prepare(
          "UPDATE downloads_resources SET status = 'failed', updated_at = ? WHERE id = ?"
        )
        .run(doneAt, row.id)
      this.updateTask(taskId, {
        status: "failed",
        error: msg,
        finishedAt: doneAt,
        logLine: `[http] 下载失败：${msg}`,
      })
    } finally {
      this.running.delete(taskId)
    }
  }

  private execCancellable(
    taskId: string,
    cmd: string,
    args: string[],
    options: { cwd?: string } = {},
    onLine?: (line: string) => void
  ): Promise<{ stdout: string; stderr: string }> {
    return new Promise((resolvePromise, rejectPromise) => {
      const child: ChildProcess = spawn(cmd, args, {
        cwd: options.cwd,
        stdio: ["ignore", "pipe", "pipe"],
      })
      this.running.set(taskId, {
        cancel: () => {
          child.kill("SIGTERM")
        },
      })

      let stdout = ""
      let stderr = ""
      let stdoutLineBuf = ""
      let stderrLineBuf = ""

      child.stdout?.on("data", (chunk: Buffer) => {
        const text = chunk.toString("utf8")
        stdout += text
        if (onLine) {
          stdoutLineBuf += text
          const lines = stdoutLineBuf.split(/\r?\n|\r/)
          stdoutLineBuf = lines.pop() ?? ""
          for (const line of lines) {
            if (line.trim()) onLine(line)
          }
        }
      })

      child.stderr?.on("data", (chunk: Buffer) => {
        const text = chunk.toString("utf8")
        stderr += text
        if (onLine) {
          stderrLineBuf += text
          const lines = stderrLineBuf.split(/\r?\n|\r/)
          stderrLineBuf = lines.pop() ?? ""
          for (const line of lines) {
            if (line.trim()) onLine(line)
          }
        }
      })

      child.on("error", (err) => {
        rejectPromise(err)
      })

      child.on("close", (code, signal) => {
        if (onLine && stdoutLineBuf.trim()) onLine(stdoutLineBuf)
        if (onLine && stderrLineBuf.trim()) onLine(stderrLineBuf)
        if (code === 0) {
          resolvePromise({ stdout, stderr })
        } else {
          const detail =
            stderr.trim().split("\n").slice(-5).join("\n") ||
            stdout.trim().split("\n").slice(-3).join("\n")
          rejectPromise(
            new Error(
              `命令退出 (${signal ?? code})${detail ? `: ${detail}` : ""}`
            )
          )
        }
      })
    })
  }

  // ==================== Douyin Manifest Import ====================

  importDouyinManifest(targetGroupId: string | null = null): {
    manifestPath: string
    inserted: number
    updated: number
    skipped: number
  } {
    const manifestPath = this.getSettings().douyinManifestPath
    if (!existsSync(manifestPath)) {
      throw new Error(`未找到抖音下载清单文件：${manifestPath}`)
    }
    const content = readFileSync(manifestPath, "utf8")
    const lines = content.split(/\r?\n/).filter((l) => l.trim().length > 0)
    let inserted = 0
    let updated = 0
    let skipped = 0
    const ts = nowIso()

    this.settingsDb.exec("BEGIN")
    try {
      for (const line of lines) {
        const entry = safeJsonParse<Record<string, unknown>>(line, {})
        const awemeId =
          typeof entry.aweme_id === "string"
            ? entry.aweme_id
            : String(entry.aweme_id ?? "")
        if (!awemeId) {
          skipped += 1
          continue
        }
        const desc = typeof entry.desc === "string" ? entry.desc.trim() : ""
        const author =
          typeof entry.author === "string"
            ? entry.author
            : typeof entry.nickname === "string"
              ? entry.nickname
              : ""
        const filePaths = Array.isArray(entry.file_paths)
          ? entry.file_paths.filter((p): p is string => typeof p === "string")
          : []
        const primaryPath = filePaths[0] ?? null
        const sizeBytes =
          primaryPath &&
          existsSync(primaryPath) &&
          statSync(primaryPath).isFile()
            ? statSync(primaryPath).size
            : null
        const url = `https://www.douyin.com/video/${awemeId}`
        const status: DownloadResourceStatus =
          primaryPath && existsSync(primaryPath) ? "downloaded" : "indexed"
        const title =
          desc || path.basename(primaryPath ?? "") || `抖音作品 ${awemeId}`

        const existing = this.settingsDb
          .prepare(
            "SELECT id FROM downloads_resources WHERE platform = 'douyin' AND external_id = ?"
          )
          .get(awemeId) as { id: string } | undefined

        if (existing) {
          this.settingsDb
            .prepare(
              `UPDATE downloads_resources
               SET group_id = COALESCE(group_id, ?), title = ?, author = COALESCE(NULLIF(?, ''), author),
                   local_path = COALESCE(?, local_path), size_bytes = COALESCE(?, size_bytes),
                   status = ?, downloaded_at = CASE WHEN ? = 'downloaded' THEN COALESCE(downloaded_at, ?) ELSE downloaded_at END,
                   updated_at = ?
               WHERE id = ?`
            )
            .run(
              targetGroupId,
              title,
              author,
              primaryPath,
              sizeBytes,
              status,
              status,
              ts,
              ts,
              existing.id
            )
          updated += 1
        } else {
          this.settingsDb
            .prepare(
              `INSERT INTO downloads_resources (
                id, group_id, platform, kind, external_id, title, author, url,
                description, size_bytes, status, local_path, raw_meta_json,
                downloaded_at, created_at, updated_at
              ) VALUES (?, ?, 'douyin', 'video', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              randomUUID(),
              targetGroupId,
              awemeId,
              title,
              author,
              url,
              desc,
              sizeBytes,
              status,
              primaryPath,
              line,
              status === "downloaded" ? ts : null,
              ts,
              ts
            )
          inserted += 1
        }
      }
      this.settingsDb.exec("COMMIT")
    } catch (error) {
      this.settingsDb.exec("ROLLBACK")
      throw error
    }

    return { manifestPath, inserted, updated, skipped }
  }

  // ==================== Overview ====================

  async getOverview(): Promise<DownloadOverviewResponse> {
    const totals = this.settingsDb
      .prepare(
        `SELECT
           COUNT(*) AS total_resources,
           SUM(CASE WHEN status = 'indexed' THEN 1 ELSE 0 END) AS indexed_only,
           SUM(CASE WHEN status = 'downloaded' THEN 1 ELSE 0 END) AS downloaded,
           SUM(CASE WHEN platform IN ('torrent', 'magnet') THEN 1 ELSE 0 END) AS bt_magnet,
           COALESCE(SUM(size_bytes), 0) AS total_bytes,
           COALESCE(SUM(CASE WHEN status = 'downloaded' THEN size_bytes ELSE 0 END), 0) AS downloaded_bytes
         FROM downloads_resources`
      )
      .get() as {
      total_resources: number
      indexed_only: number | null
      downloaded: number | null
      bt_magnet: number | null
      total_bytes: number
      downloaded_bytes: number
    }

    const groupCount = this.settingsDb
      .prepare("SELECT COUNT(*) AS cnt FROM downloads_groups")
      .get() as { cnt: number }
    const activeTasks = this.cacheDb
      .prepare(
        "SELECT COUNT(*) AS cnt FROM downloads_tasks WHERE status IN ('queued', 'running')"
      )
      .get() as { cnt: number }
    const failedTasks = this.cacheDb
      .prepare(
        "SELECT COUNT(*) AS cnt FROM downloads_tasks WHERE status = 'failed'"
      )
      .get() as { cnt: number }

    const byPlatform = this.settingsDb
      .prepare(
        `SELECT platform, COUNT(*) AS count,
                SUM(CASE WHEN status = 'downloaded' THEN 1 ELSE 0 END) AS downloaded
         FROM downloads_resources
         GROUP BY platform
         ORDER BY count DESC`
      )
      .all() as Array<{
      platform: DownloadPlatform
      count: number
      downloaded: number | null
    }>

    const recentResources = this.listResources({ limit: 8 }).items
    const recentTasks = this.listTasks(8)
    const engines = await this.getEngines()

    return {
      totalGroups: groupCount.cnt,
      totalResources: totals.total_resources,
      indexedOnlyResources: totals.indexed_only ?? 0,
      downloadedResources: totals.downloaded ?? 0,
      btMagnetResources: totals.bt_magnet ?? 0,
      activeTasks: activeTasks.cnt,
      failedTasks: failedTasks.cnt,
      totalIndexedBytes: totals.total_bytes,
      downloadedBytesOnRecord: totals.downloaded_bytes,
      byPlatform: byPlatform.map((p) => ({
        platform: p.platform,
        count: p.count,
        downloaded: p.downloaded ?? 0,
      })),
      recentTasks,
      recentResources,
      engines,
    }
  }
}

let sharedDownloadsService: DownloadsService | null = null

export const getDownloadsService = (): DownloadsService => {
  if (!sharedDownloadsService) {
    sharedDownloadsService = new DownloadsService()
  }
  return sharedDownloadsService
}
