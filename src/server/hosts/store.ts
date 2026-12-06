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
  mdnsEnabled: boolean
  mdnsPreferredIp: string | null
  updatedAt: number
}

export type HostRemoteRecord = {
  id: string
  name: string
  host: string
  port: number
  password: string
  source: HostSource
  mdnsId: string | null
  enabled: boolean
  position: number
  createdAt: number
  updatedAt: number
}

type LocalRow = {
  id: string
  instance_id: string
  display_name: string
  mdns_enabled: number
  mdns_preferred_ip: string | null
  updated_at: number
}

type RemoteRow = {
  id: string
  name: string
  host: string
  port: number
  password: string
  source: string
  mdns_id: string | null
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
    mdns_enabled INTEGER NOT NULL,
    mdns_preferred_ip TEXT,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS host_remote (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    host TEXT NOT NULL,
    port INTEGER NOT NULL,
    password TEXT NOT NULL,
    source TEXT NOT NULL,
    mdns_id TEXT,
    enabled INTEGER NOT NULL,
    position INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_host_remote_position
    ON host_remote (position, created_at, id);
`

const REMOTE_COLUMNS = `id, name, host, port, password, source, mdns_id,
  enabled, position, created_at, updated_at`

const toLocalRecord = (row: LocalRow): HostLocalSettingsRecord => ({
  id: LOCAL_HOST_ID,
  instanceId: row.instance_id,
  displayName: row.display_name,
  mdnsEnabled: row.mdns_enabled !== 0,
  mdnsPreferredIp: row.mdns_preferred_ip,
  updatedAt: row.updated_at,
})

const isHostSource = (value: string): value is HostSource =>
  value === "manual" || value === "mdns"

const toRemoteRecord = (row: RemoteRow): HostRemoteRecord => ({
  id: row.id,
  name: row.name,
  host: row.host,
  port: row.port,
  password: row.password,
  source: isHostSource(row.source) ? row.source : "manual",
  mdnsId: row.mdns_id,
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
  mdnsId: record.mdnsId,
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
  }

  close(): void {
    this.db.close()
  }

  getLocalSettings(): HostLocalSettingsRecord {
    const existing = this.db
      .prepare(
        `SELECT id, instance_id, display_name, mdns_enabled, mdns_preferred_ip, updated_at
         FROM host_local_settings WHERE id = ?`
      )
      .get(LOCAL_HOST_ID) as LocalRow | undefined
    if (existing) return toLocalRecord(existing)

    const now = Date.now()
    const created: HostLocalSettingsRecord = {
      id: LOCAL_HOST_ID,
      instanceId: randomUUID(),
      displayName: os.hostname() || "本机",
      mdnsEnabled: true,
      mdnsPreferredIp: null,
      updatedAt: now,
    }
    this.db
      .prepare(
        `INSERT INTO host_local_settings (
          id, instance_id, display_name, mdns_enabled, mdns_preferred_ip, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        created.id,
        created.instanceId,
        created.displayName,
        created.mdnsEnabled ? 1 : 0,
        created.mdnsPreferredIp,
        created.updatedAt
      )
    return created
  }

  updateLocalSettings(patch: {
    displayName?: string
    mdnsEnabled?: boolean
    mdnsPreferredIp?: string | null
  }): HostLocalSettingsRecord {
    const current = this.getLocalSettings()
    const next: HostLocalSettingsRecord = {
      ...current,
      displayName:
        patch.displayName !== undefined
          ? patch.displayName.trim()
          : current.displayName,
      mdnsEnabled:
        patch.mdnsEnabled !== undefined
          ? patch.mdnsEnabled
          : current.mdnsEnabled,
      mdnsPreferredIp:
        patch.mdnsPreferredIp !== undefined
          ? patch.mdnsPreferredIp
          : current.mdnsPreferredIp,
      updatedAt: Date.now(),
    }
    this.db
      .prepare(
        `UPDATE host_local_settings
         SET display_name = ?, mdns_enabled = ?, mdns_preferred_ip = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        next.displayName,
        next.mdnsEnabled ? 1 : 0,
        next.mdnsPreferredIp,
        next.updatedAt,
        LOCAL_HOST_ID
      )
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
    mdnsId: string | null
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
      mdnsId: input.mdnsId,
      enabled: input.enabled,
      position: (maxRow?.max_pos ?? -1) + 1,
      createdAt: now,
      updatedAt: now,
    }
    this.db
      .prepare(
        `INSERT INTO host_remote (
          id, name, host, port, password, source, mdns_id, enabled, position, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        record.id,
        record.name,
        record.host,
        record.port,
        record.password,
        record.source,
        record.mdnsId,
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
