import { createHash, randomUUID } from "node:crypto"
import { mkdirSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { logduck } from "@server/common/logduck/client"
import { SETTINGS_DATABASE_FILE } from "@server/env"
import type {
  HostSource,
  HostSyncItem,
  HostSyncSnapshot,
  RemoteHostSummary,
} from "@shared/api-contract"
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
    sync_version INTEGER NOT NULL DEFAULT 0,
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
          sync_version INTEGER NOT NULL DEFAULT 0,
          updated_at INTEGER NOT NULL
        );
        INSERT INTO host_local_settings_migrated (id, instance_id, display_name, expires_at, icon, icon_color, network_kind, host_order_json, sync_version, updated_at)
          SELECT id, instance_id, display_name, NULL, NULL, NULL, NULL, NULL, 0, updated_at FROM host_local_settings;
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
      if (!localCols.includes("sync_version")) {
        this.db.exec(
          "ALTER TABLE host_local_settings ADD COLUMN sync_version INTEGER NOT NULL DEFAULT 0;"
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
      if (!Array.isArray(parsed)) {
        throw new Error("host_order_json 不是数组")
      }
      return parsed.filter((v): v is string => typeof v === "string")
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      logduck.error(`解析主机排序配置失败：${detail}`, { tag: "hosts" })
      throw new Error(`解析主机排序配置失败：${detail}`, { cause: error })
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

  getSyncVersion(): number {
    this.getLocalSettings()
    const row = this.db
      .prepare("SELECT sync_version FROM host_local_settings WHERE id = ?")
      .get(LOCAL_HOST_ID) as { sync_version: number } | undefined
    return row?.sync_version ?? 0
  }

  /** 本地配置变更时递增单调版本号，不依赖跨机系统时间一致。 */
  bumpSyncVersion(): number {
    const next = this.getSyncVersion() + 1
    this.db
      .prepare(
        "UPDATE host_local_settings SET sync_version = ?, updated_at = ? WHERE id = ?"
      )
      .run(next, Date.now(), LOCAL_HOST_ID)
    return next
  }

  /** 构建规范化的整份配置快照（含 SHA-256 digest，与 version/updatedAt 无关）。 */
  buildSyncSnapshot(
    localAddress: { host: string; port: number } | null
  ): HostSyncSnapshot {
    const local = this.getLocalSettings()
    const version = this.getSyncVersion()
    const remotes = this.listRemoteHosts()
    const keyToAddr = new Map<string, string>()

    const rawItems: Omit<HostSyncItem, "position">[] = []
    if (localAddress) {
      const addr = `${localAddress.host}:${localAddress.port}`
      keyToAddr.set(local.instanceId, addr)
      keyToAddr.set(LOCAL_HOST_ID, addr)
      keyToAddr.set(addr, addr)
      rawItems.push({
        host: localAddress.host,
        port: localAddress.port,
        name: local.displayName,
        source: "manual",
        instanceId: local.instanceId,
        enabled: true,
        expiresAt: local.expiresAt,
        icon: local.icon,
        iconColor: local.iconColor,
        networkKind: local.networkKind,
      })
    }

    for (const remote of remotes) {
      const addr = `${remote.host}:${remote.port}`
      if (
        localAddress &&
        addr === `${localAddress.host}:${localAddress.port}`
      ) {
        continue
      }
      if (remote.instanceId) keyToAddr.set(remote.instanceId, addr)
      keyToAddr.set(remote.id, addr)
      keyToAddr.set(addr, addr)
      rawItems.push({
        host: remote.host,
        port: remote.port,
        name: remote.name,
        source: remote.source,
        instanceId: remote.instanceId,
        enabled: remote.enabled,
        expiresAt: remote.expiresAt,
        icon: remote.icon,
        iconColor: remote.iconColor,
        networkKind: remote.networkKind,
      })
    }

    // 按 host:port 规范化排序，消除本机/远程存储顺序差异带来的伪分叉
    rawItems.sort((a, b) =>
      `${a.host}:${a.port}`.localeCompare(`${b.host}:${b.port}`)
    )

    const hostOrder = [
      ...new Set(this.getHostOrder().map((key) => keyToAddr.get(key) ?? key)),
    ]
    const orderIndex = new Map(hostOrder.map((addr, idx) => [addr, idx]))
    const hosts: HostSyncItem[] = rawItems.map((item, idx) => ({
      ...item,
      position: orderIndex.get(`${item.host}:${item.port}`) ?? idx,
    }))

    const digest = computeHostConfigDigest(hosts, hostOrder)
    return {
      version,
      updatedAt: local.updatedAt,
      digest,
      hosts,
      hostOrder,
    }
  }

  /** 按 content digest 乐观锁原子覆盖本地配置：拒绝陈旧/冲突写入。 */
  applySyncSnapshot(
    snapshot: HostSyncSnapshot,
    localAddresses: ReadonlySet<string>,
    expectedDigest: string,
    localAddress: { host: string; port: number } | null
  ):
    | {
        ok: true
        applied: boolean
        version: number
        digest: string
        previousDigest: string
      }
    | {
        ok: false
        status: 400 | 409
        message: string
        digest: string
      } {
    const current = this.buildSyncSnapshot(localAddress)
    if (expectedDigest !== current.digest) {
      return {
        ok: false,
        status: 409,
        message: "目标主机配置在确认后已发生变化，已拒绝覆盖，请刷新重新确认",
        digest: current.digest,
      }
    }

    const incomingDigest = computeHostConfigDigest(
      snapshot.hosts,
      snapshot.hostOrder
    )
    if (incomingDigest !== snapshot.digest) {
      return {
        ok: false,
        status: 400,
        message: "同步快照摘要校验失败，已拒绝写入",
        digest: current.digest,
      }
    }

    if (incomingDigest === current.digest) {
      return {
        ok: true,
        applied: false,
        version: current.version,
        digest: current.digest,
        previousDigest: current.digest,
      }
    }

    const appliedAt = snapshot.updatedAt
    const nextVersion = current.version + 1
    const existingRemotes = this.listRemoteHosts()
    const existingByAddr = new Map(
      existingRemotes.map((item) => [`${item.host}:${item.port}`, item])
    )
    const incomingRemoteAddrs = new Set<string>()
    const orderIndex = new Map(
      snapshot.hostOrder.map((addr, idx) => [addr, idx])
    )

    this.db.exec("BEGIN;")
    try {
      const insertStmt = this.db.prepare(
        `INSERT INTO host_remote (
          id, name, host, port, source, instance_id, enabled, position, expires_at, icon, icon_color, network_kind, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      const updateStmt = this.db.prepare(
        `UPDATE host_remote
         SET name = ?, source = ?, instance_id = ?, enabled = ?, position = ?, expires_at = ?, icon = ?, icon_color = ?, network_kind = ?, updated_at = ?
         WHERE id = ?`
      )

      for (const item of snapshot.hosts) {
        const addr = `${item.host}:${item.port}`
        const position = orderIndex.get(addr) ?? item.position
        if (localAddresses.has(addr)) {
          this.db
            .prepare(
              `UPDATE host_local_settings
               SET display_name = ?, expires_at = ?, icon = ?, icon_color = ?, network_kind = ?, updated_at = ?
               WHERE id = ?`
            )
            .run(
              item.name,
              item.expiresAt,
              item.icon,
              item.iconColor,
              item.networkKind,
              appliedAt,
              LOCAL_HOST_ID
            )
          continue
        }
        incomingRemoteAddrs.add(addr)
        const existing = existingByAddr.get(addr)
        if (existing) {
          updateStmt.run(
            item.name,
            item.source,
            item.instanceId ?? existing.instanceId,
            item.enabled ? 1 : 0,
            position,
            item.expiresAt,
            item.icon,
            item.iconColor,
            item.networkKind,
            appliedAt,
            existing.id
          )
        } else {
          insertStmt.run(
            randomUUID(),
            item.name,
            item.host,
            item.port,
            item.source,
            item.instanceId ?? null,
            item.enabled ? 1 : 0,
            position,
            item.expiresAt,
            item.icon,
            item.iconColor,
            item.networkKind,
            appliedAt,
            appliedAt
          )
        }
      }

      const deleteStmt = this.db.prepare("DELETE FROM host_remote WHERE id = ?")
      for (const existing of existingRemotes) {
        const addr = `${existing.host}:${existing.port}`
        if (!incomingRemoteAddrs.has(addr)) {
          deleteStmt.run(existing.id)
        }
      }

      this.db
        .prepare(
          `UPDATE host_local_settings
           SET host_order_json = ?, sync_version = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          JSON.stringify(snapshot.hostOrder),
          nextVersion,
          appliedAt,
          LOCAL_HOST_ID
        )
      this.db.exec("COMMIT;")
    } catch (error) {
      this.db.exec("ROLLBACK;")
      throw error
    }

    const verified = this.buildSyncSnapshot(localAddress)
    return {
      ok: true,
      applied: true,
      version: verified.version,
      digest: verified.digest,
      previousDigest: current.digest,
    }
  }
}

/**
 * 对主机配置内容计算确定性 SHA-256 摘要：
 * - 不包含 version、updatedAt 和冗余 position，仅反映实际主机集合与全局顺序；
 * - 任一主机独立计算的结果完全一致。
 */
export const computeHostConfigDigest = (
  hosts: readonly HostSyncItem[],
  hostOrder: readonly string[]
): string => {
  const canonicalHosts = [...hosts]
    .map((item) => ({
      host: item.host,
      port: item.port,
      name: item.name,
      source: item.source,
      instanceId: item.instanceId ?? null,
      enabled: item.enabled,
      expiresAt: item.expiresAt,
      icon: item.icon,
      iconColor: item.iconColor,
      networkKind: item.networkKind,
    }))
    .sort((a, b) => `${a.host}:${a.port}`.localeCompare(`${b.host}:${b.port}`))
  const canonicalOrder = [...new Set(hostOrder)]
  const payload = JSON.stringify({
    hosts: canonicalHosts,
    hostOrder: canonicalOrder,
  })
  return createHash("sha256").update(payload).digest("hex")
}

let sharedHostStore: HostStore | null = null

export const getHostStore = (): HostStore => {
  sharedHostStore ??= new HostStore()
  return sharedHostStore
}
