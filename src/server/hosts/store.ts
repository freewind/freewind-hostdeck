import { randomUUID } from "node:crypto"
import { mkdirSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { SETTINGS_DATABASE_FILE } from "@server/env"
import type { HostSource, RemoteHostSummary } from "@shared/api-contract"
import {
  HOST_LIMITS,
  type HostIconColorKey,
  type HostIconKey,
  type HostNetworkKind,
  LOCAL_HOST_ID,
  sortByHostOrder,
} from "@shared/hosts"

export type HostLocalSettingsRecord = {
  id: typeof LOCAL_HOST_ID
  instanceId: string
  displayName: string
  expiresAt: number | null
  icon: HostIconKey | null
  iconColor: HostIconColorKey | null
  networkKind: HostNetworkKind | null
  updatedAt: number
}

export type HostRemoteRecord = {
  id: string
  name: string
  host: string
  port: number
  source: HostSource
  instanceId: string | null
  enabled: boolean
  position: number
  expiresAt: number | null
  icon: HostIconKey | null
  iconColor: HostIconColorKey | null
  networkKind: HostNetworkKind | null
  createdAt: number
  updatedAt: number
}

type LocalRow = {
  id: string
  instance_id: string
  display_name: string
  expires_at: number | null
  icon: string | null
  icon_color: string | null
  network_kind: string | null
  host_order_json: string | null
  updated_at: number
}

type RemoteRow = {
  id: string
  name: string
  host: string
  port: number
  source: string
  instance_id: string | null
  enabled: number
  position: number
  expires_at: number | null
  icon: string | null
  icon_color: string | null
  network_kind: string | null
  created_at: number
  updated_at: number
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS host_local_settings (
    id TEXT PRIMARY KEY,
    instance_id TEXT NOT NULL,
    display_name TEXT NOT NULL,
    expires_at INTEGER,
    icon TEXT,
    icon_color TEXT,
    network_kind TEXT,
    host_order_json TEXT,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS host_remote (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    host TEXT NOT NULL,
    port INTEGER NOT NULL,
    source TEXT NOT NULL,
    instance_id TEXT,
    enabled INTEGER NOT NULL,
    position INTEGER NOT NULL,
    expires_at INTEGER,
    icon TEXT,
    icon_color TEXT,
    network_kind TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_host_remote_position
    ON host_remote (position, created_at, id);
`

const REMOTE_COLUMNS = `id, name, host, port, source, instance_id,
  enabled, position, expires_at, icon, icon_color, network_kind, created_at, updated_at`

const normalizeNetworkKind = (value: string | null): HostNetworkKind | null =>
  value === "lan" || value === "vps" ? value : null

const toLocalRecord = (row: LocalRow): HostLocalSettingsRecord => ({
  id: LOCAL_HOST_ID,
  instanceId: row.instance_id,
  displayName: row.display_name,
  expiresAt: row.expires_at ?? null,
  icon: (row.icon as HostIconKey | null) ?? null,
  iconColor: (row.icon_color as HostIconColorKey | null) ?? null,
  networkKind: normalizeNetworkKind(row.network_kind),
  updatedAt: row.updated_at,
})

const normalizeHostSource = (value: string): HostSource =>
  value === "lan" || value === "mdns" ? "lan" : "manual"

const toRemoteRecord = (row: RemoteRow): HostRemoteRecord => ({
  id: row.id,
  name: row.name,
  host: row.host,
  port: row.port,
  source: normalizeHostSource(row.source),
  instanceId: row.instance_id,
  enabled: row.enabled !== 0,
  position: row.position,
  expiresAt: row.expires_at ?? null,
  icon: (row.icon as HostIconKey | null) ?? null,
  iconColor: (row.icon_color as HostIconColorKey | null) ?? null,
  networkKind: normalizeNetworkKind(row.network_kind),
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
  source: record.source,
  instanceId: record.instanceId,
  enabled: record.enabled,
  position: record.position,
  expiresAt: record.expiresAt,
  icon: record.icon,
  iconColor: record.iconColor,
  networkKind: record.networkKind,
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
          expires_at INTEGER,
          icon TEXT,
          icon_color TEXT,
          network_kind TEXT,
          host_order_json TEXT,
          updated_at INTEGER NOT NULL
        );
        INSERT INTO host_local_settings_migrated (id, instance_id, display_name, expires_at, icon, icon_color, network_kind, host_order_json, updated_at)
          SELECT id, instance_id, display_name, NULL, NULL, NULL, NULL, NULL, updated_at FROM host_local_settings;
        DROP TABLE host_local_settings;
        ALTER TABLE host_local_settings_migrated RENAME TO host_local_settings;
        COMMIT;
      `)
    } else {
      if (!localCols.includes("expires_at")) {
        this.db.exec(
          "ALTER TABLE host_local_settings ADD COLUMN expires_at INTEGER;"
        )
      }
      if (!localCols.includes("icon")) {
        this.db.exec("ALTER TABLE host_local_settings ADD COLUMN icon TEXT;")
      }
      if (!localCols.includes("icon_color")) {
        this.db.exec(
          "ALTER TABLE host_local_settings ADD COLUMN icon_color TEXT;"
        )
      }
      if (!localCols.includes("network_kind")) {
        this.db.exec(
          "ALTER TABLE host_local_settings ADD COLUMN network_kind TEXT;"
        )
      }
      if (!localCols.includes("host_order_json")) {
        this.db.exec(
          "ALTER TABLE host_local_settings ADD COLUMN host_order_json TEXT;"
        )
      }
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
    if (remoteCols.includes("password")) {
      this.db.exec("ALTER TABLE host_remote DROP COLUMN password;")
    }
    if (!remoteCols.includes("expires_at")) {
      this.db.exec("ALTER TABLE host_remote ADD COLUMN expires_at INTEGER;")
    }
    if (!remoteCols.includes("icon")) {
      this.db.exec("ALTER TABLE host_remote ADD COLUMN icon TEXT;")
    }
    if (!remoteCols.includes("icon_color")) {
      this.db.exec("ALTER TABLE host_remote ADD COLUMN icon_color TEXT;")
    }
    if (!remoteCols.includes("network_kind")) {
      this.db.exec("ALTER TABLE host_remote ADD COLUMN network_kind TEXT;")
    }
  }

  close(): void {
    this.db.close()
  }

  getLocalSettings(): HostLocalSettingsRecord {
    const existing = this.db
      .prepare(
        `SELECT id, instance_id, display_name, expires_at, icon, icon_color, network_kind, updated_at
         FROM host_local_settings WHERE id = ?`
      )
      .get(LOCAL_HOST_ID) as LocalRow | undefined
    if (existing) return toLocalRecord(existing)

    const now = Date.now()
    const created: HostLocalSettingsRecord = {
      id: LOCAL_HOST_ID,
      instanceId: randomUUID(),
      displayName: os.hostname() || "本机",
      expiresAt: null,
      icon: null,
      iconColor: null,
      networkKind: null,
      updatedAt: now,
    }
    this.db
      .prepare(
        `INSERT INTO host_local_settings (
          id, instance_id, display_name, expires_at, icon, icon_color, network_kind, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        created.id,
        created.instanceId,
        created.displayName,
        created.expiresAt,
        created.icon,
        created.iconColor,
        created.networkKind,
        created.updatedAt
      )
    return created
  }

  updateLocalSettings(patch: {
    displayName?: string
    expiresAt?: number | null
    icon?: HostIconKey | null
    iconColor?: HostIconColorKey | null
    networkKind?: HostNetworkKind | null
  }): HostLocalSettingsRecord {
    const current = this.getLocalSettings()
    const next: HostLocalSettingsRecord = {
      ...current,
      displayName:
        patch.displayName !== undefined
          ? patch.displayName.trim()
          : current.displayName,
      expiresAt:
        patch.expiresAt !== undefined ? patch.expiresAt : current.expiresAt,
      icon: patch.icon !== undefined ? patch.icon : current.icon,
      iconColor:
        patch.iconColor !== undefined ? patch.iconColor : current.iconColor,
      networkKind:
        patch.networkKind !== undefined
          ? patch.networkKind
          : current.networkKind,
      updatedAt: Date.now(),
    }
    this.db
      .prepare(
        `UPDATE host_local_settings
         SET display_name = ?, expires_at = ?, icon = ?, icon_color = ?, network_kind = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        next.displayName,
        next.expiresAt,
        next.icon,
        next.iconColor,
        next.networkKind,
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
    source: HostSource
    instanceId: string | null
    enabled: boolean
    expiresAt?: number | null
    icon?: HostIconKey | null
    iconColor?: HostIconColorKey | null
    networkKind?: HostNetworkKind | null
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
      source: input.source,
      instanceId: input.instanceId,
      enabled: input.enabled,
      position: (maxRow?.max_pos ?? -1) + 1,
      expiresAt: input.expiresAt ?? null,
      icon: input.icon ?? null,
      iconColor: input.iconColor ?? null,
      networkKind: input.networkKind ?? null,
      createdAt: now,
      updatedAt: now,
    }
    this.db
      .prepare(
        `INSERT INTO host_remote (
          id, name, host, port, source, instance_id, enabled, position, expires_at, icon, icon_color, network_kind, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        record.id,
        record.name,
        record.host,
        record.port,
        record.source,
        record.instanceId,
        record.enabled ? 1 : 0,
        record.position,
        record.expiresAt,
        record.icon,
        record.iconColor,
        record.networkKind,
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
      enabled?: boolean
      position?: number
      expiresAt?: number | null
      icon?: HostIconKey | null
      iconColor?: HostIconColorKey | null
      networkKind?: HostNetworkKind | null
    }
  ): HostRemoteRecord | null {
    const current = this.getRemoteHostById(id)
    if (!current) return null
    const next: HostRemoteRecord = {
      ...current,
      name: patch.name !== undefined ? patch.name : current.name,
      host: patch.host !== undefined ? patch.host : current.host,
      port: patch.port !== undefined ? patch.port : current.port,
      enabled: patch.enabled !== undefined ? patch.enabled : current.enabled,
      position:
        patch.position !== undefined ? patch.position : current.position,
      expiresAt:
        patch.expiresAt !== undefined ? patch.expiresAt : current.expiresAt,
      icon: patch.icon !== undefined ? patch.icon : current.icon,
      iconColor:
        patch.iconColor !== undefined ? patch.iconColor : current.iconColor,
      networkKind:
        patch.networkKind !== undefined
          ? patch.networkKind
          : current.networkKind,
      updatedAt: Date.now(),
    }
    this.db
      .prepare(
        `UPDATE host_remote
         SET name = ?, host = ?, port = ?, enabled = ?, position = ?, expires_at = ?, icon = ?, icon_color = ?, network_kind = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        next.name,
        next.host,
        next.port,
        next.enabled ? 1 : 0,
        next.position,
        next.expiresAt,
        next.icon,
        next.iconColor,
        next.networkKind,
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

  getHostOrder(): string[] {
    const row = this.db
      .prepare("SELECT host_order_json FROM host_local_settings WHERE id = ?")
      .get(LOCAL_HOST_ID) as { host_order_json: string | null } | undefined
    if (!row?.host_order_json) return []
    try {
      const parsed: unknown = JSON.parse(row.host_order_json)
      return Array.isArray(parsed)
        ? parsed.filter((v): v is string => typeof v === "string")
        : []
    } catch {
      return []
    }
  }

  /** 按本机持久化 hostOrder 对「本机 + 远程主机」混合数组排序。 */
  sortWithLocal<T extends { id: string }>(
    items: readonly T[],
    local: HostLocalSettingsRecord,
    remotes: readonly HostRemoteRecord[]
  ): T[] {
    const order = this.getHostOrder()
    if (order.length === 0) return [...items]
    const remoteById = new Map(remotes.map((r) => [r.id, r]))
    return sortByHostOrder(
      items.map((item) => {
        const isLocal = item.id === LOCAL_HOST_ID
        const remote = isLocal ? undefined : remoteById.get(item.id)
        return {
          id: item.id,
          instanceId: isLocal ? local.instanceId : (remote?.instanceId ?? null),
          host: remote?.host,
          port: remote?.port,
          item,
        }
      }),
      order
    ).map((wrapped) => wrapped.item)
  }

  /** 按跨主机稳定顺序键（instanceId 或 host:port）保存本机顺序并同步重排 host_remote.position。 */
  applyHostOrder(order: readonly string[]): string[] {
    const normalized = [...new Set(order.map((s) => s.trim()).filter(Boolean))]
    const rank = new Map<string, number>()
    for (const [idx, key] of normalized.entries()) {
      rank.set(key, idx)
    }

    const remotes = this.listRemoteHosts()
    const scored = remotes.map((host, originalIndex) => {
      const byInstance = host.instanceId ? rank.get(host.instanceId) : undefined
      const byAddr = rank.get(`${host.host}:${host.port}`)
      const orderRank =
        byInstance !== undefined
          ? byInstance
          : byAddr !== undefined
            ? byAddr
            : normalized.length + originalIndex
      return { host, orderRank }
    })
    scored.sort((a, b) => a.orderRank - b.orderRank)

    const now = Date.now()
    this.db.exec("BEGIN;")
    try {
      this.getLocalSettings()
      this.db
        .prepare(
          `UPDATE host_local_settings
           SET host_order_json = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(JSON.stringify(normalized), now, LOCAL_HOST_ID)
      const stmt = this.db.prepare(
        "UPDATE host_remote SET position = ?, updated_at = ? WHERE id = ?"
      )
      for (const [idx, item] of scored.entries()) {
        if (item.host.position !== idx) {
          stmt.run(idx, now, item.host.id)
        }
      }
      this.db.exec("COMMIT;")
    } catch (error) {
      this.db.exec("ROLLBACK;")
      throw error
    }
    return normalized
  }
}

let sharedHostStore: HostStore | null = null

export const getHostStore = (): HostStore => {
  sharedHostStore ??= new HostStore()
  return sharedHostStore
}
