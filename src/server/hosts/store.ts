import { randomUUID } from "node:crypto"
import { mkdirSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { SETTINGS_DATABASE_FILE } from "@server/env"
import type { HostSource, RemoteHostSummary } from "@shared/api-contract"
import { HOST_LIMITS, LOCAL_HOST_ID } from "@shared/hosts"

export type HostLocalSettingsRecord = {
  id: typeof LOCAL_HOST_ID
  instanceId: string
  displayName: string
  updatedAt: number
}

export type HostRemoteRecord = {
  id: string
  name: string
  host: string
  port: number
  password: string
  source: HostSource
  instanceId: string | null
  enabled: boolean
  position: number
  createdAt: number
  updatedAt: number
}

type LocalRow = {
  id: string
  instance_id: string
  display_name: string
  updated_at: number
}

type RemoteRow = {
  id: string
  name: string
  host: string
  port: number
  password: string
  source: string
  instance_id: string | null
  enabled: number
  position: number
  created_at: number
  updated_at: number
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS host_local_settings (
    id TEXT PRIMARY KEY,
    instance_id TEXT NOT NULL,
    display_name TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS host_remote (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    host TEXT NOT NULL,
    port INTEGER NOT NULL,
    password TEXT NOT NULL,
    source TEXT NOT NULL,
    instance_id TEXT,
    enabled INTEGER NOT NULL,
    position INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_host_remote_position
    ON host_remote (position, created_at, id);
`

const REMOTE_COLUMNS = `id, name, host, port, password, source, instance_id,
  enabled, position, created_at, updated_at`

const toLocalRecord = (row: LocalRow): HostLocalSettingsRecord => ({
  id: LOCAL_HOST_ID,
  instanceId: row.instance_id,
  displayName: row.display_name,
  updatedAt: row.updated_at,
})

const normalizeHostSource = (value: string): HostSource =>
  value === "lan" || value === "mdns" ? "lan" : "manual"

const toRemoteRecord = (row: RemoteRow): HostRemoteRecord => ({
  id: row.id,
  name: row.name,
  host: row.host,
  port: row.port,
  password: row.password,
  source: normalizeHostSource(row.source),
  instanceId: row.instance_id,
  enabled: row.enabled !== 0,
  position: row.position,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

export const toRemoteHostSummary = (
  record: HostRemoteRecord
): RemoteHostSummary => ({
  id: record.id,
  name: record.name,
  host: record.host,
  port: record.port,
  hasPassword: record.password.length > 0,
  source: record.source,
  instanceId: record.instanceId,
  enabled: record.enabled,
  position: record.position,
  createdAt: record.createdAt,
  updatedAt: record.updatedAt,
})

export class HostStore {
  private readonly db: DatabaseSync

  constructor(dbPath: string = SETTINGS_DATABASE_FILE) {
    mkdirSync(path.dirname(dbPath), { recursive: true })
    this.db = new DatabaseSync(dbPath)
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;")
    this.db.exec(SCHEMA)
    this.migrateLegacySchema()
  }

  /**
   * 兼容早期包含 mDNS 字段的旧库结构，迁移保留既有本机与远程主机数据。
   */
  private migrateLegacySchema(): void {
    const localCols = (
      this.db.prepare("PRAGMA table_info(host_local_settings)").all() as {
        name: string
      }[]
    ).map((col) => col.name)
    if (
      localCols.includes("mdns_enabled") ||
      localCols.includes("mdns_preferred_ip")
    ) {
      this.db.exec(`
        BEGIN;
        CREATE TABLE host_local_settings_migrated (
          id TEXT PRIMARY KEY,
          instance_id TEXT NOT NULL,
          display_name TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        );
        INSERT INTO host_local_settings_migrated (id, instance_id, display_name, updated_at)
          SELECT id, instance_id, display_name, updated_at FROM host_local_settings;
        DROP TABLE host_local_settings;
        ALTER TABLE host_local_settings_migrated RENAME TO host_local_settings;
        COMMIT;
      `)
    }

    const remoteCols = (
      this.db.prepare("PRAGMA table_info(host_remote)").all() as {
        name: string
      }[]
    ).map((col) => col.name)
    if (remoteCols.includes("mdns_id") && !remoteCols.includes("instance_id")) {
      this.db.exec(`
        BEGIN;
        ALTER TABLE host_remote RENAME COLUMN mdns_id TO instance_id;
        UPDATE host_remote SET source = 'lan' WHERE source = 'mdns';
        COMMIT;
      `)
    } else {
      this.db.exec(
        "UPDATE host_remote SET source = 'lan' WHERE source = 'mdns';"
      )
    }
  }

  close(): void {
    this.db.close()
  }

  getLocalSettings(): HostLocalSettingsRecord {
    const existing = this.db
      .prepare(
        `SELECT id, instance_id, display_name, updated_at
         FROM host_local_settings WHERE id = ?`
      )
      .get(LOCAL_HOST_ID) as LocalRow | undefined
    if (existing) return toLocalRecord(existing)

    const now = Date.now()
    const created: HostLocalSettingsRecord = {
      id: LOCAL_HOST_ID,
      instanceId: randomUUID(),
      displayName: os.hostname() || "本机",
      updatedAt: now,
    }
    this.db
      .prepare(
        `INSERT INTO host_local_settings (
          id, instance_id, display_name, updated_at
        ) VALUES (?, ?, ?, ?)`
      )
      .run(
        created.id,
        created.instanceId,
        created.displayName,
        created.updatedAt
      )
    return created
  }

  updateLocalSettings(patch: {
    displayName?: string
  }): HostLocalSettingsRecord {
    const current = this.getLocalSettings()
    const next: HostLocalSettingsRecord = {
      ...current,
      displayName:
        patch.displayName !== undefined
          ? patch.displayName.trim()
          : current.displayName,
      updatedAt: Date.now(),
    }
    this.db
      .prepare(
        `UPDATE host_local_settings
         SET display_name = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(next.displayName, next.updatedAt, LOCAL_HOST_ID)
    return next
  }

  listRemoteHosts(): HostRemoteRecord[] {
    const rows = this.db
      .prepare(
        `SELECT ${REMOTE_COLUMNS} FROM host_remote ORDER BY position ASC, created_at ASC, id ASC`
      )
      .all() as RemoteRow[]
    return rows.map(toRemoteRecord)
  }

  getRemoteHostById(id: string): HostRemoteRecord | null {
    const row = this.db
      .prepare(`SELECT ${REMOTE_COLUMNS} FROM host_remote WHERE id = ?`)
      .get(id) as RemoteRow | undefined
    return row ? toRemoteRecord(row) : null
  }

  findDuplicateRemoteHost(
    host: string,
    port: number,
    excludeId?: string
  ): HostRemoteRecord | null {
    const row = excludeId
      ? (this.db
          .prepare(
            `SELECT ${REMOTE_COLUMNS} FROM host_remote WHERE host = ? AND port = ? AND id != ?`
          )
          .get(host, port, excludeId) as RemoteRow | undefined)
      : (this.db
          .prepare(
            `SELECT ${REMOTE_COLUMNS} FROM host_remote WHERE host = ? AND port = ?`
          )
          .get(host, port) as RemoteRow | undefined)
    return row ? toRemoteRecord(row) : null
  }

  countRemoteHosts(): number {
    const row = this.db
      .prepare("SELECT COUNT(*) AS total FROM host_remote")
      .get() as { total: number } | undefined
    return row?.total ?? 0
  }

  createRemoteHost(input: {
    name: string
    host: string
    port: number
    password: string
    source: HostSource
    instanceId: string | null
    enabled: boolean
  }): HostRemoteRecord {
    const currentCount = this.countRemoteHosts()
    if (currentCount >= HOST_LIMITS.maxRemoteHosts) {
      throw new Error(`最多只能配置 ${HOST_LIMITS.maxRemoteHosts} 台远程主机`)
    }
    const maxRow = this.db
      .prepare("SELECT COALESCE(MAX(position), -1) AS max_pos FROM host_remote")
      .get() as { max_pos: number } | undefined
    const now = Date.now()
    const record: HostRemoteRecord = {
      id: randomUUID(),
      name: input.name,
      host: input.host,
      port: input.port,
      password: input.password,
      source: input.source,
      instanceId: input.instanceId,
      enabled: input.enabled,
      position: (maxRow?.max_pos ?? -1) + 1,
      createdAt: now,
      updatedAt: now,
    }
    this.db
      .prepare(
        `INSERT INTO host_remote (
          id, name, host, port, password, source, instance_id, enabled, position, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        record.id,
        record.name,
        record.host,
        record.port,
        record.password,
        record.source,
        record.instanceId,
        record.enabled ? 1 : 0,
        record.position,
        record.createdAt,
        record.updatedAt
      )
    return record
  }

  updateRemoteHost(
    id: string,
    patch: {
      name?: string
      host?: string
      port?: number
      password?: string
      enabled?: boolean
      position?: number
    }
  ): HostRemoteRecord | null {
    const current = this.getRemoteHostById(id)
    if (!current) return null
    const next: HostRemoteRecord = {
      ...current,
      name: patch.name !== undefined ? patch.name : current.name,
      host: patch.host !== undefined ? patch.host : current.host,
      port: patch.port !== undefined ? patch.port : current.port,
      password:
        patch.password !== undefined ? patch.password : current.password,
      enabled: patch.enabled !== undefined ? patch.enabled : current.enabled,
      position:
        patch.position !== undefined ? patch.position : current.position,
      updatedAt: Date.now(),
    }
    this.db
      .prepare(
        `UPDATE host_remote
         SET name = ?, host = ?, port = ?, password = ?, enabled = ?, position = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        next.name,
        next.host,
        next.port,
        next.password,
        next.enabled ? 1 : 0,
        next.position,
        next.updatedAt,
        id
      )
    return next
  }

  deleteRemoteHost(id: string): boolean {
    const result = this.db
      .prepare("DELETE FROM host_remote WHERE id = ?")
      .run(id)
    return Number(result.changes) > 0
  }
}

let sharedHostStore: HostStore | null = null

export const getHostStore = (): HostStore => {
  sharedHostStore ??= new HostStore()
  return sharedHostStore
}
