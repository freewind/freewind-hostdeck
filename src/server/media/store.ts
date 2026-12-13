import { randomUUID } from "node:crypto"
import { existsSync, mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { CACHE_DATABASE_FILE, SETTINGS_DATABASE_FILE } from "@server/env"
import type { MediaFolder } from "@shared/api-contract"

const UNIFIED_FOLDER_KIND = "all"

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

type FolderRow = {
  id: string
  kind: string
  path: string
  label: string
  created_at: number
}

const toFolder = (row: FolderRow): MediaFolder => ({
  id: row.id,
  path: row.path,
  label: row.label,
  createdAt: row.created_at,
})

/**
 * 媒体库配置存储：仅保存用户配置的媒体目录清单（settings.sqlite3）。
 * 媒体文件列表与视频/音频元信息（width/height/duration_sec）统一由
 * freewind-fs-index（index.fsidx + attrs.db）维护，不再在本地重复建 media_item 缓存表。
 */
export class MediaStore {
  private readonly settingsDb: DatabaseSync

  constructor(
    settingsDbPath: string = SETTINGS_DATABASE_FILE,
    legacyCacheDbPath: string = CACHE_DATABASE_FILE
  ) {
    mkdirSync(path.dirname(settingsDbPath), { recursive: true })
    this.settingsDb = new DatabaseSync(settingsDbPath)
    this.settingsDb.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;")
    this.settingsDb.exec(SETTINGS_SCHEMA)

    this.migrateLegacyFolders()
    this.dropLegacyMediaItemTable(legacyCacheDbPath)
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

  /** 清理历史上保存在 cache.sqlite3 中的冗余 media_item 表。 */
  private dropLegacyMediaItemTable(cacheDbPath: string): void {
    if (!existsSync(cacheDbPath)) return
    let db: DatabaseSync | null = null
    try {
      db = new DatabaseSync(cacheDbPath)
      db.exec("DROP TABLE IF EXISTS media_item;")
    } catch {
      // 忽略清理失败，不影响正常启动
    } finally {
      db?.close()
    }
  }

  close(): void {
    this.settingsDb.close()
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
}

let sharedMediaStore: MediaStore | null = null

export const getMediaStore = (): MediaStore => {
  sharedMediaStore ??= new MediaStore()
  return sharedMediaStore
}
