import { randomUUID } from "node:crypto"
import { mkdirSync } from "node:fs"
import { chmod, lstat, mkdir, open, rename, rm } from "node:fs/promises"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { logduck } from "@server/common/logduck/client"
import { FLCLASH_RULE_SETS_DIR, SETTINGS_DATABASE_FILE } from "@server/env"
import type {
  FlClashRuleEntry,
  FlClashRuleSet,
  UpsertFlClashRuleSetBody,
} from "@shared/api-contract"
import {
  isFlClashRuleType,
  isValidRuleSetSlug,
  normalizeRuleEntries,
  renderRuleSetYaml,
} from "@shared/flclash-rules"

/**
 * 可复用规则集的本应用持久化存储（settings.sqlite3 -> flclash_rule_sets）
 * 与标准 Mihomo classical YAML 原子导出（data/flclash/rule-sets/<slug>.yaml）。
 */

const TABLE = "flclash_rule_sets"
const LEGACY_TABLE = "clash_merge_config"

type RuleSetRow = {
  slug: string
  name: string
  description: string
  default_target: string
  rules_json: string
  created_at: number
  updated_at: number
}

const writeFileAtomic = async (
  filePath: string,
  content: string
): Promise<void> => {
  await mkdir(path.dirname(filePath), { recursive: true })
  const mode = await lstat(filePath)
    .then((info) => info.mode & 0o777)
    .catch(() => 0o644)
  const temp = path.join(
    path.dirname(filePath),
    `.ruleset.${randomUUID().replace(/-/g, "").slice(0, 16)}.tmp`
  )
  try {
    const handle = await open(temp, "wx", mode)
    try {
      await handle.writeFile(content, "utf8")
      await handle.sync()
    } finally {
      await handle.close()
    }
    await chmod(temp, mode)
    await rename(temp, filePath)
  } finally {
    await rm(temp, { force: true })
  }
}

const parseRulesJson = (raw: string): FlClashRuleEntry[] => {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.error(`解析 FlClash 规则集 JSON 失败：${detail}`, {
      tag: "flclash",
    })
    throw new Error(`解析 FlClash 规则集 JSON 失败：${detail}`, {
      cause: error,
    })
  }
  if (!Array.isArray(parsed)) {
    throw new Error("FlClash 规则集 JSON 不是数组")
  }
  const items: FlClashRuleEntry[] = []
  for (const item of parsed) {
    if (typeof item !== "object" || item === null) continue
    const record = item as Record<string, unknown>
    if (typeof record.type !== "string" || !isFlClashRuleType(record.type)) {
      continue
    }
    if (typeof record.value !== "string") continue
    items.push({
      type: record.type,
      value: record.value,
      ...(record.noResolve === true ? { noResolve: true } : {}),
      ...(typeof record.note === "string" && record.note.trim() !== ""
        ? { note: record.note.trim() }
        : {}),
    })
  }
  return normalizeRuleEntries(items)
}

export type LegacyCustomRule = {
  type: "DOMAIN" | "DOMAIN-SUFFIX" | "DOMAIN-KEYWORD" | "GEOSITE"
  value: string
  target: string
}

export class FlClashRuleSetStore {
  private readonly db: DatabaseSync

