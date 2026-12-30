import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { logduck } from "@server/common/logduck/client"
import { SETTINGS_DATABASE_FILE } from "@server/env"
import { fetchHostWithRelay } from "@server/hosts/relay"
import type { HostStore } from "@server/hosts/store"
import type {
  GlobalMenuLayout,
  GlobalMenuLayoutSyncFailure,
} from "@shared/api-contract"
import { ApiPath } from "@shared/api-path"
import { normalizeMenuLayout } from "@shared/features"
import { describeError } from "@shared/format"
import { buildProxyTargetUrl } from "@shared/hosts"

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS global_menu_layout (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    recent_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
`

const SYNC_TIMEOUT_MS = 8_000

type Row = {
  recent_json: string
  updated_at: number
}

type LegacyRow = {
  pinned_json: string
  updated_at: number
}

type TableColumnInfo = {
  name: string
}

export class GlobalMenuLayoutStore {
  private readonly db: DatabaseSync

  constructor(filePath: string = SETTINGS_DATABASE_FILE) {
    if (filePath !== ":memory:") {
      mkdirSync(path.dirname(filePath), { recursive: true })
    }
    this.db = new DatabaseSync(filePath)
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;")
    this.ensureSchema()
  }

  private ensureSchema(): void {
    const columns = this.db
      .prepare("PRAGMA table_info(global_menu_layout)")
      .all() as TableColumnInfo[]

    if (columns.length === 0) {
      this.db.exec(SCHEMA)
      return
    }

    const hasRecent = columns.some((col) => col.name === "recent_json")
    if (hasRecent) return

    // 迁移旧版 pinned_json / other_json 表结构，保留原先置顶的常用项作为最近使用初值。
    const hasLegacyPinned = columns.some((col) => col.name === "pinned_json")
    let seededRecent: string[] = []
    let seededUpdatedAt = 0

    if (hasLegacyPinned) {
      const legacy = this.db
        .prepare(
          "SELECT pinned_json, updated_at FROM global_menu_layout WHERE id = 1"
        )
        .get() as LegacyRow | undefined
      if (legacy) {
        seededUpdatedAt = legacy.updated_at
        try {
          const parsed = JSON.parse(legacy.pinned_json) as unknown
          if (Array.isArray(parsed)) {
            seededRecent = parsed.map(String)
          }
        } catch {
          seededRecent = []
        }
      }
    }

    const normalized = normalizeMenuLayout({
      recent: seededRecent,
      updatedAt: seededUpdatedAt,
    })

    this.db.exec("BEGIN;")
    try {
      this.db.exec("DROP TABLE global_menu_layout;")
      this.db.exec(SCHEMA)
      this.db
        .prepare(
          `INSERT INTO global_menu_layout (id, recent_json, updated_at)
           VALUES (1, ?, ?)`
        )
        .run(JSON.stringify(normalized.recent), normalized.updatedAt)
      this.db.exec("COMMIT;")
    } catch (error) {
      this.db.exec("ROLLBACK;")
      throw error
    }
  }

  getLayout(): GlobalMenuLayout {
    const row = this.db
      .prepare(
        "SELECT recent_json, updated_at FROM global_menu_layout WHERE id = 1"
      )
      .get() as Row | undefined
    if (!row) {
      return normalizeMenuLayout()
    }
    try {
      const recent = JSON.parse(row.recent_json) as unknown
      if (!Array.isArray(recent)) {
        throw new Error("recent_json 不是数组")
      }
      return normalizeMenuLayout({
        recent: recent.map(String),
        updatedAt: row.updated_at,
      })
    } catch (error) {
      const detail = describeError(error)
      logduck.error(`解析菜单布局配置失败：${detail}`, { tag: "global" })
      throw new Error(`解析菜单布局配置失败：${detail}`, { cause: error })
    }
  }

  saveLayout(input: {
    recent: readonly string[]
    updatedAt?: number
  }): GlobalMenuLayout {
    const normalized = normalizeMenuLayout({
      recent: input.recent,
      updatedAt: input.updatedAt ?? Date.now(),
    })
    this.db
      .prepare(
        `INSERT INTO global_menu_layout (id, recent_json, updated_at)
         VALUES (1, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           recent_json = excluded.recent_json,
           updated_at = excluded.updated_at`
      )
      .run(JSON.stringify(normalized.recent), normalized.updatedAt)
    return normalized
  }

  close(): void {
    this.db.close()
  }
}

let sharedStore: GlobalMenuLayoutStore | null = null

export const getGlobalMenuLayoutStore = (): GlobalMenuLayoutStore => {
  sharedStore ??= new GlobalMenuLayoutStore()
  return sharedStore
}

/** 并发把全局菜单布局推送到所有已启用的远程主机（携带 fromSync 防止广播循环）。 */
export const syncMenuLayoutToRemotes = async (
  hostStore: HostStore,
  layout: GlobalMenuLayout
): Promise<{
  syncedHosts: string[]
  failedHosts: GlobalMenuLayoutSyncFailure[]
}> => {
  const remotes = hostStore.listRemoteHosts().filter((item) => item.enabled)
  if (remotes.length === 0) {
    return { syncedHosts: [], failedHosts: [] }
  }

  const results = await Promise.allSettled(
    remotes.map(async (remote) => {
      const url = buildProxyTargetUrl(
        remote.host,
        remote.port,
        ApiPath.globalMenuLayout
      )
      const { response } = await fetchHostWithRelay(hostStore, url, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recent: layout.recent,
          fromSync: true,
        }),
        timeoutMs: SYNC_TIMEOUT_MS,
      })
      if (!response.ok) {
        const text = await response.text().catch(() => "")
        const detail =
          response.status === 404
            ? "节点版本暂不支持全局菜单布局同步"
            : `HTTP ${response.status}${text ? ` ${text.slice(0, 80)}` : ""}`
        throw new Error(detail)
      }
      return remote.name
    })
  )

  const syncedHosts: string[] = []
  const failedHosts: GlobalMenuLayoutSyncFailure[] = []
  for (const [idx, result] of results.entries()) {
    const remote = remotes[idx]
    if (!remote) continue
    if (result.status === "fulfilled") {
      syncedHosts.push(remote.name)
    } else {
      failedHosts.push({
        hostId: remote.id,
        name: remote.name,
        reason: describeError(result.reason),
      })
    }
  }
  return { syncedHosts, failedHosts }
}
