import { mkdirSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { logduck } from "@server/common/logduck/client"
import { SETTINGS_DATABASE_FILE } from "@server/env"
import type {
  MediaExportDouyinItem,
  MediaExportItemStatus,
  MediaExportJob,
  MediaExportJobKind,
  MediaExportJobStatus,
  MediaExportSettings,
  MediaExportSodaPlaylist,
  MediaExportSodaTrack,
  SodaQuality,
  UpdateMediaExportSettingsBody,
} from "@shared/api-contract"

const MAX_JOB_LOGS = 200
const MAX_JOBS_RETURNED = 30

export const DEFAULT_MEDIA_EXPORT_SETTINGS: MediaExportSettings = {
  deviceSerial: "",
  sodaOutputDir: path.join(os.homedir(), "Downloads", "汽水音乐导出"),
  douyinOutputDir: path.join(os.homedir(), "Downloads", "抖音收藏导出"),
  douyinEgoProfileId: "Default",
  sodaQuality: "medium",
  autoMute: true,
  restoreVolume: true,
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS media_export_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS media_export_soda_playlists (
    name TEXT PRIMARY KEY,
    section TEXT NOT NULL,
    expected_count INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS media_export_soda_tracks (
    id TEXT PRIMARY KEY,
    playlist_name TEXT NOT NULL,
    vid TEXT NOT NULL,
    name TEXT NOT NULL,
    artists_json TEXT NOT NULL,
    album TEXT NOT NULL DEFAULT '',
    duration REAL,
    ptype TEXT NOT NULL DEFAULT 'track',
    url TEXT NOT NULL DEFAULT '',
    spade_a TEXT NOT NULL DEFAULT '',
    encrypt INTEGER NOT NULL DEFAULT 0,
    quality TEXT NOT NULL DEFAULT '',
    exported_path TEXT,
    exported_size INTEGER,
    exported_quality TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    error TEXT,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_me_soda_tracks_playlist
    ON media_export_soda_tracks (playlist_name);

  CREATE TABLE IF NOT EXISTS media_export_douyin_items (
    aweme_id TEXT PRIMARY KEY,
    share_url TEXT NOT NULL DEFAULT '',
    author TEXT NOT NULL DEFAULT '',
    desc TEXT NOT NULL DEFAULT '',
    duration REAL,
    cover_url TEXT,
    width INTEGER,
    height INTEGER,
    play_url TEXT NOT NULL DEFAULT '',
    exported_path TEXT,
    exported_size INTEGER,
    status TEXT NOT NULL DEFAULT 'pending',
    error TEXT,
    position INTEGER NOT NULL DEFAULT 0,
    discovered_at INTEGER NOT NULL,
    exported_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_me_douyin_items_pos
    ON media_export_douyin_items (position ASC, discovered_at DESC);

  CREATE TABLE IF NOT EXISTS media_export_jobs (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    status TEXT NOT NULL,
    device_serial TEXT,
    progress_current INTEGER NOT NULL DEFAULT 0,
    progress_total INTEGER NOT NULL DEFAULT 0,
    message TEXT NOT NULL DEFAULT '',
    logs_json TEXT NOT NULL DEFAULT '[]',
    screenshot_path TEXT,
    started_at INTEGER NOT NULL,
    finished_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_me_jobs_started
    ON media_export_jobs (started_at DESC);
`

export type StoredSodaTrack = MediaExportSodaTrack & {
  url: string
  spadeA: string
  encrypt: boolean
  quality: string
}

export type StoredDouyinItem = MediaExportDouyinItem & {
  playUrl: string
}

type PlaylistRow = {
  name: string
  section: string
  expected_count: number
  updated_at: number
}

type TrackRow = {
  id: string
  playlist_name: string
  vid: string
  name: string
  artists_json: string
  album: string
  duration: number | null
  ptype: string
  url: string
  spade_a: string
  encrypt: number
  quality: string
  exported_path: string | null
  exported_size: number | null
  exported_quality: string | null
  status: string
  error: string | null
  updated_at: number
}

type DouyinRow = {
  aweme_id: string
  share_url: string
  author: string
  desc: string
  duration: number | null
  cover_url: string | null
  width: number | null
  height: number | null
  play_url: string
  exported_path: string | null
  exported_size: number | null
  status: string
  error: string | null
  position: number
  discovered_at: number
  exported_at: number | null
}

type JobRow = {
  id: string
  kind: string
  status: string
  device_serial: string | null
  progress_current: number
  progress_total: number
  message: string
  logs_json: string
  screenshot_path: string | null
  started_at: number
  finished_at: number | null
}

const safeJsonArray = <T>(raw: string): T[] => {
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as T[]) : []
  } catch {
    return []
  }
}

const normalizeItemStatus = (raw: string): MediaExportItemStatus => {
  if (raw === "exported" || raw === "failed") return raw
  return "pending"
}

export const mapTrackRow = (row: TrackRow): StoredSodaTrack => ({
  id: row.id,
  playlistName: row.playlist_name,
  vid: row.vid,
  name: row.name,
  artists: safeJsonArray<string>(row.artists_json),
  album: row.album,
  duration: row.duration,
  ptype: row.ptype === "video" ? "video" : "track",
  hasUrl: Boolean(row.url),
  url: row.url,
  spadeA: row.spade_a,
  encrypt: row.encrypt === 1,
  quality: row.quality,
  exportedPath: row.exported_path,
  exportedSize: row.exported_size,
  exportedQuality: row.exported_quality,
  status: normalizeItemStatus(row.status),
  error: row.error,
  updatedAt: row.updated_at,
})

const mapPublicTrack = (track: StoredSodaTrack): MediaExportSodaTrack => ({
  id: track.id,
  playlistName: track.playlistName,
  vid: track.vid,
  name: track.name,
  artists: track.artists,
  album: track.album,
  duration: track.duration,
  ptype: track.ptype,
  hasUrl: track.hasUrl,
  exportedPath: track.exportedPath,
  exportedSize: track.exportedSize,
  exportedQuality: track.exportedQuality,
  status: track.status,
  error: track.error,
  updatedAt: track.updatedAt,
})

const mapDouyinRow = (row: DouyinRow): StoredDouyinItem => ({
  awemeId: row.aweme_id,
  shareUrl: row.share_url,
  author: row.author,
  desc: row.desc,
  duration: row.duration,
  coverUrl: row.cover_url,
  width: row.width,
  height: row.height,
  playUrl: row.play_url,
  exportedPath: row.exported_path,
  exportedSize: row.exported_size,
  status: normalizeItemStatus(row.status),
  error: row.error,
  position: row.position,
  discoveredAt: row.discovered_at,
  exportedAt: row.exported_at,
})

const mapPublicDouyin = (item: StoredDouyinItem): MediaExportDouyinItem => ({
  awemeId: item.awemeId,
  shareUrl: item.shareUrl,
  author: item.author,
  desc: item.desc,
  duration: item.duration,
  coverUrl: item.coverUrl,
  width: item.width,
  height: item.height,
  exportedPath: item.exportedPath,
  exportedSize: item.exportedSize,
  status: item.status,
  error: item.error,
  position: item.position,
  discoveredAt: item.discoveredAt,
  exportedAt: item.exportedAt,
})

const mapJobRow = (row: JobRow): MediaExportJob => ({
  id: row.id,
  kind: row.kind as MediaExportJobKind,
  status: row.status as MediaExportJobStatus,
  deviceSerial: row.device_serial,
  progressCurrent: row.progress_current,
  progressTotal: row.progress_total,
  message: row.message,
  logs: safeJsonArray<string>(row.logs_json),
  hasScreenshot: Boolean(row.screenshot_path),
  startedAt: row.started_at,
  finishedAt: row.finished_at,
})

export class MediaExportStore {
  private readonly db: DatabaseSync

  constructor(filePath: string = SETTINGS_DATABASE_FILE) {
    mkdirSync(path.dirname(filePath), { recursive: true })
    this.db = new DatabaseSync(filePath, { timeout: 5000 })
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;")
    this.db.exec(SCHEMA)
    this.migrateColumns()
    this.reconcileStaleJobs()
  }

  private migrateColumns(): void {
    const jobCols = this.db
      .prepare("PRAGMA table_info(media_export_jobs)")
      .all() as Array<{ name: string }>
    if (!jobCols.some((c) => c.name === "screenshot_path")) {
      this.db.exec(
        "ALTER TABLE media_export_jobs ADD COLUMN screenshot_path TEXT"
      )
    }
  }

  close(): void {
    this.db.close()
  }

  private reconcileStaleJobs(): void {
    this.db
      .prepare(
        `UPDATE media_export_jobs
         SET status = 'failed',
             message = CASE WHEN message = '' THEN '服务重启，任务已中断' ELSE message || '（服务重启中断）' END,
             finished_at = ?
         WHERE status = 'running'`
      )
      .run(Date.now())
  }

  getSettings(): MediaExportSettings {
    const row = this.db
      .prepare(
        "SELECT value_json FROM media_export_settings WHERE key = 'config'"
      )
      .get() as { value_json: string } | undefined
    if (!row) return { ...DEFAULT_MEDIA_EXPORT_SETTINGS }
    try {
      const parsed = JSON.parse(row.value_json) as Partial<MediaExportSettings>
      const quality =
        parsed.sodaQuality === "medium" ||
        parsed.sodaQuality === "higher" ||
        parsed.sodaQuality === "highest" ||
        parsed.sodaQuality === "lossless"
          ? parsed.sodaQuality
          : DEFAULT_MEDIA_EXPORT_SETTINGS.sodaQuality
      return {
        deviceSerial:
          typeof parsed.deviceSerial === "string" ? parsed.deviceSerial : "",
        sodaOutputDir:
          typeof parsed.sodaOutputDir === "string" && parsed.sodaOutputDir
            ? parsed.sodaOutputDir
            : DEFAULT_MEDIA_EXPORT_SETTINGS.sodaOutputDir,
        douyinOutputDir:
          typeof parsed.douyinOutputDir === "string" && parsed.douyinOutputDir
            ? parsed.douyinOutputDir
            : DEFAULT_MEDIA_EXPORT_SETTINGS.douyinOutputDir,
        douyinEgoProfileId:
          typeof parsed.douyinEgoProfileId === "string" &&
          parsed.douyinEgoProfileId.trim()
            ? parsed.douyinEgoProfileId.trim()
            : DEFAULT_MEDIA_EXPORT_SETTINGS.douyinEgoProfileId,
        sodaQuality: quality,
        autoMute:
          typeof parsed.autoMute === "boolean"
            ? parsed.autoMute
            : DEFAULT_MEDIA_EXPORT_SETTINGS.autoMute,
        restoreVolume:
          typeof parsed.restoreVolume === "boolean"
            ? parsed.restoreVolume
            : DEFAULT_MEDIA_EXPORT_SETTINGS.restoreVolume,
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      logduck.error(`读取媒体导出设置失败：${detail}`, { tag: "media-export" })
      throw new Error(`读取媒体导出设置失败：${detail}`, { cause: error })
    }
  }

  updateSettings(patch: UpdateMediaExportSettingsBody): MediaExportSettings {
    const current = this.getSettings()
    const next: MediaExportSettings = {
      deviceSerial:
        patch.deviceSerial !== undefined
          ? patch.deviceSerial.trim()
          : current.deviceSerial,
      sodaOutputDir: patch.sodaOutputDir ?? current.sodaOutputDir,
      douyinOutputDir: patch.douyinOutputDir ?? current.douyinOutputDir,
      douyinEgoProfileId:
        patch.douyinEgoProfileId?.trim() || current.douyinEgoProfileId,
      sodaQuality: (patch.sodaQuality as SodaQuality) ?? current.sodaQuality,
      autoMute: patch.autoMute ?? current.autoMute,
      restoreVolume: patch.restoreVolume ?? current.restoreVolume,
    }
    this.db
      .prepare(
        `INSERT INTO media_export_settings (key, value_json, updated_at)
         VALUES ('config', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
      )
      .run(JSON.stringify(next), Date.now())
    return next
  }

  upsertSodaPlaylists(
    items: Array<{
      name: string
      section: "created" | "collected"
      expectedCount: number
    }>
  ): void {
    const now = Date.now()
    const stmt = this.db.prepare(
      `INSERT INTO media_export_soda_playlists (name, section, expected_count, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(name) DO UPDATE SET
         section = excluded.section,
         expected_count = CASE
           WHEN excluded.expected_count > 0 THEN excluded.expected_count
           ELSE media_export_soda_playlists.expected_count
         END,
         updated_at = excluded.updated_at`
    )
    this.db.exec("BEGIN")
    try {
      for (const item of items) {
        stmt.run(item.name, item.section, item.expectedCount, now)
      }
      this.db.exec("COMMIT")
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
  }

  listSodaPlaylists(): MediaExportSodaPlaylist[] {
    const rows = this.db
      .prepare(
        "SELECT name, section, expected_count, updated_at FROM media_export_soda_playlists ORDER BY section ASC, expected_count DESC, name ASC"
      )
      .all() as PlaylistRow[]
    const stats = this.db
      .prepare(
        `SELECT playlist_name,
                COUNT(*) AS scanned_count,
                SUM(CASE WHEN status = 'exported' THEN 1 ELSE 0 END) AS exported_count
         FROM media_export_soda_tracks
         GROUP BY playlist_name`
      )
      .all() as Array<{
      playlist_name: string
      scanned_count: number
      exported_count: number | null
    }>
    const statMap = new Map(
      stats.map((s) => [
        s.playlist_name,
        {
          scanned: s.scanned_count,
          exported: s.exported_count ?? 0,
        },
      ])
    )
    return rows.map((row) => {
      const s = statMap.get(row.name) ?? { scanned: 0, exported: 0 }
      return {
        name: row.name,
        section: row.section === "collected" ? "collected" : "created",
        expectedCount: row.expected_count,
        scannedCount: s.scanned,
        exportedCount: s.exported,
        updatedAt: row.updated_at,
      }
    })
  }

  deleteSodaPlaylists(names: string[]): {
    deletedPlaylists: number
    deletedTracks: number
  } {
    const unique = [...new Set(names.map((n) => n.trim()).filter(Boolean))]
    if (unique.length === 0) {
      return { deletedPlaylists: 0, deletedTracks: 0 }
    }
    const placeholders = unique.map(() => "?").join(",")
    this.db.exec("BEGIN")
    try {
      const trackRes = this.db
        .prepare(
          `DELETE FROM media_export_soda_tracks WHERE playlist_name IN (${placeholders})`
        )
        .run(...unique)
      const plRes = this.db
        .prepare(
          `DELETE FROM media_export_soda_playlists WHERE name IN (${placeholders})`
        )
        .run(...unique)
      this.db.exec("COMMIT")
      return {
        deletedPlaylists: Number(plRes.changes),
        deletedTracks: Number(trackRes.changes),
      }
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
  }

  upsertSodaTracks(
    tracks: Array<{
      id: string
      playlistName: string
      vid: string
      name: string
      artists: string[]
      album: string
      duration: number | null
      ptype: "track" | "video"
      url?: string
      spadeA?: string
      encrypt?: boolean
      quality?: string
    }>
  ): void {
    const now = Date.now()
    const stmt = this.db.prepare(
      `INSERT INTO media_export_soda_tracks (
         id, playlist_name, vid, name, artists_json, album, duration, ptype,
         url, spade_a, encrypt, quality, status, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
       ON CONFLICT(id) DO UPDATE SET
         playlist_name = excluded.playlist_name,
         vid = excluded.vid,
         name = excluded.name,
         artists_json = excluded.artists_json,
         album = excluded.album,
         duration = COALESCE(excluded.duration, media_export_soda_tracks.duration),
         ptype = excluded.ptype,
         url = CASE WHEN excluded.url != '' THEN excluded.url ELSE media_export_soda_tracks.url END,
         spade_a = CASE WHEN excluded.spade_a != '' THEN excluded.spade_a ELSE media_export_soda_tracks.spade_a END,
         encrypt = CASE WHEN excluded.url != '' THEN excluded.encrypt ELSE media_export_soda_tracks.encrypt END,
         quality = CASE WHEN excluded.quality != '' THEN excluded.quality ELSE media_export_soda_tracks.quality END,
         updated_at = excluded.updated_at`
    )
    this.db.exec("BEGIN")
    try {
      for (const t of tracks) {
        stmt.run(
          t.id,
          t.playlistName,
          t.vid,
          t.name,
          JSON.stringify(t.artists),
          t.album,
          t.duration,
          t.ptype,
          t.url ?? "",
          t.spadeA ?? "",
          t.encrypt ? 1 : 0,
          t.quality ?? "",
          now
        )
        // 如果此前 syncLocalFiles 生成过 local_ 占位行，把已导出文件信息合并到真实曲目 ID 上并删掉占位行
        if (!t.id.startsWith("local_")) {
          const locals = this.db
            .prepare(
              `SELECT id, exported_path, exported_size, exported_quality, status
               FROM media_export_soda_tracks
               WHERE playlist_name = ? AND id LIKE 'local_%' AND name = ?`
            )
            .all(t.playlistName, t.name) as Array<{
            id: string
            exported_path: string | null
            exported_size: number | null
            exported_quality: string | null
            status: string
          }>
          for (const loc of locals) {
            if (loc.status === "exported" && loc.exported_path) {
              this.db
                .prepare(
                  `UPDATE media_export_soda_tracks
                   SET exported_path = COALESCE(exported_path, ?),
                       exported_size = COALESCE(exported_size, ?),
                       exported_quality = COALESCE(exported_quality, ?),
                       status = CASE WHEN status = 'exported' THEN status ELSE 'exported' END
                   WHERE id = ?`
                )
                .run(
                  loc.exported_path,
                  loc.exported_size,
                  loc.exported_quality,
                  t.id
                )
            }
            this.db
              .prepare("DELETE FROM media_export_soda_tracks WHERE id = ?")
              .run(loc.id)
          }
        }
      }
      this.db.exec("COMMIT")
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
  }

  markSodaTrackResult(
    id: string,
    result:
      | { status: "exported"; path: string; size: number; quality: string }
      | { status: "failed"; error: string }
  ): void {
    const now = Date.now()
    if (result.status === "exported") {
      this.db
        .prepare(
          `UPDATE media_export_soda_tracks
           SET status = 'exported',
               exported_path = ?,
               exported_size = ?,
               exported_quality = ?,
               error = NULL,
               updated_at = ?
           WHERE id = ?`
        )
        .run(result.path, result.size, result.quality, now, id)
    } else {
      this.db
        .prepare(
          `UPDATE media_export_soda_tracks
           SET status = 'failed', error = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(result.error, now, id)
    }
  }

  listStoredSodaTracks(params?: {
    playlistName?: string
    trackIds?: string[]
    q?: string
  }): StoredSodaTrack[] {
    const clauses: string[] = []
    const values: (string | number)[] = []
    if (params?.playlistName) {
      clauses.push("playlist_name = ?")
      values.push(params.playlistName)
    }
    if (params?.trackIds && params.trackIds.length > 0) {
      const placeholders = params.trackIds.map(() => "?").join(",")
      clauses.push(`id IN (${placeholders})`)
      values.push(...params.trackIds)
    }
    if (params?.q?.trim()) {
      const like = `%${params.q.trim()}%`
      clauses.push("(name LIKE ? OR artists_json LIKE ? OR album LIKE ?)")
      values.push(like, like, like)
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : ""
    const rows = this.db
      .prepare(
        `SELECT * FROM media_export_soda_tracks ${where} ORDER BY playlist_name ASC, updated_at DESC`
      )
      .all(...values) as TrackRow[]
    return rows.map(mapTrackRow)
  }

  listSodaTracks(params?: {
    playlistName?: string
    q?: string
  }): MediaExportSodaTrack[] {
    return this.listStoredSodaTracks(params).map(mapPublicTrack)
  }

  upsertDouyinItem(item: {
    awemeId: string
    shareUrl: string
    author: string
    desc: string
    duration: number | null
    coverUrl: string | null
    width: number | null
    height: number | null
    playUrl: string
    position?: number
  }): StoredDouyinItem {
    const now = Date.now()
    const pos =
      item.position ??
      (
        this.db
          .prepare(
            "SELECT COALESCE(MAX(position), -1) + 1 AS next_pos FROM media_export_douyin_items"
          )
          .get() as { next_pos: number }
      ).next_pos

    this.db
      .prepare(
        `INSERT INTO media_export_douyin_items (
           aweme_id, share_url, author, desc, duration, cover_url, width, height,
           play_url, status, position, discovered_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
         ON CONFLICT(aweme_id) DO UPDATE SET
           share_url = CASE WHEN excluded.share_url != '' THEN excluded.share_url ELSE media_export_douyin_items.share_url END,
           author = CASE WHEN excluded.author != '' THEN excluded.author ELSE media_export_douyin_items.author END,
           desc = CASE WHEN excluded.desc != '' THEN excluded.desc ELSE media_export_douyin_items.desc END,
           duration = COALESCE(excluded.duration, media_export_douyin_items.duration),
           cover_url = COALESCE(excluded.cover_url, media_export_douyin_items.cover_url),
           width = COALESCE(excluded.width, media_export_douyin_items.width),
           height = COALESCE(excluded.height, media_export_douyin_items.height),
           play_url = CASE WHEN excluded.play_url != '' THEN excluded.play_url ELSE media_export_douyin_items.play_url END`
      )
      .run(
        item.awemeId,
        item.shareUrl,
        item.author,
        item.desc,
        item.duration,
        item.coverUrl,
        item.width,
        item.height,
        item.playUrl,
        pos,
        now
      )
    const row = this.db
      .prepare("SELECT * FROM media_export_douyin_items WHERE aweme_id = ?")
      .get(item.awemeId) as DouyinRow
    return mapDouyinRow(row)
  }

  markDouyinResult(
    awemeId: string,
    result:
      | {
          status: "exported"
          path: string
          size: number
          width?: number | null
          height?: number | null
          duration?: number | null
        }
      | { status: "failed"; error: string }
  ): void {
    const now = Date.now()
    if (result.status === "exported") {
      this.db
        .prepare(
          `UPDATE media_export_douyin_items
           SET status = 'exported',
               exported_path = ?,
               exported_size = ?,
               width = COALESCE(?, width),
               height = COALESCE(?, height),
               duration = COALESCE(?, duration),
               error = NULL,
               exported_at = ?
           WHERE aweme_id = ?`
        )
        .run(
          result.path,
          result.size,
          result.width ?? null,
          result.height ?? null,
          result.duration ?? null,
          now,
          awemeId
        )
    } else {
      this.db
        .prepare(
          `UPDATE media_export_douyin_items
           SET status = 'failed', error = ?
           WHERE aweme_id = ?`
        )
        .run(result.error, awemeId)
    }
  }

  getStoredDouyinItem(awemeId: string): StoredDouyinItem | null {
    const row = this.db
      .prepare("SELECT * FROM media_export_douyin_items WHERE aweme_id = ?")
      .get(awemeId) as DouyinRow | undefined
    return row ? mapDouyinRow(row) : null
  }

  listStoredDouyinItems(params?: {
    status?: "all" | MediaExportItemStatus
    q?: string
    awemeIds?: string[]
  }): StoredDouyinItem[] {
    const clauses: string[] = []
    const values: string[] = []
    if (params?.status && params.status !== "all") {
      clauses.push("status = ?")
      values.push(params.status)
    }
    if (params?.awemeIds && params.awemeIds.length > 0) {
      clauses.push(`aweme_id IN (${params.awemeIds.map(() => "?").join(",")})`)
      values.push(...params.awemeIds)
    }
    if (params?.q?.trim()) {
      const like = `%${params.q.trim()}%`
      clauses.push("(author LIKE ? OR desc LIKE ? OR aweme_id LIKE ?)")
      values.push(like, like, like)
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : ""
    const rows = this.db
      .prepare(
        `SELECT * FROM media_export_douyin_items ${where} ORDER BY position ASC, discovered_at DESC`
      )
      .all(...values) as DouyinRow[]
    return rows.map(mapDouyinRow)
  }

  listDouyinItems(params?: {
    status?: "all" | MediaExportItemStatus
    q?: string
  }): MediaExportDouyinItem[] {
    return this.listStoredDouyinItems(params).map(mapPublicDouyin)
  }

  deleteDouyinItem(awemeId: string): StoredDouyinItem | null {
    const existing = this.getStoredDouyinItem(awemeId)
    if (!existing) return null
    this.db
      .prepare("DELETE FROM media_export_douyin_items WHERE aweme_id = ?")
      .run(awemeId)
    return existing
  }

  createJob(
    kind: MediaExportJobKind,
    deviceSerial: string | null
  ): MediaExportJob {
    const id = `me_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    const startedAt = Date.now()
    this.db
      .prepare(
        `INSERT INTO media_export_jobs (
           id, kind, status, device_serial, progress_current, progress_total,
           message, logs_json, started_at, finished_at
         ) VALUES (?, ?, 'running', ?, 0, 0, '准备中…', '[]', ?, NULL)`
      )
      .run(id, kind, deviceSerial, startedAt)
    return {
      id,
      kind,
      status: "running",
      deviceSerial,
      progressCurrent: 0,
      progressTotal: 0,
      message: "准备中…",
      logs: [],
      hasScreenshot: false,
      startedAt,
      finishedAt: null,
    }
  }

  getJobScreenshotPath(id: string): string | null {
    const row = this.db
      .prepare("SELECT screenshot_path FROM media_export_jobs WHERE id = ?")
      .get(id) as { screenshot_path: string | null } | undefined
    return row?.screenshot_path ?? null
  }

  updateJob(
    id: string,
    patch: {
      status?: MediaExportJobStatus
      progressCurrent?: number
      progressTotal?: number
      message?: string
      logs?: string[]
      screenshotPath?: string | null
      finishedAt?: number | null
    }
  ): void {
    const existing = this.getJob(id)
    if (!existing) return
    const logs = (patch.logs ?? existing.logs).slice(-MAX_JOB_LOGS)
    const nextScreenshot =
      patch.screenshotPath !== undefined
        ? patch.screenshotPath
        : this.getJobScreenshotPath(id)
    this.db
      .prepare(
        `UPDATE media_export_jobs
         SET status = ?,
             progress_current = ?,
             progress_total = ?,
             message = ?,
             logs_json = ?,
             screenshot_path = ?,
             finished_at = ?
         WHERE id = ?`
      )
      .run(
        patch.status ?? existing.status,
        patch.progressCurrent ?? existing.progressCurrent,
        patch.progressTotal ?? existing.progressTotal,
        patch.message ?? existing.message,
        JSON.stringify(logs),
        nextScreenshot,
        patch.finishedAt !== undefined ? patch.finishedAt : existing.finishedAt,
        id
      )
  }

  getJob(id: string): MediaExportJob | null {
    const row = this.db
      .prepare("SELECT * FROM media_export_jobs WHERE id = ?")
      .get(id) as JobRow | undefined
    return row ? mapJobRow(row) : null
  }

  listJobs(): MediaExportJob[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM media_export_jobs ORDER BY started_at DESC LIMIT ?"
      )
      .all(MAX_JOBS_RETURNED) as JobRow[]
    return rows.map(mapJobRow)
  }

  getSummary(): {
    sodaPlaylists: number
    sodaTracks: number
    sodaExported: number
    douyinItems: number
    douyinExported: number
  } {
    const sodaPlaylists = (
      this.db
        .prepare("SELECT COUNT(*) AS cnt FROM media_export_soda_playlists")
        .get() as { cnt: number }
    ).cnt
    const sodaStats = this.db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN status = 'exported' THEN 1 ELSE 0 END) AS exported
         FROM media_export_soda_tracks`
      )
      .get() as { total: number; exported: number | null }
    const dyStats = this.db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN status = 'exported' THEN 1 ELSE 0 END) AS exported
         FROM media_export_douyin_items`
      )
      .get() as { total: number; exported: number | null }
    return {
      sodaPlaylists,
      sodaTracks: sodaStats.total,
      sodaExported: sodaStats.exported ?? 0,
      douyinItems: dyStats.total,
      douyinExported: dyStats.exported ?? 0,
    }
  }
}

let singletonStore: MediaExportStore | null = null

export const getMediaExportStore = (): MediaExportStore => {
  if (!singletonStore) {
    singletonStore = new MediaExportStore()
  }
  return singletonStore
}