  constructor(
    dbFile: string,
    readonly ruleSetsDir: string
  ) {
    mkdirSync(path.dirname(dbFile), { recursive: true })
    mkdirSync(ruleSetsDir, { recursive: true })
    this.db = new DatabaseSync(dbFile, { timeout: 5000 })
    this.db.exec("PRAGMA journal_mode = WAL")
    this.db.exec("PRAGMA synchronous = NORMAL")
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS ${TABLE} (
        slug TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        default_target TEXT NOT NULL DEFAULT 'DIRECT',
        rules_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_flclash_rule_sets_updated
        ON ${TABLE} (updated_at DESC);
    `)
  }

  localFilePathOf(slug: string): string {
    return path.join(this.ruleSetsDir, `${slug}.yaml`)
  }

  private toRuleSet(row: RuleSetRow): FlClashRuleSet {
    return {
      slug: row.slug,
      name: row.name,
      description: row.description,
      defaultTarget: row.default_target,
      rules: parseRulesJson(row.rules_json),
      localFilePath: this.localFilePathOf(row.slug),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  list(): FlClashRuleSet[] {
    const rows = this.db
      .prepare(
        `SELECT slug, name, description, default_target, rules_json, created_at, updated_at
         FROM ${TABLE}
         ORDER BY updated_at DESC, slug ASC`
      )
      .all() as RuleSetRow[]
    return rows.map((row) => this.toRuleSet(row))
  }

  get(slug: string): FlClashRuleSet | null {
    if (!isValidRuleSetSlug(slug)) return null
    const row = this.db
      .prepare(
        `SELECT slug, name, description, default_target, rules_json, created_at, updated_at
         FROM ${TABLE}
         WHERE slug = ?`
      )
      .get(slug) as RuleSetRow | undefined
    return row ? this.toRuleSet(row) : null
  }

  async upsert(
    slug: string,
    input: UpsertFlClashRuleSetBody
  ): Promise<FlClashRuleSet> {
    const now = Math.floor(Date.now() / 1000)
    const existing = this.get(slug)
    const createdAt = existing?.createdAt ?? now
    const normalizedRules = normalizeRuleEntries(input.rules)
    const name = input.name.trim()
    const description = (input.description ?? "").trim()
    const defaultTarget = (input.defaultTarget ?? "DIRECT").trim() || "DIRECT"

    // 先原子写出 YAML，确保文件系统可用后再落库
    await writeFileAtomic(
      this.localFilePathOf(slug),
      renderRuleSetYaml(normalizedRules)
    )

    this.db
      .prepare(
        `INSERT INTO ${TABLE}
          (slug, name, description, default_target, rules_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(slug) DO UPDATE SET
           name = excluded.name,
           description = excluded.description,
           default_target = excluded.default_target,
           rules_json = excluded.rules_json,
           updated_at = excluded.updated_at`
      )
      .run(
        slug,
        name,
        description,
        defaultTarget,
        JSON.stringify(normalizedRules),
        createdAt,
        now
      )

    return {
      slug,
      name,
      description,
      defaultTarget,
      rules: normalizedRules,
      localFilePath: this.localFilePathOf(slug),
      createdAt,
      updatedAt: now,
    }
  }

  async remove(slug: string): Promise<boolean> {
    if (!isValidRuleSetSlug(slug)) return false
    const result = this.db
      .prepare(`DELETE FROM ${TABLE} WHERE slug = ?`)
      .run(slug)
    await rm(this.localFilePathOf(slug), { force: true })
    return Number(result.changes) > 0
  }

  /** 只读读取历史 clash_merge_config 中的自定义域名规则，方便老用户一键迁移。 */
  readLegacyCustomRules(): LegacyCustomRule[] {
    try {
      const tableExists = this.db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?"
        )
        .get(LEGACY_TABLE) as { name?: string } | undefined
      if (!tableExists?.name) return []
      const row = this.db
        .prepare(`SELECT payload FROM ${LEGACY_TABLE} WHERE id = 1`)
        .get() as { payload?: string } | undefined
      if (!row?.payload) return []
      const parsed = JSON.parse(row.payload) as { customRules?: unknown }
      if (!Array.isArray(parsed.customRules)) return []
      const validTypes = new Set([
        "DOMAIN",
        "DOMAIN-SUFFIX",
        "DOMAIN-KEYWORD",
        "GEOSITE",
      ])
      const result: LegacyCustomRule[] = []
      for (const item of parsed.customRules) {
        if (typeof item !== "object" || item === null) continue
        const rec = item as Record<string, unknown>
        if (
          typeof rec.type === "string" &&
          validTypes.has(rec.type) &&
          typeof rec.value === "string" &&
          rec.value.trim() !== "" &&
          typeof rec.target === "string" &&
          rec.target.trim() !== ""
        ) {
          result.push({
            type: rec.type as LegacyCustomRule["type"],
            value: rec.value.trim(),
            target: rec.target.trim(),
          })
        }
      }
      return result
    } catch {
      return []
    }
  }

  close(): void {
    this.db.close()
  }
}

let singleton: FlClashRuleSetStore | null = null

export const getFlClashRuleSetStore = (): FlClashRuleSetStore => {
  singleton ??= new FlClashRuleSetStore(
    SETTINGS_DATABASE_FILE,
    FLCLASH_RULE_SETS_DIR
  )
  return singleton
}
