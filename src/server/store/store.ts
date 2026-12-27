import { randomUUID } from "node:crypto"
import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { DATA_DIR, SETTINGS_DATABASE_FILE } from "@server/env"
import type {
  StoreApp,
  StoreAppKind,
  StoreArch,
  StoreConfig,
  StorePlatform,
  StoreRelease,
  UpdateStoreConfigBody,
  UpsertStoreAppBody,
} from "@shared/api-contract"
import { removeArtifactFile } from "./storage"

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS store_config (
    id TEXT PRIMARY KEY,
    is_source INTEGER NOT NULL DEFAULT 0,
    storage_dir TEXT NOT NULL DEFAULT '',
    keep_versions INTEGER NOT NULL DEFAULT 3,
    source_url TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS store_apps (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    bundle_id TEXT,
    package_name TEXT,
    cli_name TEXT,
    web_url TEXT,
    app_name TEXT,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS store_releases (
    id TEXT PRIMARY KEY,
    app_id TEXT NOT NULL,
    platform TEXT NOT NULL,
    arch TEXT NOT NULL,
    version TEXT NOT NULL,
    build_code INTEGER NOT NULL,
    filename TEXT NOT NULL,
    relative_path TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    sha256 TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    FOREIGN KEY (app_id) REFERENCES store_apps(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_store_releases_target
    ON store_releases (app_id, platform, arch, build_code DESC, created_at DESC);
`

const CONFIG_ROW_ID = "local"

const defaultStorageDir = (): string =>
  process.platform === "linux"
    ? "/mnt/1T-soft/freewind-appstore"
    : path.join(DATA_DIR, "store")

type ConfigRow = {
  is_source: number
  storage_dir: string
  keep_versions: number
  source_url: string
}

type AppRow = {
  id: string
  name: string
  kind: string
  description: string
  bundle_id: string | null
  package_name: string | null
  cli_name: string | null
  web_url: string | null
  app_name: string | null
  updated_at: number
}

export type StoredReleaseRow = {
  id: string
  app_id: string
  platform: string
  arch: string
  version: string
  build_code: number
  filename: string
  relative_path: string
  size_bytes: number
  sha256: string
  notes: string
  created_at: number
}

const toRelease = (row: StoredReleaseRow): StoreRelease => ({
  id: row.id,
  appId: row.app_id,
  platform: row.platform as StorePlatform,
  arch: row.arch as StoreArch,
  version: row.version,
  buildCode: row.build_code,
  filename: row.filename,
  sizeBytes: row.size_bytes,
  sha256: row.sha256,
  notes: row.notes,
  createdAt: row.created_at,
})

const toApp = (row: AppRow, releases: StoreRelease[]): StoreApp => ({
  id: row.id,
  name: row.name,
  kind: row.kind as StoreAppKind,
  description: row.description,
  bundleId: row.bundle_id,
  packageName: row.package_name,
  cliName: row.cli_name,
  webUrl: row.web_url,
  appName: row.app_name,
  updatedAt: row.updated_at,
  releases,
})

const normalizeSourceUrl = (raw: string): string =>
  raw.trim().replace(/\/+$/, "")

export class StoreRepository {
  private readonly db: DatabaseSync

  constructor(dbPath: string = SETTINGS_DATABASE_FILE) {
    mkdirSync(path.dirname(dbPath), { recursive: true })
    this.db = new DatabaseSync(dbPath)
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;")
    this.db.exec("PRAGMA foreign_keys = ON;")
    this.db.exec(SCHEMA)
  }

  close(): void {
    this.db.close()
  }

  getConfig(): StoreConfig {
    const row = this.db
      .prepare(
        "SELECT is_source, storage_dir, keep_versions, source_url FROM store_config WHERE id = ?"
      )
      .get(CONFIG_ROW_ID) as ConfigRow | undefined
    if (!row) {
      return {
        isSource: false,
        storageDir: defaultStorageDir(),
        keepVersions: 3,
        sourceUrl: "",
      }
    }
    return {
      isSource: row.is_source === 1,
      storageDir: row.storage_dir || defaultStorageDir(),
      keepVersions: Math.max(1, Math.min(20, row.keep_versions)),
      sourceUrl: normalizeSourceUrl(row.source_url),
    }
  }

  updateConfig(patch: UpdateStoreConfigBody): StoreConfig {
    const current = this.getConfig()
    const next: StoreConfig = {
      isSource: patch.isSource ?? current.isSource,
      storageDir:
        patch.storageDir !== undefined
          ? patch.storageDir.trim() || defaultStorageDir()
          : current.storageDir,
      keepVersions: patch.keepVersions ?? current.keepVersions,
      sourceUrl:
        patch.sourceUrl !== undefined
          ? normalizeSourceUrl(patch.sourceUrl)
          : current.sourceUrl,
    }
    this.db
      .prepare(
        `INSERT INTO store_config (id, is_source, storage_dir, keep_versions, source_url, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           is_source = excluded.is_source,
           storage_dir = excluded.storage_dir,
           keep_versions = excluded.keep_versions,
           source_url = excluded.source_url,
           updated_at = excluded.updated_at`
      )
      .run(
        CONFIG_ROW_ID,
        next.isSource ? 1 : 0,
        next.storageDir,
        next.keepVersions,
        next.sourceUrl,
        Date.now()
      )
    return next
  }

  listApps(): StoreApp[] {
    const appRows = this.db
      .prepare("SELECT * FROM store_apps ORDER BY name COLLATE NOCASE ASC")
      .all() as AppRow[]
    const releaseRows = this.db
      .prepare(
        "SELECT * FROM store_releases ORDER BY build_code DESC, created_at DESC"
      )
      .all() as StoredReleaseRow[]
    const byApp = new Map<string, StoreRelease[]>()
    for (const row of releaseRows) {
      const list = byApp.get(row.app_id) ?? []
      list.push(toRelease(row))
      byApp.set(row.app_id, list)
    }
    return appRows.map((row) => toApp(row, byApp.get(row.id) ?? []))
  }

  getApp(appId: string): StoreApp | null {
    const row = this.db
      .prepare("SELECT * FROM store_apps WHERE id = ?")
      .get(appId) as AppRow | undefined
    if (!row) return null
    const releases = (
      this.db
        .prepare(
          "SELECT * FROM store_releases WHERE app_id = ? ORDER BY build_code DESC, created_at DESC"
        )
        .all(appId) as StoredReleaseRow[]
    ).map(toRelease)
    return toApp(row, releases)
  }

  upsertApp(input: UpsertStoreAppBody): StoreApp {
    const now = Date.now()
    this.db
      .prepare(
        `INSERT INTO store_apps (
           id, name, kind, description, bundle_id, package_name, cli_name, web_url, app_name, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           kind = excluded.kind,
           description = excluded.description,
           bundle_id = excluded.bundle_id,
           package_name = excluded.package_name,
           cli_name = excluded.cli_name,
           web_url = excluded.web_url,
           app_name = excluded.app_name,
           updated_at = excluded.updated_at`
      )
      .run(
        input.id,
        input.name,
        input.kind,
        input.description ?? "",
        input.bundleId ?? null,
        input.packageName ?? null,
        input.cliName ?? null,
        input.webUrl ?? null,
        input.appName ?? null,
        now
      )
    const app = this.getApp(input.id)
    if (!app) {
      throw new Error("保存应用元数据失败")
    }
    return app
  }

  async deleteApp(appId: string): Promise<boolean> {
    const releases = this.db
      .prepare("SELECT relative_path FROM store_releases WHERE app_id = ?")
      .all(appId) as { relative_path: string }[]
    const result = this.db
      .prepare("DELETE FROM store_apps WHERE id = ?")
      .run(appId)
    if (Number(result.changes) === 0) return false
    const { storageDir } = this.getConfig()
    for (const rel of releases) {
      await removeArtifactFile(storageDir, rel.relative_path)
    }
    return true
  }

  getReleaseRow(releaseId: string): StoredReleaseRow | null {
    const row = this.db
      .prepare("SELECT * FROM store_releases WHERE id = ?")
      .get(releaseId) as StoredReleaseRow | undefined
    return row ?? null
  }

  getRelease(releaseId: string): StoreRelease | null {
    const row = this.getReleaseRow(releaseId)
    return row ? toRelease(row) : null
  }

  addRelease(input: {
    appId: string
    platform: StorePlatform
    arch: StoreArch
    version: string
    buildCode: number
    filename: string
    relativePath: string
    sizeBytes: number
    sha256: string
    notes: string
  }): StoreRelease {
    const id = randomUUID()
    const now = Date.now()
    this.db.exec("BEGIN")
    try {
      this.db
        .prepare(
          `INSERT INTO store_releases (
             id, app_id, platform, arch, version, build_code, filename,
             relative_path, size_bytes, sha256, notes, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          input.appId,
          input.platform,
          input.arch,
          input.version,
          input.buildCode,
          input.filename,
          input.relativePath,
          input.sizeBytes,
          input.sha256,
          input.notes,
          now
        )
      this.db
        .prepare("UPDATE store_apps SET updated_at = ? WHERE id = ?")
        .run(now, input.appId)
      this.db.exec("COMMIT")
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
    return {
      id,
      appId: input.appId,
      platform: input.platform,
      arch: input.arch,
      version: input.version,
      buildCode: input.buildCode,
      filename: input.filename,
      sizeBytes: input.sizeBytes,
      sha256: input.sha256,
      notes: input.notes,
      createdAt: now,
    }
  }

  async deleteRelease(appId: string, releaseId: string): Promise<boolean> {
    const row = this.db
      .prepare(
        "SELECT id, relative_path FROM store_releases WHERE id = ? AND app_id = ?"
      )
      .get(releaseId, appId) as
      | { id: string; relative_path: string }
      | undefined
    if (!row) return false
    this.db.prepare("DELETE FROM store_releases WHERE id = ?").run(releaseId)
    await removeArtifactFile(this.getConfig().storageDir, row.relative_path)
    return true
  }

  async pruneOldReleases(
    appId: string,
    platform: StorePlatform,
    arch: StoreArch
  ): Promise<number> {
    const { keepVersions, storageDir } = this.getConfig()
    const rows = this.db
      .prepare(
        `SELECT id, relative_path FROM store_releases
         WHERE app_id = ? AND platform = ? AND arch = ?
         ORDER BY build_code DESC, created_at DESC`
      )
      .all(appId, platform, arch) as { id: string; relative_path: string }[]
    const toRemove = rows.slice(keepVersions)
    if (toRemove.length === 0) return 0
    const stmt = this.db.prepare("DELETE FROM store_releases WHERE id = ?")
    for (const row of toRemove) {
      stmt.run(row.id)
      await removeArtifactFile(storageDir, row.relative_path)
    }
    return toRemove.length
  }
}

let sharedStoreRepository: StoreRepository | null = null

export const getStoreRepository = (): StoreRepository => {
  sharedStoreRepository ??= new StoreRepository()
  return sharedStoreRepository
}
