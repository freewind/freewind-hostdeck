import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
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
    pinned_json TEXT NOT NULL,
    other_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
`

const SYNC_TIMEOUT_MS = 8_000

type Row = {
  pinned_json: string
  other_json: string
  updated_at: number
}

export class GlobalMenuLayoutStore {
  private readonly db: DatabaseSync

  constructor(filePath: string = SETTINGS_DATABASE_FILE) {
    if (filePath !== ":memory:") {
      mkdirSync(path.dirname(filePath), { recursive: true })
    }
    this.db = new DatabaseSync(filePath)
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;")
    this.db.exec(SCHEMA)
  }

  getLayout(): GlobalMenuLayout {
    const row = this.db
      .prepare(
        "SELECT pinned_json, other_json, updated_at FROM global_menu_layout WHERE id = 1"
      )
      .get() as Row | undefined
    if (!row) {
      return normalizeMenuLayout()
    }
    try {
      const pinned = JSON.parse(row.pinned_json) as unknown
      const other = JSON.parse(row.other_json) as unknown
      return normalizeMenuLayout({
        pinned: Array.isArray(pinned) ? pinned.map(String) : undefined,
        other: Array.isArray(other) ? other.map(String) : undefined,
        updatedAt: row.updated_at,
      })
    } catch {
      return normalizeMenuLayout()
    }
  }

  saveLayout(input: {
    pinned: readonly string[]
    other: readonly string[]
    updatedAt?: number
  }): GlobalMenuLayout {
    const normalized = normalizeMenuLayout({
      pinned: input.pinned,
      other: input.other,
      updatedAt: input.updatedAt ?? Date.now(),
    })
    this.db
      .prepare(
        `INSERT INTO global_menu_layout (id, pinned_json, other_json, updated_at)
         VALUES (1, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           pinned_json = excluded.pinned_json,
           other_json = excluded.other_json,
           updated_at = excluded.updated_at`
      )
      .run(
        JSON.stringify(normalized.pinned),
        JSON.stringify(normalized.other),
        normalized.updatedAt
      )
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
          pinned: layout.pinned,
          other: layout.other,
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
