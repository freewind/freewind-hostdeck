import { randomUUID } from "node:crypto"
import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { CACHE_DATABASE_FILE, SETTINGS_DATABASE_FILE } from "@server/env"
import {
  DEFAULT_MEDIA_THUMB_SIZE,
  MAX_MEDIA_THUMB_SIZE,
  type MediaFolder,
  type MediaProbeInfo,
  MIN_MEDIA_THUMB_SIZE,
} from "@shared/api-contract"

const UNIFIED_FOLDER_KIND = "all"
const THUMB_SIZE_SETTING_KEY = "thumb_size"
const THUMB_CACHE_ENABLED_SETTING_KEY = "thumb_cache_enabled"
const SAMPLE_CACHE_ENABLED_SETTING_KEY = "sample_cache_enabled"

const SETTINGS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS media_folder (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    path TEXT NOT NULL,
    label TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE(kind, path)
  );
  CREATE INDEX IF NOT EXISTS idx_media_folder_kind
    ON media_folder (kind, created_at, id);
  CREATE TABLE IF NOT EXISTS media_favorite (
    path TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS media_trash (
    path TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS media_setting (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS media_sample (
    fingerprint TEXT PRIMARY KEY,
    video_path TEXT NOT NULL,
    size INTEGER NOT NULL,
    mtime_ms INTEGER NOT NULL,
    count INTEGER NOT NULL,
    total_bytes INTEGER NOT NULL,
    files_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_media_sample_path
    ON media_sample (video_path);
  CREATE INDEX IF NOT EXISTS idx_media_sample_size
    ON media_sample (size);
`

const CACHE_SCHEMA = `
  DROP TABLE IF EXISTS media_item;
  CREATE TABLE IF NOT EXISTS media_meta (
    path TEXT PRIMARY KEY,
    size INTEGER NOT NULL,
    mtime_ms INTEGER NOT NULL,
    width INTEGER,
    height INTEGER,
    duration_sec INTEGER,
    detail_probed INTEGER NOT NULL DEFAULT 0,
    video_codec TEXT,
    audio_codec TEXT,
    container TEXT,
    bitrate INTEGER,
    fps REAL,
    has_audio INTEGER,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS media_dedup_cache (
    path TEXT PRIMARY KEY,
    size INTEGER NOT NULL,
    mtime_ms INTEGER NOT NULL,
    sample_hash TEXT,
    full_hash TEXT,
    visual_hash TEXT,
    video_hashes_json TEXT,
    width INTEGER,
    height INTEGER,
    duration_sec INTEGER,
    bitrate INTEGER,
    fps REAL,
    video_codec TEXT,
    taken_at_ms INTEGER,
    has_exif INTEGER,
    updated_at INTEGER NOT NULL
  );
`

type FolderRow = {
  id: string
  kind: string
  path: string
  label: string
  created_at: number
}

type MediaMetaRow = {
  path: string
  size: number
  mtime_ms: number
  width: number | null
  height: number | null
  duration_sec: number | null
  detail_probed: number
  video_codec: string | null
  audio_codec: string | null
  container: string | null
  bitrate: number | null
  fps: number | null
  has_audio: number | null
  updated_at: number
}

export type MediaMetaRecord = {
  path: string
  size: number
  mtimeMs: number
  width: number | null
  height: number | null
  durationSec: number | null
  detailProbed: boolean
  probe: MediaProbeInfo | null
}

export type MediaMetaUpsertInput = {
  path: string
  size: number
  mtimeMs: number
  width: number | null
  height: number | null
  durationSec: number | null
  detailProbed?: boolean
  probe?: MediaProbeInfo | null
}

const toFolder = (row: FolderRow): MediaFolder => ({
  id: row.id,
  path: row.path,
  label: row.label,
  createdAt: row.created_at,
})

const toMetaRecord = (row: MediaMetaRow): MediaMetaRecord => ({
  path: row.path,
  size: row.size,
  mtimeMs: row.mtime_ms,
  width: row.width,
  height: row.height,
  durationSec: row.duration_sec,
  detailProbed: row.detail_probed === 1,
  probe:
    row.detail_probed === 1
      ? {
          videoCodec: row.video_codec,
          audioCodec: row.audio_codec,
          container: row.container,
          bitrate: row.bitrate,
          fps: row.fps,
          hasAudio: row.has_audio === 1,
        }
      : null,
})

/**
 * 媒体库存储：
 * - settingsDb（settings.sqlite3）：保存用户配置的媒体目录清单（media_folder）；
 * - cacheDb（cache.sqlite3）：保存媒体派生元数据缓存（media_meta：宽高、时长与 ffprobe 编解码详情），
 *   通过 path + size + mtime_ms 校验新鲜度，与 freewind-fs-index 解耦。
 */
export class MediaStore {
  private readonly settingsDb: DatabaseSync
  private readonly cacheDb: DatabaseSync

  constructor(
    settingsDbPath: string = SETTINGS_DATABASE_FILE,
    cacheDbPath: string = CACHE_DATABASE_FILE
  ) {
    mkdirSync(path.dirname(settingsDbPath), { recursive: true })
    this.settingsDb = new DatabaseSync(settingsDbPath)
    this.settingsDb.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;")
    this.settingsDb.exec(SETTINGS_SCHEMA)

    mkdirSync(path.dirname(cacheDbPath), { recursive: true })
    this.cacheDb = new DatabaseSync(cacheDbPath)
    this.cacheDb.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;")
    this.cacheDb.exec(CACHE_SCHEMA)

    this.migrateLegacyFolders()
  }

  /** 将历史按 photos/videos/music 拆分的目录配置平滑合并为统一媒体库目录。 */
  private migrateLegacyFolders(): void {
    const legacyRows = this.settingsDb
      .prepare(
        "SELECT id, kind, path, label, created_at FROM media_folder WHERE kind != ? ORDER BY created_at ASC, id ASC"
      )
      .all(UNIFIED_FOLDER_KIND) as FolderRow[]
    if (legacyRows.length === 0) return

    const existingUnified = this.settingsDb
      .prepare(
        "SELECT id, kind, path, label, created_at FROM media_folder WHERE kind = ?"
      )
      .all(UNIFIED_FOLDER_KIND) as FolderRow[]
    const canonicalByPath = new Map<string, string>()
    for (const row of existingUnified) {
      canonicalByPath.set(row.path, row.id)
    }

    const deleteFolderStmt = this.settingsDb.prepare(
      "DELETE FROM media_folder WHERE id = ?"
    )
    const promoteFolderStmt = this.settingsDb.prepare(
      "UPDATE media_folder SET kind = ? WHERE id = ?"
    )

    this.settingsDb.exec("BEGIN")
    try {
      for (const row of legacyRows) {
        if (canonicalByPath.has(row.path)) {
          deleteFolderStmt.run(row.id)
        } else {
          canonicalByPath.set(row.path, row.id)
          promoteFolderStmt.run(UNIFIED_FOLDER_KIND, row.id)
        }
      }
      this.settingsDb.exec("COMMIT")
    } catch (error) {
      this.settingsDb.exec("ROLLBACK")
      throw error
    }
  }

  close(): void {
    this.settingsDb.close()
    this.cacheDb.close()
  }

  listFolders(): MediaFolder[] {
    const rows = this.settingsDb
      .prepare(
        "SELECT id, kind, path, label, created_at FROM media_folder WHERE kind = ? ORDER BY created_at ASC, id ASC"
      )
      .all(UNIFIED_FOLDER_KIND) as FolderRow[]
    return rows.map(toFolder)
  }

  getFolder(folderId: string): MediaFolder | null {
    const row = this.settingsDb
      .prepare(
        "SELECT id, kind, path, label, created_at FROM media_folder WHERE kind = ? AND id = ?"
      )
      .get(UNIFIED_FOLDER_KIND, folderId) as FolderRow | undefined
    return row ? toFolder(row) : null
  }

  findFolderByPath(resolvedPath: string): MediaFolder | null {
    const row = this.settingsDb
      .prepare(
        "SELECT id, kind, path, label, created_at FROM media_folder WHERE kind = ? AND path = ?"
      )
      .get(UNIFIED_FOLDER_KIND, resolvedPath) as FolderRow | undefined
    return row ? toFolder(row) : null
  }

  addFolder(resolvedPath: string, label: string): MediaFolder {
    const folder: MediaFolder = {
      id: randomUUID(),
      path: resolvedPath,
      label,
      createdAt: Date.now(),
    }
    this.settingsDb
      .prepare(
        "INSERT INTO media_folder (id, kind, path, label, created_at) VALUES (?, ?, ?, ?, ?)"
      )
      .run(
        folder.id,
        UNIFIED_FOLDER_KIND,
        folder.path,
        folder.label,
        folder.createdAt
      )
    return folder
  }

  deleteFolder(folderId: string): boolean {
    const result = this.settingsDb
      .prepare("DELETE FROM media_folder WHERE kind = ? AND id = ?")
      .run(UNIFIED_FOLDER_KIND, folderId)
    return Number(result.changes) > 0
  }

  /** 按路径 + (size, mtimeMs) 读取新鲜的媒体派生元数据；指纹不匹配视为过期返回 null。 */
  getMeta(
    filePath: string,
    size: number,
    mtimeMs: number
  ): MediaMetaRecord | null {
    const flooredMtime = Math.floor(mtimeMs)
    const row = this.cacheDb
      .prepare(
        `SELECT path, size, mtime_ms, width, height, duration_sec, detail_probed,
                video_codec, audio_codec, container, bitrate, fps, has_audio, updated_at
         FROM media_meta
         WHERE path = ?`
      )
      .get(filePath) as MediaMetaRow | undefined
    if (!row) return null
    if (row.size !== size || row.mtime_ms !== flooredMtime) return null
    return toMetaRecord(row)
  }

  /**
   * 批量按路径 + (size, mtimeMs) 读取新鲜的媒体派生元数据；
   * 内部按 500 条分片执行 `WHERE path IN (...)`，消除逐条查询（N+1）。
   */
  getMetaBatch(
    entries: readonly { path: string; size: number; mtimeMs: number }[]
  ): Map<string, MediaMetaRecord> {
    const result = new Map<string, MediaMetaRecord>()
    if (entries.length === 0) return result

    const expected = new Map<string, { size: number; mtimeMs: number }>()
    const uniquePaths: string[] = []
    for (const entry of entries) {
      if (!expected.has(entry.path)) {
        expected.set(entry.path, {
          size: entry.size,
          mtimeMs: Math.floor(entry.mtimeMs),
        })
        uniquePaths.push(entry.path)
      }
    }

    const CHUNK_SIZE = 500
    for (let i = 0; i < uniquePaths.length; i += CHUNK_SIZE) {
      const chunk = uniquePaths.slice(i, i + CHUNK_SIZE)
      const placeholders = chunk.map(() => "?").join(", ")
      const rows = this.cacheDb
        .prepare(
          `SELECT path, size, mtime_ms, width, height, duration_sec, detail_probed,
                  video_codec, audio_codec, container, bitrate, fps, has_audio, updated_at
           FROM media_meta
           WHERE path IN (${placeholders})`
        )
        .all(...chunk) as MediaMetaRow[]

      for (const row of rows) {
        const exp = expected.get(row.path)
        if (!exp) continue
        if (row.size !== exp.size || row.mtime_ms !== exp.mtimeMs) continue
        result.set(row.path, toMetaRecord(row))
      }
    }

    return result
  }

  /** 批量写入媒体派生元数据；文件指纹未变且仅写基础探测时保留已有详细编解码字段。 */
  upsertMetaBatch(items: readonly MediaMetaUpsertInput[]): void {
    if (items.length === 0) return
    const now = Date.now()
    const stmt = this.cacheDb.prepare(`
      INSERT INTO media_meta (
        path, size, mtime_ms, width, height, duration_sec, detail_probed,
        video_codec, audio_codec, container, bitrate, fps, has_audio, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(path) DO UPDATE SET
        size = excluded.size,
        mtime_ms = excluded.mtime_ms,
        width = excluded.width,
        height = excluded.height,
        duration_sec = excluded.duration_sec,
        detail_probed = CASE
          WHEN excluded.detail_probed = 1 THEN 1
          WHEN media_meta.size = excluded.size AND media_meta.mtime_ms = excluded.mtime_ms THEN media_meta.detail_probed
          ELSE 0
        END,
        video_codec = CASE
          WHEN excluded.detail_probed = 1 THEN excluded.video_codec
          WHEN media_meta.size = excluded.size AND media_meta.mtime_ms = excluded.mtime_ms THEN media_meta.video_codec
          ELSE NULL
        END,
        audio_codec = CASE
          WHEN excluded.detail_probed = 1 THEN excluded.audio_codec
          WHEN media_meta.size = excluded.size AND media_meta.mtime_ms = excluded.mtime_ms THEN media_meta.audio_codec
          ELSE NULL
        END,
        container = CASE
          WHEN excluded.detail_probed = 1 THEN excluded.container
          WHEN media_meta.size = excluded.size AND media_meta.mtime_ms = excluded.mtime_ms THEN media_meta.container
          ELSE NULL
        END,
        bitrate = CASE
          WHEN excluded.detail_probed = 1 THEN excluded.bitrate
          WHEN media_meta.size = excluded.size AND media_meta.mtime_ms = excluded.mtime_ms THEN media_meta.bitrate
          ELSE NULL
        END,
        fps = CASE
          WHEN excluded.detail_probed = 1 THEN excluded.fps
          WHEN media_meta.size = excluded.size AND media_meta.mtime_ms = excluded.mtime_ms THEN media_meta.fps
          ELSE NULL
        END,
        has_audio = CASE
          WHEN excluded.detail_probed = 1 THEN excluded.has_audio
          WHEN media_meta.size = excluded.size AND media_meta.mtime_ms = excluded.mtime_ms THEN media_meta.has_audio
          ELSE NULL
        END,
        updated_at = excluded.updated_at
    `)

    this.cacheDb.exec("BEGIN")
    try {
      for (const item of items) {
        const detailProbed = item.detailProbed === true ? 1 : 0
        const probe = item.probe ?? null
        stmt.run(
          item.path,
          item.size,
          Math.floor(item.mtimeMs),
          item.width,
          item.height,
          item.durationSec,
          detailProbed,
          probe?.videoCodec ?? null,
          probe?.audioCodec ?? null,
          probe?.container ?? null,
          probe?.bitrate ?? null,
          probe?.fps ?? null,
          probe ? (probe.hasAudio ? 1 : 0) : null,
          now
        )
      }
      this.cacheDb.exec("COMMIT")
    } catch (error) {
      this.cacheDb.exec("ROLLBACK")
      throw error
    }
  }

  deleteMetaByPaths(paths: readonly string[]): void {
    if (paths.length === 0) return
    const metaStmt = this.cacheDb.prepare(
      "DELETE FROM media_meta WHERE path = ?"
    )
    const dedupStmt = this.cacheDb.prepare(
      "DELETE FROM media_dedup_cache WHERE path = ?"
    )
    this.cacheDb.exec("BEGIN")
    try {
      for (const filePath of paths) {
        metaStmt.run(filePath)
        dedupStmt.run(filePath)
      }
      this.cacheDb.exec("COMMIT")
    } catch (error) {
      this.cacheDb.exec("ROLLBACK")
      throw error
    }
    this.setFavorites(paths, false)
    this.setTrashed(paths, false)
  }

  getDedupCacheBatch(
    items: readonly { path: string; size: number; mtimeMs: number }[]
  ): Map<string, MediaDedupCacheRecord> {
    const result = new Map<string, MediaDedupCacheRecord>()
    if (items.length === 0) return result
    const CHUNK_SIZE = 500
    for (let i = 0; i < items.length; i += CHUNK_SIZE) {
      const slice = items.slice(i, i + CHUNK_SIZE)
      const expected = new Map<string, { size: number; mtimeMs: number }>()
      for (const item of slice) {
        expected.set(item.path, {
          size: item.size,
          mtimeMs: Math.floor(item.mtimeMs),
        })
      }
      const placeholders = slice.map(() => "?").join(", ")
      const rows = this.cacheDb
        .prepare(
          `SELECT * FROM media_dedup_cache WHERE path IN (${placeholders})`
        )
        .all(...slice.map((item) => item.path)) as MediaDedupCacheRow[]
      for (const row of rows) {
        const exp = expected.get(row.path)
        if (!exp) continue
        if (row.size !== exp.size || row.mtime_ms !== exp.mtimeMs) continue
        result.set(row.path, toDedupCacheRecord(row))
      }
    }
    return result
  }

  upsertDedupCache(record: MediaDedupCacheRecord): void {
    this.cacheDb
      .prepare(
        `INSERT INTO media_dedup_cache (
          path, size, mtime_ms, sample_hash, full_hash, visual_hash,
          video_hashes_json, width, height, duration_sec, bitrate, fps,
          video_codec, taken_at_ms, has_exif, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(path) DO UPDATE SET
          size = excluded.size,
          mtime_ms = excluded.mtime_ms,
          sample_hash = COALESCE(excluded.sample_hash, media_dedup_cache.sample_hash),
          full_hash = COALESCE(excluded.full_hash, media_dedup_cache.full_hash),
          visual_hash = COALESCE(excluded.visual_hash, media_dedup_cache.visual_hash),
          video_hashes_json = COALESCE(excluded.video_hashes_json, media_dedup_cache.video_hashes_json),
          width = COALESCE(excluded.width, media_dedup_cache.width),
          height = COALESCE(excluded.height, media_dedup_cache.height),
          duration_sec = COALESCE(excluded.duration_sec, media_dedup_cache.duration_sec),
          bitrate = COALESCE(excluded.bitrate, media_dedup_cache.bitrate),
          fps = COALESCE(excluded.fps, media_dedup_cache.fps),
          video_codec = COALESCE(excluded.video_codec, media_dedup_cache.video_codec),
          taken_at_ms = COALESCE(excluded.taken_at_ms, media_dedup_cache.taken_at_ms),
          has_exif = COALESCE(excluded.has_exif, media_dedup_cache.has_exif),
          updated_at = excluded.updated_at`
      )
      .run(
        record.path,
        record.size,
        Math.floor(record.mtimeMs),
        record.sampleHash,
        record.fullHash,
        record.visualHash,
        record.videoHashes ? JSON.stringify(record.videoHashes) : null,
        record.width,
        record.height,
        record.durationSec,
        record.bitrate,
        record.fps,
        record.videoCodec,
        record.takenAtMs,
        record.hasExif === null ? null : record.hasExif ? 1 : 0,
        record.updatedAt
      )
  }

  /** 收藏以真实路径为主键，与索引、缓存解耦：重建索引不会丢收藏。 */
  listFavoritePaths(): Set<string> {
    const rows = this.settingsDb
      .prepare("SELECT path FROM media_favorite")
      .all() as { path: string }[]
    return new Set(rows.map((row) => row.path))
  }

  isFavorite(filePath: string): boolean {
    const row = this.settingsDb
      .prepare("SELECT 1 AS hit FROM media_favorite WHERE path = ?")
      .get(filePath) as { hit: number } | undefined
    return row !== undefined
  }

  setFavorites(paths: readonly string[], favorite: boolean): void {
    if (paths.length === 0) return
    const now = Date.now()
    const insert = this.settingsDb.prepare(
      "INSERT INTO media_favorite (path, created_at) VALUES (?, ?) ON CONFLICT(path) DO NOTHING"
    )
    const remove = this.settingsDb.prepare(
      "DELETE FROM media_favorite WHERE path = ?"
    )
    this.settingsDb.exec("BEGIN")
    try {
      for (const filePath of paths) {
        if (favorite) insert.run(filePath, now)
        else remove.run(filePath)
      }
      this.settingsDb.exec("COMMIT")
    } catch (error) {
      this.settingsDb.exec("ROLLBACK")
      throw error
    }
  }

  /** 回收标记以真实路径为主键，与索引、缓存解耦：打标记时不移动原文件。 */
  listTrashEntries(): { path: string; createdAt: number }[] {
    return this.settingsDb
      .prepare(
        "SELECT path, created_at AS createdAt FROM media_trash ORDER BY created_at DESC, path ASC"
      )
      .all() as { path: string; createdAt: number }[]
  }

  listTrashPaths(): Set<string> {
    return new Set(this.listTrashEntries().map((row) => row.path))
  }

  isTrashed(filePath: string): boolean {
    const row = this.settingsDb
      .prepare("SELECT 1 AS hit FROM media_trash WHERE path = ?")
      .get(filePath) as { hit: number } | undefined
    return row !== undefined
  }

  setTrashed(paths: readonly string[], trashed: boolean): void {
    if (paths.length === 0) return
    const now = Date.now()
    const insert = this.settingsDb.prepare(
      "INSERT INTO media_trash (path, created_at) VALUES (?, ?) ON CONFLICT(path) DO NOTHING"
    )
    const remove = this.settingsDb.prepare(
      "DELETE FROM media_trash WHERE path = ?"
    )
    this.settingsDb.exec("BEGIN")
    try {
      for (const filePath of paths) {
        if (trashed) insert.run(filePath, now)
        else remove.run(filePath)
      }
      this.settingsDb.exec("COMMIT")
    } catch (error) {
      this.settingsDb.exec("ROLLBACK")
      throw error
    }
  }

  deleteMetaByPrefix(dirPath: string): void {
    const normalized = dirPath.endsWith("/") ? dirPath.slice(0, -1) : dirPath
    this.cacheDb
      .prepare("DELETE FROM media_meta WHERE path = ? OR path LIKE ?")
      .run(normalized, `${normalized}/%`)
    this.cacheDb
      .prepare("DELETE FROM media_dedup_cache WHERE path = ? OR path LIKE ?")
      .run(normalized, `${normalized}/%`)
    this.settingsDb
      .prepare("DELETE FROM media_favorite WHERE path = ? OR path LIKE ?")
      .run(normalized, `${normalized}/%`)
    this.settingsDb
      .prepare("DELETE FROM media_trash WHERE path = ? OR path LIKE ?")
      .run(normalized, `${normalized}/%`)
  }

  getThumbSize(): number {
    const row = this.settingsDb
      .prepare("SELECT value FROM media_setting WHERE key = ?")
      .get(THUMB_SIZE_SETTING_KEY) as { value: string } | undefined
    const parsed = row ? Number(row.value) : Number.NaN
    if (!Number.isInteger(parsed)) return DEFAULT_MEDIA_THUMB_SIZE
    return Math.min(
      MAX_MEDIA_THUMB_SIZE,
      Math.max(MIN_MEDIA_THUMB_SIZE, parsed)
    )
  }

  setThumbSize(size: number): number {
    const clamped = Math.min(
      MAX_MEDIA_THUMB_SIZE,
      Math.max(MIN_MEDIA_THUMB_SIZE, Math.round(size))
    )
    this.settingsDb
      .prepare(
        "INSERT INTO media_setting (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
      )
      .run(THUMB_SIZE_SETTING_KEY, String(clamped))
    return clamped
  }

  getThumbCacheEnabled(): boolean {
    const row = this.settingsDb
      .prepare("SELECT value FROM media_setting WHERE key = ?")
      .get(THUMB_CACHE_ENABLED_SETTING_KEY) as { value: string } | undefined
    return row?.value === "1"
  }

  setThumbCacheEnabled(enabled: boolean): boolean {
    this.settingsDb
      .prepare(
        "INSERT INTO media_setting (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
      )
      .run(THUMB_CACHE_ENABLED_SETTING_KEY, enabled ? "1" : "0")
    return enabled
  }

  getSampleCacheEnabled(): boolean {
    const row = this.settingsDb
      .prepare("SELECT value FROM media_setting WHERE key = ?")
      .get(SAMPLE_CACHE_ENABLED_SETTING_KEY) as { value: string } | undefined
    return row?.value === "1"
  }

  setSampleCacheEnabled(enabled: boolean): boolean {
    this.settingsDb
      .prepare(
        "INSERT INTO media_setting (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
      )
      .run(SAMPLE_CACHE_ENABLED_SETTING_KEY, enabled ? "1" : "0")
    return enabled
  }

  upsertMediaSample(input: MediaSampleRecord): void {
    this.settingsDb
      .prepare(
        `INSERT INTO media_sample (
          fingerprint, video_path, size, mtime_ms, count, total_bytes, files_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(fingerprint) DO UPDATE SET
          video_path = excluded.video_path,
          size = excluded.size,
          mtime_ms = excluded.mtime_ms,
          count = excluded.count,
          total_bytes = excluded.total_bytes,
          files_json = excluded.files_json,
          updated_at = excluded.updated_at`
      )
      .run(
        input.fingerprint,
        input.videoPath,
        input.size,
        Math.floor(input.mtimeMs),
        input.count,
        input.totalBytes,
        JSON.stringify(input.files),
        input.updatedAt
      )
  }

  getMediaSample(fingerprint: string): MediaSampleRecord | null {
    const row = this.settingsDb
      .prepare("SELECT * FROM media_sample WHERE fingerprint = ?")
      .get(fingerprint) as MediaSampleRow | undefined
    return row ? toSampleRecord(row) : null
  }

  getMediaSampleByPath(videoPath: string): MediaSampleRecord | null {
    const row = this.settingsDb
      .prepare(
        "SELECT * FROM media_sample WHERE video_path = ? ORDER BY updated_at DESC LIMIT 1"
      )
      .get(videoPath) as MediaSampleRow | undefined
    return row ? toSampleRecord(row) : null
  }

  listMediaSamples(): MediaSampleRecord[] {
    const rows = this.settingsDb
      .prepare(
        "SELECT * FROM media_sample ORDER BY updated_at DESC, video_path ASC"
      )
      .all() as MediaSampleRow[]
    return rows.map(toSampleRecord)
  }

  updateMediaSampleLocation(
    fingerprint: string,
    videoPath: string,
    mtimeMs: number,
    updatedAt: number
  ): void {
    this.settingsDb
      .prepare(
        "UPDATE media_sample SET video_path = ?, mtime_ms = ?, updated_at = ? WHERE fingerprint = ?"
      )
      .run(videoPath, Math.floor(mtimeMs), updatedAt, fingerprint)
  }

  deleteMediaSample(fingerprint: string): void {
    this.settingsDb
      .prepare("DELETE FROM media_sample WHERE fingerprint = ?")
      .run(fingerprint)
  }

  deleteAllMediaSamples(): void {
    this.settingsDb.prepare("DELETE FROM media_sample").run()
  }
}

export type MediaSampleRecord = {
  fingerprint: string
  videoPath: string
  size: number
  mtimeMs: number
  count: number
  totalBytes: number
  files: string[]
  updatedAt: number
}

type MediaSampleRow = {
  fingerprint: string
  video_path: string
  size: number
  mtime_ms: number
  count: number
  total_bytes: number
  files_json: string
  updated_at: number
}

const toSampleRecord = (row: MediaSampleRow): MediaSampleRecord => {
  let files: string[] = []
  try {
    const parsed = JSON.parse(row.files_json) as unknown
    if (Array.isArray(parsed)) {
      files = parsed.filter((x): x is string => typeof x === "string")
    }
  } catch {
    files = []
  }
  return {
    fingerprint: row.fingerprint,
    videoPath: row.video_path,
    size: row.size,
    mtimeMs: row.mtime_ms,
    count: row.count,
    totalBytes: row.total_bytes,
    files,
    updatedAt: row.updated_at,
  }
}

let sharedMediaStore: MediaStore | null = null

export type MediaDedupCacheRecord = {
  path: string
  size: number
  mtimeMs: number
  sampleHash: string | null
  fullHash: string | null
  visualHash: string | null
  videoHashes: string[] | null
  width: number | null
  height: number | null
  durationSec: number | null
  bitrate: number | null
  fps: number | null
  videoCodec: string | null
  takenAtMs: number | null
  hasExif: boolean | null
  updatedAt: number
}

type MediaDedupCacheRow = {
  path: string
  size: number
  mtime_ms: number
  sample_hash: string | null
  full_hash: string | null
  visual_hash: string | null
  video_hashes_json: string | null
  width: number | null
  height: number | null
  duration_sec: number | null
  bitrate: number | null
  fps: number | null
  video_codec: string | null
  taken_at_ms: number | null
  has_exif: number | null
  updated_at: number
}

const toDedupCacheRecord = (row: MediaDedupCacheRow): MediaDedupCacheRecord => {
  let videoHashes: string[] | null = null
  if (row.video_hashes_json) {
    try {
      const parsed = JSON.parse(row.video_hashes_json) as unknown
      if (Array.isArray(parsed)) {
        videoHashes = parsed.filter((x): x is string => typeof x === "string")
      }
    } catch {
      videoHashes = null
    }
  }
  return {
    path: row.path,
    size: row.size,
    mtimeMs: row.mtime_ms,
    sampleHash: row.sample_hash,
    fullHash: row.full_hash,
    visualHash: row.visual_hash,
    videoHashes,
    width: row.width,
    height: row.height,
    durationSec: row.duration_sec,
    bitrate: row.bitrate,
    fps: row.fps,
    videoCodec: row.video_codec,
    takenAtMs: row.taken_at_ms,
    hasExif: row.has_exif === null ? null : row.has_exif === 1,
    updatedAt: row.updated_at,
  }
}

export const getMediaStore = (): MediaStore => {
  sharedMediaStore ??= new MediaStore()
  return sharedMediaStore
}
