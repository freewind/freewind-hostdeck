import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { logduck } from "@server/common/logduck/client"
import { SETTINGS_DATABASE_FILE } from "@server/env"
import type {
  FlClashProfile,
  FlClashProfileRuleBinding,
  FlClashProxyGroup,
  FlClashProxyGroupType,
  FlClashSubscription,
} from "@shared/api-contract"
import type {
  UpsertFlClashProfileBodySchema,
  UpsertFlClashProxyGroupBodySchema,
  UpsertFlClashSubscriptionBodySchema,
} from "@shared/api-contract/schemas/flclash"
import { isValidRuleSetSlug } from "@shared/flclash-rules"
import type { z } from "zod"

type UpsertFlClashSubscriptionBody = z.output<
  typeof UpsertFlClashSubscriptionBodySchema
>
type UpsertFlClashProxyGroupBody = z.output<
  typeof UpsertFlClashProxyGroupBodySchema
>
type UpsertFlClashProfileBody = z.output<typeof UpsertFlClashProfileBodySchema>

/**
 * Mihomo 可插拔配置组装的持久化（settings.sqlite3）：
 * flclash_subscriptions（订阅积木）、flclash_proxy_groups（代理组积木）、
 * flclash_profiles（组装方案）与 flclash_builder_state（当前生效方案）。
 *
 * 重命名或删除积木时级联更新其它积木与方案中的引用，避免留下悬空目标。
 */

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS flclash_subscriptions (
    id TEXT PRIMARY KEY,
    url TEXT NOT NULL,
    interval_sec INTEGER NOT NULL DEFAULT 3600,
    filter TEXT NOT NULL DEFAULT '',
    exclude_filter TEXT NOT NULL DEFAULT '',
    health_check_enabled INTEGER NOT NULL DEFAULT 1,
    health_check_url TEXT NOT NULL DEFAULT 'https://www.gstatic.com/generate_204',
    health_check_interval INTEGER NOT NULL DEFAULT 600,
    file_path TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS flclash_proxy_groups (
    name TEXT PRIMARY KEY,
    group_type TEXT NOT NULL DEFAULT 'url-test',
    use_json TEXT NOT NULL DEFAULT '[]',
    proxies_json TEXT NOT NULL DEFAULT '[]',
    filter TEXT NOT NULL DEFAULT '',
    exclude_filter TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL DEFAULT 'https://www.gstatic.com/generate_204',
    interval_sec INTEGER NOT NULL DEFAULT 300,
    tolerance INTEGER,
    lazy INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS flclash_profiles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    subscription_ids_json TEXT NOT NULL DEFAULT '[]',
    proxy_group_names_json TEXT NOT NULL DEFAULT '[]',
    rule_set_bindings_json TEXT NOT NULL DEFAULT '[]',
    match_target TEXT NOT NULL DEFAULT 'DIRECT',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    last_applied_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS flclash_builder_state (
    id TEXT PRIMARY KEY,
    active_profile_id TEXT,
    last_applied_at INTEGER,
    last_backup_path TEXT
  );
`

export type BuilderState = {
  activeProfileId: string | null
  lastAppliedAt: number | null
  lastBackupPath: string | null
}

type SubscriptionRow = {
  id: string
  url: string
  interval_sec: number
  filter: string
  exclude_filter: string
  health_check_enabled: number
  health_check_url: string
  health_check_interval: number
  file_path: string
  created_at: number
  updated_at: number
}

type ProxyGroupRow = {
  name: string
  group_type: string
  use_json: string
  proxies_json: string
  filter: string
  exclude_filter: string
  url: string
  interval_sec: number
  tolerance: number | null
  lazy: number
  created_at: number
  updated_at: number
}

type ProfileRow = {
  id: string
  name: string
  description: string
  subscription_ids_json: string
  proxy_group_names_json: string
  rule_set_bindings_json: string
  match_target: string
  created_at: number
  updated_at: number
  last_applied_at: number | null
}

const nowSeconds = (): number => Math.floor(Date.now() / 1000)

export const normalizeUniqueStringList = (
  items: readonly string[]
): string[] => {
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of items) {
    const trimmed = item.trim()
    if (trimmed === "" || seen.has(trimmed)) continue
    seen.add(trimmed)
    out.push(trimmed)
  }
  return out
}

export const normalizeRuleBindings = (
  items: readonly { slug: string; target?: string | null }[]
): FlClashProfileRuleBinding[] => {
  const seen = new Set<string>()
  const out: FlClashProfileRuleBinding[] = []
  for (const item of items) {
    const slug = item.slug.trim()
    if (!isValidRuleSetSlug(slug) || seen.has(slug)) continue
    seen.add(slug)
    const target = item.target?.trim() ?? ""
    out.push({ slug, target: target === "" ? null : target })
  }
  return out
}

const decodeStringArray = (raw: string): string[] => {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      throw new Error("JSON 值不是数组")
    }
    return normalizeUniqueStringList(
      parsed.filter((item): item is string => typeof item === "string")
    )
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.error(`解析 FlClash Builder 字符串数组失败：${detail}`, {
      tag: "flclash",
    })
    throw new Error(`解析 FlClash Builder 字符串数组失败：${detail}`, {
      cause: error,
    })
  }
}

const decodeRuleBindings = (raw: string): FlClashProfileRuleBinding[] => {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      throw new Error("rule_bindings JSON 不是数组")
    }
    const bindings: FlClashProfileRuleBinding[] = []
    for (const item of parsed) {
      if (typeof item !== "object" || item === null) continue
      const record = item as Record<string, unknown>
      if (typeof record.slug !== "string") continue
      bindings.push({
        slug: record.slug,
        target: typeof record.target === "string" ? record.target : null,
      })
    }
    return normalizeRuleBindings(bindings)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.error(`解析 FlClash 规则集绑定 JSON 失败：${detail}`, {
      tag: "flclash",
    })
    throw new Error(`解析 FlClash 规则集绑定 JSON 失败：${detail}`, {
      cause: error,
    })
  }
}

const replaceInSlice = (
  items: readonly string[],
  oldValue: string,
  newValue: string
): string[] => {
  if (oldValue === "" || oldValue === newValue) return [...items]
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of items) {
    const value = item === oldValue ? newValue : item
    if (value === "" || seen.has(value)) continue
    seen.add(value)
    out.push(value)
  }
  return out
}

const removeFromSlice = (items: readonly string[], target: string): string[] =>
  items.filter((item) => item !== target)

export class FlClashBuilderStore {
  private readonly db: DatabaseSync

  constructor(dbFile: string = SETTINGS_DATABASE_FILE) {
    mkdirSync(path.dirname(dbFile), { recursive: true })
    this.db = new DatabaseSync(dbFile, { timeout: 5000 })
    this.db.exec("PRAGMA journal_mode = WAL")
    this.db.exec("PRAGMA synchronous = NORMAL")
    this.db.exec(SCHEMA)
  }

  private withTransaction<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE")
    try {
      const result = fn()
      this.db.exec("COMMIT")
      return result
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
  }

  getBuilderState(): BuilderState {
    const row = this.db
      .prepare(
        `SELECT active_profile_id, last_applied_at, last_backup_path
         FROM flclash_builder_state WHERE id = 'default'`
      )
      .get() as
      | {
          active_profile_id: string | null
          last_applied_at: number | null
          last_backup_path: string | null
        }
      | undefined
    if (!row) {
      return {
        activeProfileId: null,
        lastAppliedAt: null,
        lastBackupPath: null,
      }
    }
    return {
      activeProfileId: row.active_profile_id?.trim()
        ? row.active_profile_id
        : null,
      lastAppliedAt:
        row.last_applied_at !== null && row.last_applied_at > 0
          ? row.last_applied_at
          : null,
      lastBackupPath: row.last_backup_path?.trim()
        ? row.last_backup_path
        : null,
    }
  }

  saveBuilderAppliedState(
    profileId: string,
    appliedAt: number,
    backupPath: string
  ): void {
    this.withTransaction(() => {
      this.db
        .prepare(
          `INSERT INTO flclash_builder_state
             (id, active_profile_id, last_applied_at, last_backup_path)
           VALUES ('default', ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             active_profile_id = excluded.active_profile_id,
             last_applied_at = excluded.last_applied_at,
             last_backup_path = excluded.last_backup_path`
        )
        .run(profileId, appliedAt, backupPath)
      this.db
        .prepare("UPDATE flclash_profiles SET last_applied_at = ? WHERE id = ?")
        .run(appliedAt, profileId)
    })
  }

  /* ---------- 订阅积木 ---------- */

  private toSubscription(row: SubscriptionRow): FlClashSubscription {
    return {
      id: row.id,
      url: row.url,
      interval: row.interval_sec,
      filter: row.filter,
      excludeFilter: row.exclude_filter,
      healthCheckEnabled: row.health_check_enabled !== 0,
      healthCheckUrl: row.health_check_url,
      healthCheckInterval: row.health_check_interval,
      filePath: row.file_path,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  listSubscriptions(): FlClashSubscription[] {
    const rows = this.db
      .prepare(
        `SELECT id, url, interval_sec, filter, exclude_filter,
                health_check_enabled, health_check_url, health_check_interval,
                file_path, created_at, updated_at
         FROM flclash_subscriptions
         ORDER BY updated_at DESC, id ASC`
      )
      .all() as SubscriptionRow[]
    return rows.map((row) => this.toSubscription(row))
  }

  upsertSubscription(
    input: UpsertFlClashSubscriptionBody,
    originalId?: string
  ): FlClashSubscription {
    const now = nowSeconds()
    const item: FlClashSubscription = {
      id: input.id.trim(),
      url: input.url.trim(),
      interval: input.interval,
      filter: input.filter.trim(),
      excludeFilter: input.excludeFilter.trim(),
      healthCheckEnabled: input.healthCheckEnabled,
      healthCheckUrl: input.healthCheckUrl.trim(),
      healthCheckInterval: input.healthCheckInterval,
      filePath: input.filePath.trim(),
      createdAt: now,
      updatedAt: now,
    }
    const renamedFrom =
      originalId && originalId.trim() !== "" && originalId !== item.id
        ? originalId
        : ""
    return this.withTransaction(() => {
      const lookupId = renamedFrom || item.id
      const existing = this.db
        .prepare("SELECT created_at FROM flclash_subscriptions WHERE id = ?")
        .get(lookupId) as { created_at: number } | undefined
      item.createdAt = existing?.created_at ?? now
      if (renamedFrom) {
        this.db
          .prepare("DELETE FROM flclash_subscriptions WHERE id = ?")
          .run(renamedFrom)
        this.cascadeSubscriptionRename(renamedFrom, item.id)
      }
      this.db
        .prepare(
          `INSERT INTO flclash_subscriptions (
             id, url, interval_sec, filter, exclude_filter,
             health_check_enabled, health_check_url, health_check_interval,
             file_path, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             url = excluded.url,
             interval_sec = excluded.interval_sec,
             filter = excluded.filter,
             exclude_filter = excluded.exclude_filter,
             health_check_enabled = excluded.health_check_enabled,
             health_check_url = excluded.health_check_url,
             health_check_interval = excluded.health_check_interval,
             file_path = excluded.file_path,
             updated_at = excluded.updated_at`
        )
        .run(
          item.id,
          item.url,
          item.interval,
          item.filter,
          item.excludeFilter,
          item.healthCheckEnabled ? 1 : 0,
          item.healthCheckUrl,
          item.healthCheckInterval,
          item.filePath,
          item.createdAt,
          item.updatedAt
        )
      return item
    })
  }

  removeSubscription(id: string): boolean {
    return this.withTransaction(() => {
      const result = this.db
        .prepare("DELETE FROM flclash_subscriptions WHERE id = ?")
        .run(id)
      if (Number(result.changes) === 0) return false
      this.cascadeSubscriptionRename(id, "")
      return true
    })
  }

  private cascadeSubscriptionRename(oldId: string, newId: string): void {
    const groups = this.db
      .prepare("SELECT name, use_json FROM flclash_proxy_groups")
      .all() as { name: string; use_json: string }[]
    for (const group of groups) {
      const list = decodeStringArray(group.use_json)
      const next =
        newId === ""
          ? removeFromSlice(list, oldId)
          : replaceInSlice(list, oldId, newId)
      const encoded = JSON.stringify(next)
      if (encoded !== group.use_json) {
        this.db
          .prepare(
            "UPDATE flclash_proxy_groups SET use_json = ? WHERE name = ?"
          )
          .run(encoded, group.name)
      }
    }
    const profiles = this.db
      .prepare("SELECT id, subscription_ids_json FROM flclash_profiles")
      .all() as { id: string; subscription_ids_json: string }[]
    for (const profile of profiles) {
      const list = decodeStringArray(profile.subscription_ids_json)
      const next =
        newId === ""
          ? removeFromSlice(list, oldId)
          : replaceInSlice(list, oldId, newId)
      const encoded = JSON.stringify(next)
      if (encoded !== profile.subscription_ids_json) {
        this.db
          .prepare(
            "UPDATE flclash_profiles SET subscription_ids_json = ? WHERE id = ?"
          )
          .run(encoded, profile.id)
      }
    }
  }

  /* ---------- 代理组积木 ---------- */

  private toProxyGroup(row: ProxyGroupRow): FlClashProxyGroup {
    return {
      name: row.name,
      type: row.group_type as FlClashProxyGroupType,
      use: decodeStringArray(row.use_json),
      proxies: decodeStringArray(row.proxies_json),
      filter: row.filter,
      excludeFilter: row.exclude_filter,
      url: row.url,
      interval: row.interval_sec,
      tolerance: row.tolerance,
      lazy: row.lazy !== 0,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  listProxyGroups(): FlClashProxyGroup[] {
    const rows = this.db
      .prepare(
        `SELECT name, group_type, use_json, proxies_json, filter, exclude_filter,
                url, interval_sec, tolerance, lazy, created_at, updated_at
         FROM flclash_proxy_groups
         ORDER BY sort_order ASC, name ASC`
      )
      .all() as ProxyGroupRow[]
    return rows.map((row) => this.toProxyGroup(row))
  }

  upsertProxyGroup(
    input: UpsertFlClashProxyGroupBody,
    originalName?: string,
    /** 导入运行配置时按原顺序落库；-1 表示保留原排序或追加到末尾。 */
    sortOrder = -1
  ): FlClashProxyGroup {
    const now = nowSeconds()
    const renamedFrom =
      originalName && originalName.trim() !== "" && originalName !== input.name
        ? originalName
        : ""
    return this.withTransaction(() => {
      const lookupName = renamedFrom || input.name
      const existing = this.db
        .prepare(
          "SELECT created_at, sort_order FROM flclash_proxy_groups WHERE name = ?"
        )
        .get(lookupName) as
        | { created_at: number; sort_order: number }
        | undefined
      let order = sortOrder
      if (order < 0) {
        if (existing) {
          order = existing.sort_order
        } else {
          const maxRow = this.db
            .prepare(
              "SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM flclash_proxy_groups"
            )
            .get() as { max_order: number }
          order = maxRow.max_order + 1
        }
      }
      const item: FlClashProxyGroup = {
        name: input.name,
        type: input.type,
        use: normalizeUniqueStringList(input.use),
        proxies: normalizeUniqueStringList(input.proxies),
        filter: input.filter.trim(),
        excludeFilter: input.excludeFilter.trim(),
        url: input.url.trim(),
        interval: input.interval,
        tolerance: input.tolerance,
        lazy: input.lazy,
        createdAt: existing?.created_at ?? now,
        updatedAt: now,
      }
      if (renamedFrom) {
        this.db
          .prepare("DELETE FROM flclash_proxy_groups WHERE name = ?")
          .run(renamedFrom)
        this.cascadeProxyGroupRename(renamedFrom, item.name)
      }
      this.db
        .prepare(
          `INSERT INTO flclash_proxy_groups (
             name, group_type, use_json, proxies_json, filter, exclude_filter,
             url, interval_sec, tolerance, lazy, sort_order, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(name) DO UPDATE SET
             group_type = excluded.group_type,
             use_json = excluded.use_json,
             proxies_json = excluded.proxies_json,
             filter = excluded.filter,
             exclude_filter = excluded.exclude_filter,
             url = excluded.url,
             interval_sec = excluded.interval_sec,
             tolerance = excluded.tolerance,
             lazy = excluded.lazy,
             sort_order = excluded.sort_order,
             updated_at = excluded.updated_at`
        )
        .run(
          item.name,
          item.type,
          JSON.stringify(item.use),
          JSON.stringify(item.proxies),
          item.filter,
          item.excludeFilter,
          item.url,
          item.interval,
          item.tolerance,
          item.lazy ? 1 : 0,
          order,
          item.createdAt,
          item.updatedAt
        )
      return item
    })
  }

  removeProxyGroup(name: string): boolean {
    return this.withTransaction(() => {
      const result = this.db
        .prepare("DELETE FROM flclash_proxy_groups WHERE name = ?")
        .run(name)
      if (Number(result.changes) === 0) return false
      this.cascadeProxyGroupRename(name, "")
      return true
    })
  }

  /** 规则集表由 rule-sets-store 维护，首次启动尚未初始化时跳过级联更新。 */
  private hasRuleSetsTable(): boolean {
    const row = this.db
      .prepare(
        "SELECT 1 AS hit FROM sqlite_master WHERE type = 'table' AND name = 'flclash_rule_sets'"
      )
      .get() as { hit: number } | undefined
    return row !== undefined
  }

  private cascadeProxyGroupRename(oldName: string, newName: string): void {
    const groups = this.db
      .prepare("SELECT name, proxies_json FROM flclash_proxy_groups")
      .all() as { name: string; proxies_json: string }[]
    for (const group of groups) {
      const list = decodeStringArray(group.proxies_json)
      const next =
        newName === ""
          ? removeFromSlice(list, oldName)
          : replaceInSlice(list, oldName, newName)
      const encoded = JSON.stringify(next)
      if (encoded !== group.proxies_json) {
        this.db
          .prepare(
            "UPDATE flclash_proxy_groups SET proxies_json = ? WHERE name = ?"
          )
          .run(encoded, group.name)
      }
    }

    if (newName !== "" && this.hasRuleSetsTable()) {
      this.db
        .prepare(
          "UPDATE flclash_rule_sets SET default_target = ? WHERE default_target = ?"
        )
        .run(newName, oldName)
    }

    const profiles = this.db
      .prepare(
        `SELECT id, proxy_group_names_json, rule_set_bindings_json, match_target
         FROM flclash_profiles`
      )
      .all() as {
      id: string
      proxy_group_names_json: string
      rule_set_bindings_json: string
      match_target: string
    }[]
    for (const profile of profiles) {
      const groupsList = decodeStringArray(profile.proxy_group_names_json)
      const nextGroups =
        newName === ""
          ? removeFromSlice(groupsList, oldName)
          : replaceInSlice(groupsList, oldName, newName)
      const bindings = decodeRuleBindings(profile.rule_set_bindings_json).map(
        (binding) =>
          binding.target === oldName
            ? { ...binding, target: newName === "" ? null : newName }
            : binding
      )
      const nextMatch =
        profile.match_target === oldName && newName !== ""
          ? newName
          : profile.match_target
      const nextGroupsJson = JSON.stringify(nextGroups)
      const nextBindingsJson = JSON.stringify(bindings)
      if (
        nextGroupsJson !== profile.proxy_group_names_json ||
        nextBindingsJson !== profile.rule_set_bindings_json ||
        nextMatch !== profile.match_target
      ) {
        this.db
          .prepare(
            `UPDATE flclash_profiles
             SET proxy_group_names_json = ?, rule_set_bindings_json = ?, match_target = ?
             WHERE id = ?`
          )
          .run(nextGroupsJson, nextBindingsJson, nextMatch, profile.id)
      }
    }
  }

  /* ---------- 组装方案 ---------- */

  private toProfile(row: ProfileRow): FlClashProfile {
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      subscriptionIds: decodeStringArray(row.subscription_ids_json),
      proxyGroupNames: decodeStringArray(row.proxy_group_names_json),
      ruleSetBindings: decodeRuleBindings(row.rule_set_bindings_json),
      matchTarget: row.match_target,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      lastAppliedAt:
        row.last_applied_at !== null && row.last_applied_at > 0
          ? row.last_applied_at
          : null,
    }
  }

  listProfiles(): FlClashProfile[] {
    const rows = this.db
      .prepare(
        `SELECT id, name, description, subscription_ids_json, proxy_group_names_json,
                rule_set_bindings_json, match_target, created_at, updated_at, last_applied_at
         FROM flclash_profiles
         ORDER BY updated_at DESC, id ASC`
      )
      .all() as ProfileRow[]
    return rows.map((row) => this.toProfile(row))
  }

  getProfile(id: string): FlClashProfile | null {
    if (!isValidRuleSetSlug(id)) return null
    const row = this.db
      .prepare(
        `SELECT id, name, description, subscription_ids_json, proxy_group_names_json,
                rule_set_bindings_json, match_target, created_at, updated_at, last_applied_at
         FROM flclash_profiles WHERE id = ?`
      )
      .get(id) as ProfileRow | undefined
    return row ? this.toProfile(row) : null
  }

  upsertProfile(id: string, body: UpsertFlClashProfileBody): FlClashProfile {
    if (!isValidRuleSetSlug(id)) {
      throw new Error(`invalid profile id: ${id}`)
    }
    const now = nowSeconds()
    const existing = this.getProfile(id)
    const createdAt = existing?.createdAt ?? now
    const lastAppliedAt = existing?.lastAppliedAt ?? null
    const subscriptionIds = normalizeUniqueStringList(body.subscriptionIds)
    const proxyGroupNames = normalizeUniqueStringList(body.proxyGroupNames)
    const ruleSetBindings = normalizeRuleBindings(body.ruleSetBindings)
    const matchTarget = body.matchTarget.trim() || "DIRECT"
    const name = body.name.trim()
    const description = body.description.trim()
    this.db
      .prepare(
        `INSERT INTO flclash_profiles (
           id, name, description, subscription_ids_json, proxy_group_names_json,
           rule_set_bindings_json, match_target, created_at, updated_at, last_applied_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           description = excluded.description,
           subscription_ids_json = excluded.subscription_ids_json,
           proxy_group_names_json = excluded.proxy_group_names_json,
           rule_set_bindings_json = excluded.rule_set_bindings_json,
           match_target = excluded.match_target,
           updated_at = excluded.updated_at`
      )
      .run(
        id,
        name,
        description,
        JSON.stringify(subscriptionIds),
        JSON.stringify(proxyGroupNames),
        JSON.stringify(ruleSetBindings),
        matchTarget,
        createdAt,
        now,
        lastAppliedAt
      )
    return {
      id,
      name,
      description,
      subscriptionIds,
      proxyGroupNames,
      ruleSetBindings,
      matchTarget,
      createdAt,
      updatedAt: now,
      lastAppliedAt,
    }
  }

  removeProfile(id: string): boolean {
    if (!isValidRuleSetSlug(id)) return false
    return this.withTransaction(() => {
      const result = this.db
        .prepare("DELETE FROM flclash_profiles WHERE id = ?")
        .run(id)
      const changed = Number(result.changes) > 0
      if (changed) {
        this.db
          .prepare(
            "UPDATE flclash_builder_state SET active_profile_id = NULL WHERE active_profile_id = ?"
          )
          .run(id)
      }
      return changed
    })
  }

  /** 规则集删除后同步清理各方案里对应的绑定，避免残留失效引用。 */
  removeRuleSetFromProfiles(slug: string): void {
    const rows = this.db
      .prepare("SELECT id, rule_set_bindings_json FROM flclash_profiles")
      .all() as { id: string; rule_set_bindings_json: string }[]
    for (const row of rows) {
      const bindings = decodeRuleBindings(row.rule_set_bindings_json)
      const filtered = bindings.filter((binding) => binding.slug !== slug)
      if (filtered.length === bindings.length) continue
      this.db
        .prepare(
          "UPDATE flclash_profiles SET rule_set_bindings_json = ? WHERE id = ?"
        )
        .run(JSON.stringify(filtered), row.id)
    }
  }

  close(): void {
    this.db.close()
  }
}

let singleton: FlClashBuilderStore | null = null

export const getFlClashBuilderStore = (): FlClashBuilderStore => {
  singleton ??= new FlClashBuilderStore()
  return singleton
}
