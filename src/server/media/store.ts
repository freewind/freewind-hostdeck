import { randomUUID } from "node:crypto"
import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { CACHE_DATABASE_FILE, SETTINGS_DATABASE_FILE } from "@server/env"
import type { MediaFolder, MediaItem } from "@shared/api-contract"
import type { MediaKind } from "@shared/media"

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
`

const CACHE_SCHEMA = `
  CREATE TABLE IF NOT EXISTS media_item (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    folder_id TEXT NOT NULL,
    path TEXT NOT NULL,
    name TEXT NOT NULL,
    ext TEXT NOT NULL,
    size INTEGER NOT NULL,
    mtime_ms INTEGER NOT NULL,
    width INTEGER,
    height INTEGER,
    duration_sec REAL,
    scanned_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_media_item_kind
    ON media_item (kind, mtime_ms DESC, name ASC);
`

type FolderRow = {
  id: string
  kind: string
  path: string
  label: string
  created_at: number
}

type ItemRow = {
  id: string
  kind: string
  folder_id: string
  path: string
  name: string
  ext: string
  size: number
  mtime_ms: number
  width: number | null
  height: number | null
  duration_sec: number | null
  scanned_at: number
}

const toFolder = (row: FolderRow): MediaFolder => ({
  id: row.id,
  kind: row.kind as MediaKind,
  path: row.path,
  label: row.label,
  createdAt: row.created_at,
})

const toItem = (row: ItemRow): MediaItem => ({
  id: row.id,
  kind: row.kind as MediaKind,
  folderId: row.folder_id,
  path: row.path,
  name: row.name,
  ext: row.ext,
  size: row.size,
  mtimeMs: row.mtime_ms,
  width: row.width,
  height: row.height,
  durationSec: row.duration_sec,
})

export class MediaStore {
  private readonly settingsDb: DatabaseSync
  private readonly cacheDb: DatabaseSync

  constructor(
    settingsDbPath: string = SETTINGS_DATABASE_FILE,
    cacheDbPath: string = CACHE_DATABASE_FILE
  ) {
    mkdirSync(path.dirname(settingsDbPath), { recursive: true })
    mkdirSync(path.dirname(cacheDbPath), { recursive: true })
    this.settingsDb = new DatabaseSync(settingsDbPath)
    this.settingsDb.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;")
    this.settingsDb.exec(SETTINGS_SCHEMA)

    this.cacheDb = new DatabaseSync(cacheDbPath)
    this.cacheDb.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;")
    this.cacheDb.exec(CACHE_SCHEMA)
  }

  close(): void {
    this.settingsDb.close()
    this.cacheDb.close()
  }

  listFolders(kind: MediaKind): MediaFolder[] {
    const rows = this.settingsDb
      .prepare(
        "SELECT id, kind, path, label, created_at FROM media_folder WHERE kind = ? ORDER BY created_at ASC, id ASC"
      )
      .all(kind) as FolderRow[]
    return rows.map(toFolder)
  }

  getFolder(kind: MediaKind, folderId: string): MediaFolder | null {
    const row = this.settingsDb
      .prepare(
        "SELECT id, kind, path, label, created_at FROM media_folder WHERE kind = ? AND id = ?"
      )
      .get(kind, folderId) as FolderRow | undefined
    return row ? toFolder(row) : null
  }

  findFolderByPath(kind: MediaKind, resolvedPath: string): MediaFolder | null {
    const row = this.settingsDb
      .prepare(
        "SELECT id, kind, path, label, created_at FROM media_folder WHERE kind = ? AND path = ?"
      )
      .get(kind, resolvedPath) as FolderRow | undefined
    return row ? toFolder(row) : null
  }

  addFolder(kind: MediaKind, resolvedPath: string, label: string): MediaFolder {
    const folder: MediaFolder = {
      id: randomUUID(),
      kind,
      path: resolvedPath,
      label,
      createdAt: Date.now(),
    }
    this.settingsDb
      .prepare(
        "INSERT INTO media_folder (id, kind, path, label, created_at) VALUES (?, ?, ?, ?, ?)"
      )
      .run(folder.id, folder.kind, folder.path, folder.label, folder.createdAt)
    return folder
  }

  deleteFolder(kind: MediaKind, folderId: string): boolean {
    const result = this.settingsDb
      .prepare("DELETE FROM media_folder WHERE kind = ? AND id = ?")
      .run(kind, folderId)
    if (Number(result.changes) === 0) return false
    this.cacheDb
      .prepare("DELETE FROM media_item WHERE kind = ? AND folder_id = ?")
      .run(kind, folderId)
    return true
  }

  listItems(kind: MediaKind): {
    items: MediaItem[]
    lastScannedAt: number | null
  } {
    const rows = this.cacheDb
      .prepare(
        `SELECT id, kind, folder_id, path, name, ext, size, mtime_ms, width, height, duration_sec, scanned_at
         FROM media_item WHERE kind = ? ORDER BY mtime_ms DESC, name ASC`
      )
      .all(kind) as ItemRow[]
    const lastScannedAt = rows.reduce<number | null>(
      (max, row) =>
        max === null || row.scanned_at > max ? row.scanned_at : max,
      null
    )
    return { items: rows.map(toItem), lastScannedAt }
  }

  getItemById(kind: MediaKind, itemId: string): MediaItem | null {
    const row = this.cacheDb
      .prepare(
        `SELECT id, kind, folder_id, path, name, ext, size, mtime_ms, width, height, duration_sec, scanned_at
         FROM media_item WHERE kind = ? AND id = ?`
      )
      .get(kind, itemId) as ItemRow | undefined
    return row ? toItem(row) : null
  }

  getItemsByIds(kind: MediaKind, ids: readonly string[]): MediaItem[] {
    if (ids.length === 0) return []
    const placeholders = ids.map(() => "?").join(", ")
    const rows = this.cacheDb
      .prepare(
        `SELECT id, kind, folder_id, path, name, ext, size, mtime_ms, width, height, duration_sec, scanned_at
         FROM media_item WHERE kind = ? AND id IN (${placeholders})`
      )
      .all(kind, ...ids) as ItemRow[]
    return rows.map(toItem)
  }

  replaceItemsForKind(
    kind: MediaKind,
    items: readonly MediaItem[],
    scannedAt: number
  ): void {
    this.cacheDb.exec("BEGIN")
    try {
      this.cacheDb.prepare("DELETE FROM media_item WHERE kind = ?").run(kind)
      const stmt = this.cacheDb.prepare(
        `INSERT INTO media_item (
          id, kind, folder_id, path, name, ext, size, mtime_ms, width, height, duration_sec, scanned_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      for (const item of items) {
        stmt.run(
          item.id,
          item.kind,
          item.folderId,
          item.path,
          item.name,
          item.ext,
          item.size,
          item.mtimeMs,
          item.width,
          item.height,
          item.durationSec,
          scannedAt
        )
      }
      this.cacheDb.exec("COMMIT")
    } catch (error) {
      this.cacheDb.exec("ROLLBACK")
      throw error
    }
  }

  upsertItem(item: MediaItem, scannedAt: number): void {
    this.cacheDb
      .prepare(
        `INSERT OR REPLACE INTO media_item (
          id, kind, folder_id, path, name, ext, size, mtime_ms, width, height, duration_sec, scanned_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        item.id,
        item.kind,
        item.folderId,
        item.path,
        item.name,
        item.ext,
        item.size,
        item.mtimeMs,
        item.width,
        item.height,
        item.durationSec,
        scannedAt
      )
  }

  deleteItemsByIds(kind: MediaKind, ids: readonly string[]): void {
    if (ids.length === 0) return
    const placeholders = ids.map(() => "?").join(", ")
    this.cacheDb
      .prepare(
        `DELETE FROM media_item WHERE kind = ? AND id IN (${placeholders})`
      )
      .run(kind, ...ids)
  }
}

let sharedMediaStore: MediaStore | null = null

export const getMediaStore = (): MediaStore => {
  sharedMediaStore ??= new MediaStore()
  return sharedMediaStore
}
