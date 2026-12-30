import { mkdirSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { logduck } from "@server/common/logduck/client"
import type {
  DownloadGroup,
  DownloadGroupKind,
  DownloadPlatform,
  DownloadResource,
  DownloadResourceKind,
  DownloadResourceStatus,
  DownloadSettings,
  DownloadTask,
  DownloadTaskKind,
  DownloadTaskStatus,
  TorrentFileEntry,
} from "@shared/api-contract/schemas/downloads"

export type GroupRow = {
  id: string
  name: string
  platform: DownloadPlatform
  kind: DownloadGroupKind
  url: string | null
  description: string
  save_subdir: string
  tags_json: string
  last_synced_at: string | null
  sync_status: "idle" | "syncing" | "ok" | "error"
  sync_error: string | null
  created_at: string
  updated_at: string
  item_count?: number
  downloaded_count?: number
}

export type ResourceRow = {
  id: string
  group_id: string | null
  group_name: string | null
  platform: DownloadPlatform
  kind: DownloadResourceKind
  external_id: string | null
  title: string
  author: string
  url: string
  thumbnail_url: string | null
  description: string
  duration_sec: number | null
  size_bytes: number | null
  published_at: string | null
  status: DownloadResourceStatus
  local_path: string | null
  info_hash: string | null
  magnet_uri: string | null
  torrent_path: string | null
  torrent_files_json: string
  trackers_json: string
  tags_json: string
  notes: string
  raw_meta_json: string
  downloaded_at: string | null
  created_at: string
  updated_at: string
}

export type TaskRow = {
  id: string
  kind: DownloadTaskKind
  target_type: "group" | "resource"
  target_id: string
  title: string
  platform: DownloadPlatform
  engine: string
  status: DownloadTaskStatus
  progress: number | null
  speed_text: string
  eta_text: string
  downloaded_bytes: number | null
  total_bytes: number | null
  output_path: string | null
  error: string | null
  log_tail: string
  created_at: string
  started_at: string | null
  finished_at: string | null
  updated_at: string
}

export const defaultDownloadSettings = (): DownloadSettings => {
  const home = os.homedir()
  return {
    downloadDir: path.join(home, "Downloads/hostdeck-downloads"),
    ytdlpExtraArgs: "",
    douyinDownloaderDir: path.join(home, "workspace/douyin-downloader"),
    douyinManifestPath: path.join(
      home,
      "Downloads/douyin-dl/download_manifest.jsonl"
    ),
    maxConcurrentDownloads: 2,
    autoProbeDirectLinks: true,
  }
}

export const safeJsonParse = <T>(raw: string, fallback: T): T => {
  if (!raw.trim()) return fallback
  try {
    return JSON.parse(raw) as T
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.error(`解析下载库 JSON 字段失败：${detail}`, {
      tag: "downloads",
    })
    throw new Error(`解析下载库 JSON 字段失败：${detail}`, { cause: error })
  }
}

export const rowToGroup = (row: GroupRow): DownloadGroup => ({
  id: row.id,
  name: row.name,
  platform: row.platform,
  kind: row.kind,
  url: row.url,
  description: row.description,
  saveSubdir: row.save_subdir,
  tags: safeJsonParse<string[]>(row.tags_json, []),
  lastSyncedAt: row.last_synced_at,
  syncStatus: row.sync_status,
  syncError: row.sync_error,
  itemCount: row.item_count ?? 0,
  downloadedCount: row.downloaded_count ?? 0,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

export const rowToResource = (row: ResourceRow): DownloadResource => ({
  id: row.id,
  groupId: row.group_id,
  groupName: row.group_name,
  platform: row.platform,
  kind: row.kind,
  externalId: row.external_id,
  title: row.title,
  author: row.author,
  url: row.url,
  thumbnailUrl: row.thumbnail_url,
  description: row.description,
  durationSec: row.duration_sec,
  sizeBytes: row.size_bytes,
  publishedAt: row.published_at,
  status: row.status,
  localPath: row.local_path,
  infoHash: row.info_hash,
  magnetUri: row.magnet_uri,
  hasTorrentFile: Boolean(row.torrent_path),
  torrentFiles: safeJsonParse<TorrentFileEntry[]>(row.torrent_files_json, []),
  trackers: safeJsonParse<string[]>(row.trackers_json, []),
  tags: safeJsonParse<string[]>(row.tags_json, []),
  notes: row.notes,
  downloadedAt: row.downloaded_at,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

export const rowToTask = (row: TaskRow): DownloadTask => ({
  id: row.id,
  kind: row.kind,
  targetType: row.target_type,
  targetId: row.target_id,
  title: row.title,
  platform: row.platform,
  engine: row.engine,
  status: row.status,
  progress: row.progress,
  speedText: row.speed_text,
  etaText: row.eta_text,
  downloadedBytes: row.downloaded_bytes,
  totalBytes: row.total_bytes,
  outputPath: row.output_path,
  error: row.error,
  logTail: row.log_tail,
  createdAt: row.created_at,
  startedAt: row.started_at,
  finishedAt: row.finished_at,
  updatedAt: row.updated_at,
})

export const openDownloadsSettingsDb = (dbPath: string): DatabaseSync => {
  mkdirSync(path.dirname(dbPath), { recursive: true })
  const db = new DatabaseSync(dbPath)
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS downloads_groups (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      platform TEXT NOT NULL,
      kind TEXT NOT NULL,
      url TEXT,
      description TEXT NOT NULL DEFAULT '',
      save_subdir TEXT NOT NULL DEFAULT '',
      tags_json TEXT NOT NULL DEFAULT '[]',
      last_synced_at TEXT,
      sync_status TEXT NOT NULL DEFAULT 'idle',
      sync_error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS downloads_resources (
      id TEXT PRIMARY KEY,
      group_id TEXT REFERENCES downloads_groups(id) ON DELETE SET NULL,
      platform TEXT NOT NULL,
      kind TEXT NOT NULL,
      external_id TEXT,
      title TEXT NOT NULL,
      author TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL,
      thumbnail_url TEXT,
      description TEXT NOT NULL DEFAULT '',
      duration_sec REAL,
      size_bytes INTEGER,
      published_at TEXT,
      status TEXT NOT NULL DEFAULT 'indexed',
      local_path TEXT,
      info_hash TEXT,
      magnet_uri TEXT,
      torrent_path TEXT,
      torrent_files_json TEXT NOT NULL DEFAULT '[]',
      trackers_json TEXT NOT NULL DEFAULT '[]',
      tags_json TEXT NOT NULL DEFAULT '[]',
      notes TEXT NOT NULL DEFAULT '',
      raw_meta_json TEXT NOT NULL DEFAULT '{}',
      downloaded_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_downloads_resources_info_hash
      ON downloads_resources(info_hash) WHERE info_hash IS NOT NULL AND info_hash != '';
    CREATE INDEX IF NOT EXISTS idx_downloads_resources_group_id ON downloads_resources(group_id);
    CREATE INDEX IF NOT EXISTS idx_downloads_resources_platform ON downloads_resources(platform);
    CREATE INDEX IF NOT EXISTS idx_downloads_resources_status ON downloads_resources(status);
    CREATE INDEX IF NOT EXISTS idx_downloads_resources_url ON downloads_resources(url);
    CREATE INDEX IF NOT EXISTS idx_downloads_resources_platform_ext
      ON downloads_resources(platform, external_id) WHERE external_id IS NOT NULL AND external_id != '';

    CREATE VIRTUAL TABLE IF NOT EXISTS downloads_resources_fts USING fts5(
      title,
      author,
      description,
      tags_json,
      notes,
      info_hash,
      url,
      torrent_files_json,
      content='downloads_resources',
      content_rowid='rowid'
    );

    CREATE TRIGGER IF NOT EXISTS trg_downloads_resources_ai AFTER INSERT ON downloads_resources BEGIN
      INSERT INTO downloads_resources_fts(rowid, title, author, description, tags_json, notes, info_hash, url, torrent_files_json)
      VALUES (new.rowid, new.title, new.author, new.description, new.tags_json, new.notes, COALESCE(new.info_hash, ''), new.url, new.torrent_files_json);
    END;

    CREATE TRIGGER IF NOT EXISTS trg_downloads_resources_ad AFTER DELETE ON downloads_resources BEGIN
      INSERT INTO downloads_resources_fts(downloads_resources_fts, rowid, title, author, description, tags_json, notes, info_hash, url, torrent_files_json)
      VALUES ('delete', old.rowid, old.title, old.author, old.description, old.tags_json, old.notes, COALESCE(old.info_hash, ''), old.url, old.torrent_files_json);
    END;

    CREATE TRIGGER IF NOT EXISTS trg_downloads_resources_au AFTER UPDATE ON downloads_resources BEGIN
      INSERT INTO downloads_resources_fts(downloads_resources_fts, rowid, title, author, description, tags_json, notes, info_hash, url, torrent_files_json)
      VALUES ('delete', old.rowid, old.title, old.author, old.description, old.tags_json, old.notes, COALESCE(old.info_hash, ''), old.url, old.torrent_files_json);
      INSERT INTO downloads_resources_fts(rowid, title, author, description, tags_json, notes, info_hash, url, torrent_files_json)
      VALUES (new.rowid, new.title, new.author, new.description, new.tags_json, new.notes, COALESCE(new.info_hash, ''), new.url, new.torrent_files_json);
    END;

    CREATE TABLE IF NOT EXISTS downloads_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `)
  return db
}

export const openDownloadsCacheDb = (dbPath: string): DatabaseSync => {
  mkdirSync(path.dirname(dbPath), { recursive: true })
  const db = new DatabaseSync(dbPath)
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;

    CREATE TABLE IF NOT EXISTS downloads_tasks (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      title TEXT NOT NULL,
      platform TEXT NOT NULL,
      engine TEXT NOT NULL,
      status TEXT NOT NULL,
      progress REAL,
      speed_text TEXT NOT NULL DEFAULT '',
      eta_text TEXT NOT NULL DEFAULT '',
      downloaded_bytes INTEGER,
      total_bytes INTEGER,
      output_path TEXT,
      error TEXT,
      log_tail TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      started_at TEXT,
      finished_at TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_downloads_tasks_status ON downloads_tasks(status);
    CREATE INDEX IF NOT EXISTS idx_downloads_tasks_created_at ON downloads_tasks(created_at DESC);
  `)
  return db
}

export const buildDownloadsFtsQuery = (raw: string): string => {
  const tokens = raw
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/["*^():]/g, "").trim())
    .filter(Boolean)
  return tokens.map((t) => `"${t}"*`).join(" ")
}
