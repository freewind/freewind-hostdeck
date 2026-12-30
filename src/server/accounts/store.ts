import crypto from "node:crypto"
import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { logduck } from "@server/common/logduck/client"
import { SETTINGS_DATABASE_FILE } from "@server/env"
import {
  ACCOUNTS_PLATFORM_IDS,
  type AccountPlatformId,
  type AccountPlatformStatus,
  computeAccountKeepaliveState,
  getAccountPlatformConfig,
} from "@shared/accounts"
import type {
  AccountRecordLogAction,
  AccountRecordSource,
  AccountsLineStatsResponse,
  AccountsSettings,
  AccountsSummaryResponse,
  AccountsSyncPayload,
  AccountsSyncSnapshot,
  ChromeProfileLink,
  CreateGoogleAssetBody,
  CreatePlatformAssetBody,
  CreateQqAssetBody,
  GoogleAssetAccount,
  GoogleAssetLog,
  GoogleAssetSource,
  GoogleAssetStats,
  GoogleAssetStatus,
  GoogleKeepaliveAction,
  PlatformAssetAccount,
  PlatformAssetLog,
  PlatformAssetStats,
  QqAccountStatus,
  QqAssetAccount,
  QqAssetLog,
  QqAssetStats,
  UpdateGoogleAssetBody,
  UpdatePlatformAssetBody,
  UpdateQqAssetBody,
} from "@shared/api-contract"
import type { RawChromeAccountCandidate } from "./chrome-scanner"

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS accounts_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS accounts_google (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    email_lower TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL DEFAULT '',
    gaia_id TEXT NOT NULL DEFAULT '',
    avatar_url TEXT NOT NULL DEFAULT '',
    hosted_domain TEXT NOT NULL DEFAULT '',
    password TEXT NOT NULL DEFAULT '',
    recovery_email TEXT NOT NULL DEFAULT '',
    recovery_phone TEXT NOT NULL DEFAULT '',
    totp_note TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active',
    services TEXT NOT NULL DEFAULT '[]',
    tags TEXT NOT NULL DEFAULT '[]',
    source TEXT NOT NULL DEFAULT 'manual',
    chrome_profiles TEXT NOT NULL DEFAULT '[]',
    keepalive_interval_days INTEGER NOT NULL DEFAULT 30,
    last_active_at INTEGER,
    last_keepalive_at INTEGER,
    line_id TEXT NOT NULL DEFAULT '',
    browser_profile TEXT NOT NULL DEFAULT '',
    registered_ip TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_accounts_google_updated
    ON accounts_google(updated_at DESC);

  CREATE TABLE IF NOT EXISTS accounts_google_logs (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    account_email TEXT NOT NULL,
    action TEXT NOT NULL,
    result TEXT NOT NULL DEFAULT 'ok',
    detail TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    FOREIGN KEY (account_id) REFERENCES accounts_google(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_accounts_google_logs_created
    ON accounts_google_logs(created_at DESC);

  CREATE TABLE IF NOT EXISTS accounts_qq (
    id TEXT PRIMARY KEY,
    qq_number TEXT NOT NULL UNIQUE,
    nickname TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    password TEXT NOT NULL DEFAULT '',
    bound_phone TEXT NOT NULL DEFAULT '',
    security_note TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active',
    services TEXT NOT NULL DEFAULT '[]',
    tags TEXT NOT NULL DEFAULT '[]',
    source TEXT NOT NULL DEFAULT 'manual',
    registered_at INTEGER,
    keepalive_interval_days INTEGER NOT NULL DEFAULT 30,
    last_active_at INTEGER,
    last_keepalive_at INTEGER,
    line_id TEXT NOT NULL DEFAULT '',
    browser_profile TEXT NOT NULL DEFAULT '',
    registered_ip TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_accounts_qq_updated
    ON accounts_qq(updated_at DESC);

  CREATE TABLE IF NOT EXISTS accounts_qq_logs (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    qq_number TEXT NOT NULL,
    action TEXT NOT NULL,
    result TEXT NOT NULL DEFAULT 'ok',
    detail TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    FOREIGN KEY (account_id) REFERENCES accounts_qq(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_accounts_qq_logs_created
    ON accounts_qq_logs(created_at DESC);

  CREATE TABLE IF NOT EXISTS accounts_platforms (
    id TEXT PRIMARY KEY,
    platform TEXT NOT NULL,
    handle TEXT NOT NULL,
    handle_lower TEXT NOT NULL,
    display_name TEXT NOT NULL DEFAULT '',
    bound_email TEXT NOT NULL DEFAULT '',
    bound_phone TEXT NOT NULL DEFAULT '',
    password TEXT NOT NULL DEFAULT '',
    security_note TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active',
    services TEXT NOT NULL DEFAULT '[]',
    tags TEXT NOT NULL DEFAULT '[]',
    source TEXT NOT NULL DEFAULT 'manual',
    registered_at INTEGER,
    keepalive_interval_days INTEGER NOT NULL DEFAULT 30,
    last_active_at INTEGER,
    last_keepalive_at INTEGER,
    line_id TEXT NOT NULL DEFAULT '',
    browser_profile TEXT NOT NULL DEFAULT '',
    registered_ip TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE(platform, handle_lower)
  );

  CREATE INDEX IF NOT EXISTS idx_accounts_platforms_lookup
    ON accounts_platforms(platform, updated_at DESC);

  CREATE TABLE IF NOT EXISTS accounts_platform_logs (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    platform TEXT NOT NULL,
    handle TEXT NOT NULL,
    action TEXT NOT NULL,
    result TEXT NOT NULL DEFAULT 'ok',
    detail TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    FOREIGN KEY (account_id) REFERENCES accounts_platforms(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_accounts_platform_logs_created
    ON accounts_platform_logs(platform, created_at DESC);
`

const parseJsonArray = <T>(raw: string): T[] => {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      throw new Error("JSON 值不是数组")
    }
    return parsed as T[]
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.error(`解析账号库 JSON 数组失败：${detail}`, { tag: "accounts" })
    throw new Error(`解析账号库 JSON 数组失败：${detail}`, { cause: error })
  }
}

type GoogleRow = {
  id: string
  email: string
  display_name: string
  gaia_id: string
  avatar_url: string
  hosted_domain: string
  password: string
  recovery_email: string
  recovery_phone: string
  totp_note: string
  status: string
  services: string
  tags: string
  source: string
  chrome_profiles: string
  keepalive_interval_days: number
  last_active_at: number | null
  last_keepalive_at: number | null
  line_id: string
  browser_profile: string
  registered_ip: string
  notes: string
  created_at: number
  updated_at: number
}

type GoogleLogRow = {
  id: string
  account_id: string
  account_email: string
  action: string
  result: string
  detail: string
  created_at: number
}

type QqRow = {
  id: string
  qq_number: string
  nickname: string
  email: string
  password: string
  bound_phone: string
  security_note: string
  status: string
  services: string
  tags: string
  source: string
  registered_at: number | null
  keepalive_interval_days: number
  last_active_at: number | null
  last_keepalive_at: number | null
  line_id: string
  browser_profile: string
  registered_ip: string
  notes: string
  created_at: number
  updated_at: number
}

type QqLogRow = {
  id: string
  account_id: string
  qq_number: string
  action: string
  result: string
  detail: string
  created_at: number
}

type PlatformRow = {
  id: string
  platform: string
  handle: string
  handle_lower: string
  display_name: string
  bound_email: string
  bound_phone: string
  password: string
  security_note: string
  status: string
  services: string
  tags: string
  source: string
  registered_at: number | null
  keepalive_interval_days: number
  last_active_at: number | null
  last_keepalive_at: number | null
  line_id: string
  browser_profile: string
  registered_ip: string
  notes: string
  created_at: number
  updated_at: number
}

type PlatformLogRow = {
  id: string
  account_id: string
  platform: string
  handle: string
  action: string
  result: string
  detail: string
  created_at: number
}

export const computeAccountsSyncDigest = (
  payload: AccountsSyncPayload
): string => {
  const canonical = {
    defaultKeepaliveDays: payload.defaultKeepaliveDays,
    warnBeforeDays: payload.warnBeforeDays,
    googleAccounts: [...payload.googleAccounts]
      .map((a) => ({
        ...a,
        services: [...a.services].sort(),
        tags: [...a.tags].sort(),
        chromeProfiles: [...a.chromeProfiles].sort((x, y) =>
          x.profileDir.localeCompare(y.profileDir)
        ),
      }))
      .sort((a, b) =>
        a.email.toLowerCase().localeCompare(b.email.toLowerCase())
      ),
    googleLogs: [...payload.googleLogs].sort((a, b) =>
      a.id.localeCompare(b.id)
    ),
    qqAccounts: [...payload.qqAccounts]
      .map((a) => ({
        ...a,
        services: [...a.services].sort(),
        tags: [...a.tags].sort(),
      }))
      .sort((a, b) => a.qqNumber.localeCompare(b.qqNumber)),
    qqLogs: [...payload.qqLogs].sort((a, b) => a.id.localeCompare(b.id)),
    platformAccounts: [...payload.platformAccounts]
      .map((a) => ({
        ...a,
        services: [...a.services].sort(),
        tags: [...a.tags].sort(),
      }))
      .sort((a, b) =>
        `${a.platform}:${a.handle.toLowerCase()}`.localeCompare(
          `${b.platform}:${b.handle.toLowerCase()}`
        )
      ),
    platformLogs: [...payload.platformLogs].sort((a, b) =>
      a.id.localeCompare(b.id)
    ),
  }
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(canonical))
    .digest("hex")
}

export type ApplyAccountsSyncResult =
  | {
      ok: true
      applied: boolean
      previousDigest: string
      digest: string
      googleCount: number
      qqCount: number
      platformCount: number
    }
  | {
      ok: false
      status: 400 | 409
      message: string
      digest: string
    }

export class AccountsStore {
  private readonly db: DatabaseSync
  readonly dbFile: string
  private readonly defaultChromeDir: string

  constructor(dbFile: string = SETTINGS_DATABASE_FILE, defaultChromeDir = "") {
    this.dbFile = dbFile
    this.defaultChromeDir = defaultChromeDir
    if (dbFile !== ":memory:") {
      mkdirSync(path.dirname(dbFile), { recursive: true })
    }
    this.db = new DatabaseSync(dbFile)
    this.db.exec(
      "PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON;"
    )
    this.db.exec(SCHEMA)
    this.ensureLineColumns()
  }

  private ensureLineColumns(): void {
    const tables = [
      "accounts_google",
      "accounts_qq",
      "accounts_platforms",
    ] as const
    const columns = ["line_id", "browser_profile", "registered_ip"] as const
    for (const table of tables) {
      const existing = new Set(
        (
          this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{
            name: string
          }>
        ).map((col) => col.name)
      )
      for (const col of columns) {
        if (!existing.has(col)) {
          if (col === "line_id" && existing.has("exit_id")) {
            this.db.exec(
              `ALTER TABLE ${table} RENAME COLUMN exit_id TO line_id`
            )
          } else {
            this.db.exec(
              `ALTER TABLE ${table} ADD COLUMN ${col} TEXT NOT NULL DEFAULT ''`
            )
          }
        }
      }
    }
  }

  close(): void {
    this.db.close()
  }

  private getMeta(key: string): string | null {
    const row = this.db
      .prepare("SELECT value FROM accounts_settings WHERE key = ?")
      .get(key) as { value: string } | undefined
    return row ? row.value : null
  }

  private setMeta(key: string, value: string): void {
    this.db
      .prepare(
        `INSERT INTO accounts_settings (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
      .run(key, value, Date.now())
  }

  getSettings(): AccountsSettings {
    const chromeUserDataDir =
      this.getMeta("chrome_user_data_dir") || this.defaultChromeDir
    const rawDefault = Number.parseInt(
      this.getMeta("default_keepalive_days") ?? "30",
      10
    )
    const rawWarn = Number.parseInt(this.getMeta("warn_before_days") ?? "7", 10)
    return {
      chromeUserDataDir,
      defaultKeepaliveDays:
        Number.isFinite(rawDefault) && rawDefault >= 1 ? rawDefault : 30,
      warnBeforeDays: Number.isFinite(rawWarn) && rawWarn >= 1 ? rawWarn : 7,
      databaseFile: this.dbFile,
    }
  }

  updateSettings(patch: {
    chromeUserDataDir?: string
    defaultKeepaliveDays?: number
    warnBeforeDays?: number
  }): AccountsSettings {
    if (patch.chromeUserDataDir !== undefined) {
      this.setMeta("chrome_user_data_dir", patch.chromeUserDataDir)
    }
    if (patch.defaultKeepaliveDays !== undefined) {
      this.setMeta("default_keepalive_days", String(patch.defaultKeepaliveDays))
    }
    if (patch.warnBeforeDays !== undefined) {
      this.setMeta("warn_before_days", String(patch.warnBeforeDays))
    }
    return this.getSettings()
  }

  hasInitialChromeSynced(): boolean {
    return this.getMeta("initial_chrome_synced") === "1"
  }

  markInitialChromeSynced(): void {
    this.setMeta("initial_chrome_synced", "1")
  }

  // ---------------- Google ----------------

  private mapGoogleRow(
    row: GoogleRow,
    warnBeforeDays: number,
    nowMs: number
  ): GoogleAssetAccount {
    return {
      id: row.id,
      email: row.email,
      displayName: row.display_name,
      gaiaId: row.gaia_id,
      avatarUrl: row.avatar_url,
      hostedDomain: row.hosted_domain,
      password: row.password,
      recoveryEmail: row.recovery_email,
      recoveryPhone: row.recovery_phone,
      totpNote: row.totp_note,
      status: row.status as GoogleAssetStatus,
      services: parseJsonArray<string>(row.services),
      tags: parseJsonArray<string>(row.tags),
      source: row.source as GoogleAssetSource,
      chromeProfiles: parseJsonArray<ChromeProfileLink>(row.chrome_profiles),
      keepaliveIntervalDays: row.keepalive_interval_days,
      lastActiveAt: row.last_active_at,
      lastKeepaliveAt: row.last_keepalive_at,
      lineId: row.line_id,
      browserProfile: row.browser_profile,
      registeredIp: row.registered_ip,
      notes: row.notes,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      keepalive: computeAccountKeepaliveState(
        row.last_active_at,
        row.last_keepalive_at,
        row.keepalive_interval_days,
        warnBeforeDays,
        nowMs
      ),
    }
  }

  private insertGoogleLog(entry: {
    accountId: string
    accountEmail: string
    action: GoogleKeepaliveAction
    result: "ok" | "warn" | "fail"
    detail: string
    createdAt?: number
  }): void {
    this.db
      .prepare(
        `INSERT INTO accounts_google_logs (id, account_id, account_email, action, result, detail, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        crypto.randomUUID(),
        entry.accountId,
        entry.accountEmail,
        entry.action,
        entry.result,
        entry.detail,
        entry.createdAt ?? Date.now()
      )
  }

  listGoogleAccounts(nowMs = Date.now()): GoogleAssetAccount[] {
    const { warnBeforeDays } = this.getSettings()
    const rows = this.db
      .prepare(
        `SELECT * FROM accounts_google
         ORDER BY COALESCE(last_active_at, last_keepalive_at, updated_at) DESC, email_lower ASC`
      )
      .all() as GoogleRow[]
    return rows.map((row) => this.mapGoogleRow(row, warnBeforeDays, nowMs))
  }

  getGoogleAccountById(
    id: string,
    nowMs = Date.now()
  ): GoogleAssetAccount | null {
    const { warnBeforeDays } = this.getSettings()
    const row = this.db
      .prepare("SELECT * FROM accounts_google WHERE id = ?")
      .get(id) as GoogleRow | undefined
    return row ? this.mapGoogleRow(row, warnBeforeDays, nowMs) : null
  }

  getGoogleAccountByEmail(
    email: string,
    nowMs = Date.now()
  ): GoogleAssetAccount | null {
    const { warnBeforeDays } = this.getSettings()
    const row = this.db
      .prepare("SELECT * FROM accounts_google WHERE email_lower = ?")
      .get(email.trim().toLowerCase()) as GoogleRow | undefined
    return row ? this.mapGoogleRow(row, warnBeforeDays, nowMs) : null
  }

  createGoogleAccount(
    input: CreateGoogleAssetBody,
    source: GoogleAssetSource = "manual"
  ): GoogleAssetAccount {
    const now = Date.now()
    const id = crypto.randomUUID()
    const email = input.email.trim()
    this.db
      .prepare(
        `INSERT INTO accounts_google (
          id, email, email_lower, display_name, gaia_id, avatar_url,
          hosted_domain, password, recovery_email, recovery_phone, totp_note,
          status, services, tags, source, chrome_profiles, keepalive_interval_days,
          last_active_at, last_keepalive_at, line_id, browser_profile, registered_ip, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, '', '', ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, NULL, NULL, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        email,
        email.toLowerCase(),
        input.displayName,
        input.hostedDomain,
        input.password,
        input.recoveryEmail,
        input.recoveryPhone,
        input.totpNote,
        input.status,
        JSON.stringify([...new Set(input.services)]),
        JSON.stringify([...new Set(input.tags)]),
        source,
        input.keepaliveIntervalDays,
        input.lineId ?? "",
        input.browserProfile ?? "",
        input.registeredIp ?? "",
        input.notes,
        now,
        now
      )
    if (source === "import") {
      this.insertGoogleLog({
        accountId: id,
        accountEmail: email,
        action: "import",
        result: "ok",
        detail: "通过批量文本导入账号",
        createdAt: now,
      })
    }
    const created = this.getGoogleAccountById(id, now)
    if (!created) throw new Error("创建 Google 账号后读取失败")
    return created
  }

  updateGoogleAccount(
    id: string,
    patch: UpdateGoogleAssetBody
  ): GoogleAssetAccount | null {
    const existing = this.getGoogleAccountById(id)
    if (!existing) return null
    const now = Date.now()
    const nextEmail =
      patch.email !== undefined ? patch.email.trim() : existing.email
    const nextStatus = patch.status ?? existing.status

    this.db
      .prepare(
        `UPDATE accounts_google SET
          email = ?, email_lower = ?, display_name = ?, hosted_domain = ?,
          password = ?, recovery_email = ?, recovery_phone = ?, totp_note = ?,
          status = ?, services = ?, tags = ?, keepalive_interval_days = ?,
          line_id = ?, browser_profile = ?, registered_ip = ?,
          notes = ?, updated_at = ?
        WHERE id = ?`
      )
      .run(
        nextEmail,
        nextEmail.toLowerCase(),
        patch.displayName ?? existing.displayName,
        patch.hostedDomain ?? existing.hostedDomain,
        patch.password ?? existing.password,
        patch.recoveryEmail ?? existing.recoveryEmail,
        patch.recoveryPhone ?? existing.recoveryPhone,
        patch.totpNote ?? existing.totpNote,
        nextStatus,
        JSON.stringify(
          patch.services !== undefined
            ? [...new Set(patch.services)]
            : existing.services
        ),
        JSON.stringify(
          patch.tags !== undefined ? [...new Set(patch.tags)] : existing.tags
        ),
        patch.keepaliveIntervalDays ?? existing.keepaliveIntervalDays,
        patch.lineId ?? existing.lineId,
        patch.browserProfile ?? existing.browserProfile,
        patch.registeredIp ?? existing.registeredIp,
        patch.notes ?? existing.notes,
        now,
        id
      )

    if (patch.status !== undefined && patch.status !== existing.status) {
      this.insertGoogleLog({
        accountId: id,
        accountEmail: nextEmail,
        action: "status_change",
        result: nextStatus === "active" ? "ok" : "warn",
        detail: `账号状态变更：${existing.status} → ${nextStatus}`,
        createdAt: now,
      })
    }
    return this.getGoogleAccountById(id, now)
  }

  deleteGoogleAccount(id: string): boolean {
    return (
      this.db.prepare("DELETE FROM accounts_google WHERE id = ?").run(id)
        .changes > 0
    )
  }

  recordGoogleKeepalive(
    accountId: string,
    options: {
      action: GoogleKeepaliveAction
      result?: "ok" | "warn" | "fail"
      detail: string
      status?: GoogleAssetStatus
      nowMs?: number
    }
  ): GoogleAssetAccount | null {
    const existing = this.getGoogleAccountById(accountId)
    if (!existing) return null
    const now = options.nowMs ?? Date.now()
    const nextStatus = options.status ?? existing.status

    this.db
      .prepare(
        `UPDATE accounts_google SET
          status = ?, last_active_at = ?, last_keepalive_at = ?, updated_at = ?
        WHERE id = ?`
      )
      .run(nextStatus, now, now, now, accountId)

    this.insertGoogleLog({
      accountId,
      accountEmail: existing.email,
      action: options.action,
      result: options.result ?? "ok",
      detail: options.detail,
      createdAt: now,
    })
    return this.getGoogleAccountById(accountId, now)
  }

  upsertChromeAccounts(candidates: RawChromeAccountCandidate[]): {
    added: number
    updated: number
    unchanged: number
  } {
    const settings = this.getSettings()
    const now = Date.now()
    let added = 0
    let updated = 0
    let unchanged = 0

    this.db.exec("BEGIN")
    try {
      for (const candidate of candidates) {
        const existing = this.getGoogleAccountByEmail(candidate.email, now)
        const profilesJson = JSON.stringify(candidate.chromeProfiles)
        const profileLabel = candidate.chromeProfiles
          .map((p) => `${p.profileName}(${p.profileDir})`)
          .join(", ")

        if (!existing) {
          const id = crypto.randomUUID()
          const defaultServices = candidate.hostedDomain
            ? ["Gmail", "Workspace"]
            : ["Gmail"]
          this.db
            .prepare(
              `INSERT INTO accounts_google (
                id, email, email_lower, display_name, gaia_id, avatar_url,
                hosted_domain, password, recovery_email, recovery_phone, totp_note,
                status, services, tags, source, chrome_profiles, keepalive_interval_days,
                last_active_at, last_keepalive_at, notes, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, '', '', '', '', 'active', ?, '[]', 'chrome', ?, ?, ?, NULL, '', ?, ?)`
            )
            .run(
              id,
              candidate.email,
              candidate.email.toLowerCase(),
              candidate.displayName,
              candidate.gaiaId,
              candidate.avatarUrl,
              candidate.hostedDomain,
              JSON.stringify(defaultServices),
              profilesJson,
              settings.defaultKeepaliveDays,
              candidate.activeTimeMs,
              now,
              now
            )
          this.insertGoogleLog({
            accountId: id,
            accountEmail: candidate.email,
            action: "chrome_sync",
            result: "ok",
            detail: `从本机 Chrome 自动发现并入库（${profileLabel}）`,
            createdAt: now,
          })
          added += 1
          continue
        }

        const nextDisplayName = existing.displayName || candidate.displayName
        const nextGaiaId = candidate.gaiaId || existing.gaiaId
        const nextAvatarUrl = candidate.avatarUrl || existing.avatarUrl
        const nextHostedDomain = candidate.hostedDomain || existing.hostedDomain
        const nextLastActive =
          candidate.activeTimeMs !== null &&
          (existing.lastActiveAt === null ||
            candidate.activeTimeMs > existing.lastActiveAt)
            ? candidate.activeTimeMs
            : existing.lastActiveAt

        const changed =
          nextDisplayName !== existing.displayName ||
          nextGaiaId !== existing.gaiaId ||
          nextAvatarUrl !== existing.avatarUrl ||
          nextHostedDomain !== existing.hostedDomain ||
          nextLastActive !== existing.lastActiveAt ||
          profilesJson !== JSON.stringify(existing.chromeProfiles)

        if (!changed) {
          unchanged += 1
          continue
        }

        this.db
          .prepare(
            `UPDATE accounts_google SET
              display_name = ?, gaia_id = ?, avatar_url = ?, hosted_domain = ?,
              chrome_profiles = ?, last_active_at = ?, updated_at = ?
            WHERE id = ?`
          )
          .run(
            nextDisplayName,
            nextGaiaId,
            nextAvatarUrl,
            nextHostedDomain,
            profilesJson,
            nextLastActive,
            now,
            existing.id
          )
        this.insertGoogleLog({
          accountId: existing.id,
          accountEmail: existing.email,
          action: "chrome_sync",
          result: "ok",
          detail: `更新 Chrome 活跃时间与 Profile 关联（${profileLabel}）`,
          createdAt: now,
        })
        updated += 1
      }
      this.db.exec("COMMIT")
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
    return { added, updated, unchanged }
  }

  listGoogleLogs(options?: {
    accountId?: string
    limit?: number
  }): GoogleAssetLog[] {
    const limit = Math.min(Math.max(options?.limit ?? 80, 1), 500)
    const rows = options?.accountId
      ? (this.db
          .prepare(
            `SELECT * FROM accounts_google_logs
             WHERE account_id = ?
             ORDER BY created_at DESC, rowid DESC
             LIMIT ?`
          )
          .all(options.accountId, limit) as GoogleLogRow[])
      : (this.db
          .prepare(
            `SELECT * FROM accounts_google_logs
             ORDER BY created_at DESC, rowid DESC
             LIMIT ?`
          )
          .all(limit) as GoogleLogRow[])
    return rows.map((row) => ({
      id: row.id,
      accountId: row.account_id,
      accountEmail: row.account_email,
      action: row.action as GoogleKeepaliveAction,
      result: row.result as "ok" | "warn" | "fail",
      detail: row.detail,
      createdAt: row.created_at,
    }))
  }

  computeGoogleStats(accounts: GoogleAssetAccount[]): GoogleAssetStats {
    const stats: GoogleAssetStats = {
      total: accounts.length,
      active: 0,
      attention: 0,
      suspended: 0,
      disabled: 0,
      healthy: 0,
      dueSoon: 0,
      overdue: 0,
      unknown: 0,
      chromeLinked: 0,
    }
    for (const acc of accounts) {
      stats[acc.status] += 1
      if (acc.chromeProfiles.length > 0) stats.chromeLinked += 1
      if (acc.keepalive.health === "healthy") stats.healthy += 1
      else if (acc.keepalive.health === "due_soon") stats.dueSoon += 1
      else if (acc.keepalive.health === "overdue") stats.overdue += 1
      else stats.unknown += 1
    }
    return stats
  }

  // ---------------- QQ ----------------

  private mapQqRow(
    row: QqRow,
    warnBeforeDays: number,
    nowMs: number
  ): QqAssetAccount {
    return {
      id: row.id,
      qqNumber: row.qq_number,
      nickname: row.nickname,
      email: row.email || `${row.qq_number}@qq.com`,
      password: row.password,
      boundPhone: row.bound_phone,
      securityNote: row.security_note,
      status: row.status as QqAccountStatus,
      services: parseJsonArray<string>(row.services),
      tags: parseJsonArray<string>(row.tags),
      source: row.source as AccountRecordSource,
      registeredAt: row.registered_at,
      keepaliveIntervalDays: row.keepalive_interval_days,
      lastActiveAt: row.last_active_at,
      lastKeepaliveAt: row.last_keepalive_at,
      lineId: row.line_id,
      browserProfile: row.browser_profile,
      registeredIp: row.registered_ip,
      notes: row.notes,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      keepalive: computeAccountKeepaliveState(
        row.last_active_at,
        row.last_keepalive_at,
        row.keepalive_interval_days,
        warnBeforeDays,
        nowMs
      ),
    }
  }

  private insertQqLog(entry: {
    accountId: string
    qqNumber: string
    action: AccountRecordLogAction
    result: "ok" | "warn" | "fail"
    detail: string
    createdAt?: number
  }): void {
    this.db
      .prepare(
        `INSERT INTO accounts_qq_logs (id, account_id, qq_number, action, result, detail, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        crypto.randomUUID(),
        entry.accountId,
        entry.qqNumber,
        entry.action,
        entry.result,
        entry.detail,
        entry.createdAt ?? Date.now()
      )
  }

  listQqAccounts(nowMs = Date.now()): QqAssetAccount[] {
    const { warnBeforeDays } = this.getSettings()
    const rows = this.db
      .prepare(
        `SELECT * FROM accounts_qq
         ORDER BY COALESCE(last_active_at, last_keepalive_at, updated_at) DESC, qq_number ASC`
      )
      .all() as QqRow[]
    return rows.map((row) => this.mapQqRow(row, warnBeforeDays, nowMs))
  }

  getQqAccountById(id: string, nowMs = Date.now()): QqAssetAccount | null {
    const { warnBeforeDays } = this.getSettings()
    const row = this.db
      .prepare("SELECT * FROM accounts_qq WHERE id = ?")
      .get(id) as QqRow | undefined
    return row ? this.mapQqRow(row, warnBeforeDays, nowMs) : null
  }

  getQqAccountByNumber(
    qqNumber: string,
    nowMs = Date.now()
  ): QqAssetAccount | null {
    const { warnBeforeDays } = this.getSettings()
    const row = this.db
      .prepare("SELECT * FROM accounts_qq WHERE qq_number = ?")
      .get(qqNumber.trim()) as QqRow | undefined
    return row ? this.mapQqRow(row, warnBeforeDays, nowMs) : null
  }

  createQqAccount(input: CreateQqAssetBody): QqAssetAccount {
    const now = Date.now()
    const id = crypto.randomUUID()
    const qqNumber = input.qqNumber.trim()
    const email = input.email.trim() || `${qqNumber}@qq.com`
    const registeredAt =
      input.registeredAt !== undefined
        ? input.registeredAt
        : input.source === "guided_signup"
          ? now
          : null
    const initialTouch =
      input.initialCheckin || input.source === "guided_signup" ? now : null

    this.db
      .prepare(
        `INSERT INTO accounts_qq (
          id, qq_number, nickname, email, password, bound_phone, security_note,
          status, services, tags, source, registered_at, keepalive_interval_days,
          last_active_at, last_keepalive_at, line_id, browser_profile, registered_ip, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        qqNumber,
        input.nickname,
        email,
        input.password,
        input.boundPhone,
        input.securityNote,
        input.status,
        JSON.stringify([...new Set(input.services)]),
        JSON.stringify([...new Set(input.tags)]),
        input.source,
        registeredAt,
        input.keepaliveIntervalDays,
        initialTouch,
        initialTouch,
        input.lineId ?? "",
        input.browserProfile ?? "",
        input.registeredIp ?? "",
        input.notes,
        now,
        now
      )

    if (input.source === "guided_signup") {
      this.insertQqLog({
        accountId: id,
        qqNumber,
        action: "guided_signup",
        result: "ok",
        detail: `通过官方人工注册向导登记入库，已开启每 ${input.keepaliveIntervalDays} 天保活跟踪`,
        createdAt: now,
      })
    } else if (input.source === "import") {
      this.insertQqLog({
        accountId: id,
        qqNumber,
        action: "import",
        result: "ok",
        detail: "通过批量文本导入 QQ 号",
        createdAt: now,
      })
    } else if (input.initialCheckin) {
      this.insertQqLog({
        accountId: id,
        qqNumber,
        action: "checkin",
        result: "ok",
        detail: "新增 QQ 号并完成首次保活打卡",
        createdAt: now,
      })
    }

    const created = this.getQqAccountById(id, now)
    if (!created) throw new Error("创建 QQ 账号后读取失败")
    return created
  }

  updateQqAccount(id: string, patch: UpdateQqAssetBody): QqAssetAccount | null {
    const existing = this.getQqAccountById(id)
    if (!existing) return null
    const now = Date.now()
    const nextQq =
      patch.qqNumber !== undefined ? patch.qqNumber.trim() : existing.qqNumber
    const nextEmail =
      patch.email !== undefined
        ? patch.email.trim() || `${nextQq}@qq.com`
        : existing.email
    const nextStatus = patch.status ?? existing.status

    this.db
      .prepare(
        `UPDATE accounts_qq SET
          qq_number = ?, nickname = ?, email = ?, password = ?,
          bound_phone = ?, security_note = ?, status = ?, services = ?,
          tags = ?, registered_at = ?, keepalive_interval_days = ?,
          line_id = ?, browser_profile = ?, registered_ip = ?,
          notes = ?, updated_at = ?
        WHERE id = ?`
      )
      .run(
        nextQq,
        patch.nickname ?? existing.nickname,
        nextEmail,
        patch.password ?? existing.password,
        patch.boundPhone ?? existing.boundPhone,
        patch.securityNote ?? existing.securityNote,
        nextStatus,
        JSON.stringify(
          patch.services !== undefined
            ? [...new Set(patch.services)]
            : existing.services
        ),
        JSON.stringify(
          patch.tags !== undefined ? [...new Set(patch.tags)] : existing.tags
        ),
        patch.registeredAt !== undefined
          ? patch.registeredAt
          : existing.registeredAt,
        patch.keepaliveIntervalDays ?? existing.keepaliveIntervalDays,
        patch.lineId ?? existing.lineId,
        patch.browserProfile ?? existing.browserProfile,
        patch.registeredIp ?? existing.registeredIp,
        patch.notes ?? existing.notes,
        now,
        id
      )

    if (patch.status !== undefined && patch.status !== existing.status) {
      this.insertQqLog({
        accountId: id,
        qqNumber: nextQq,
        action: "status_change",
        result: nextStatus === "active" ? "ok" : "warn",
        detail: `账号状态变更：${existing.status} → ${nextStatus}`,
        createdAt: now,
      })
    }
    return this.getQqAccountById(id, now)
  }

  deleteQqAccount(id: string): boolean {
    return (
      this.db.prepare("DELETE FROM accounts_qq WHERE id = ?").run(id).changes >
      0
    )
  }

  recordQqKeepalive(
    accountId: string,
    options: {
      action: AccountRecordLogAction
      result?: "ok" | "warn" | "fail"
      detail: string
      status?: QqAccountStatus
      nowMs?: number
    }
  ): QqAssetAccount | null {
    const existing = this.getQqAccountById(accountId)
    if (!existing) return null
    const now = options.nowMs ?? Date.now()
    const nextStatus = options.status ?? existing.status

    this.db
      .prepare(
        `UPDATE accounts_qq SET
          status = ?, last_active_at = ?, last_keepalive_at = ?, updated_at = ?
        WHERE id = ?`
      )
      .run(nextStatus, now, now, now, accountId)

    this.insertQqLog({
      accountId,
      qqNumber: existing.qqNumber,
      action: options.action,
      result: options.result ?? "ok",
      detail: options.detail,
      createdAt: now,
    })
    return this.getQqAccountById(accountId, now)
  }

  listQqLogs(options?: { accountId?: string; limit?: number }): QqAssetLog[] {
    const limit = Math.min(Math.max(options?.limit ?? 80, 1), 500)
    const rows = options?.accountId
      ? (this.db
          .prepare(
            `SELECT * FROM accounts_qq_logs
             WHERE account_id = ?
             ORDER BY created_at DESC, rowid DESC
             LIMIT ?`
          )
          .all(options.accountId, limit) as QqLogRow[])
      : (this.db
          .prepare(
            `SELECT * FROM accounts_qq_logs
             ORDER BY created_at DESC, rowid DESC
             LIMIT ?`
          )
          .all(limit) as QqLogRow[])
    return rows.map((row) => ({
      id: row.id,
      accountId: row.account_id,
      qqNumber: row.qq_number,
      action: row.action as AccountRecordLogAction,
      result: row.result as "ok" | "warn" | "fail",
      detail: row.detail,
      createdAt: row.created_at,
    }))
  }

  computeQqStats(accounts: QqAssetAccount[]): QqAssetStats {
    const stats: QqAssetStats = {
      total: accounts.length,
      active: 0,
      attention: 0,
      frozen: 0,
      reclaimed: 0,
      disabled: 0,
      healthy: 0,
      dueSoon: 0,
      overdue: 0,
      unknown: 0,
    }
    for (const acc of accounts) {
      stats[acc.status] += 1
      if (acc.keepalive.health === "healthy") stats.healthy += 1
      else if (acc.keepalive.health === "due_soon") stats.dueSoon += 1
      else if (acc.keepalive.health === "overdue") stats.overdue += 1
      else stats.unknown += 1
    }
    return stats
  }

  // ---------------- 社交与开发平台 ----------------

  private normalizePlatformKey(
    platform: AccountPlatformId,
    handle: string
  ): string {
    const cfg = getAccountPlatformConfig(platform)
    const normalized = cfg.normalizeHandle(handle)
    return cfg.caseInsensitiveHandle ? normalized.toLowerCase() : normalized
  }

  private mapPlatformRow(
    row: PlatformRow,
    warnBeforeDays: number,
    nowMs: number
  ): PlatformAssetAccount {
    return {
      id: row.id,
      platform: row.platform as AccountPlatformId,
      handle: row.handle,
      displayName: row.display_name,
      boundEmail: row.bound_email,
      boundPhone: row.bound_phone,
      password: row.password,
      securityNote: row.security_note,
      status: row.status as AccountPlatformStatus,
      services: parseJsonArray<string>(row.services),
      tags: parseJsonArray<string>(row.tags),
      source: row.source as AccountRecordSource,
      registeredAt: row.registered_at,
      keepaliveIntervalDays: row.keepalive_interval_days,
      lastActiveAt: row.last_active_at,
      lastKeepaliveAt: row.last_keepalive_at,
      lineId: row.line_id,
      browserProfile: row.browser_profile,
      registeredIp: row.registered_ip,
      notes: row.notes,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      keepalive: computeAccountKeepaliveState(
        row.last_active_at,
        row.last_keepalive_at,
        row.keepalive_interval_days,
        warnBeforeDays,
        nowMs
      ),
    }
  }

  private insertPlatformLog(entry: {
    accountId: string
    platform: AccountPlatformId
    handle: string
    action: AccountRecordLogAction
    result: "ok" | "warn" | "fail"
    detail: string
    createdAt?: number
  }): void {
    this.db
      .prepare(
        `INSERT INTO accounts_platform_logs (id, account_id, platform, handle, action, result, detail, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        crypto.randomUUID(),
        entry.accountId,
        entry.platform,
        entry.handle,
        entry.action,
        entry.result,
        entry.detail,
        entry.createdAt ?? Date.now()
      )
  }

  listPlatformAccounts(
    platform: AccountPlatformId,
    nowMs = Date.now()
  ): PlatformAssetAccount[] {
    const { warnBeforeDays } = this.getSettings()
    const rows = this.db
      .prepare(
        `SELECT * FROM accounts_platforms
         WHERE platform = ?
         ORDER BY COALESCE(last_active_at, last_keepalive_at, updated_at) DESC, handle_lower ASC`
      )
      .all(platform) as PlatformRow[]
    return rows.map((row) => this.mapPlatformRow(row, warnBeforeDays, nowMs))
  }

  getPlatformAccountById(
    platform: AccountPlatformId,
    id: string,
    nowMs = Date.now()
  ): PlatformAssetAccount | null {
    const { warnBeforeDays } = this.getSettings()
    const row = this.db
      .prepare("SELECT * FROM accounts_platforms WHERE platform = ? AND id = ?")
      .get(platform, id) as PlatformRow | undefined
    return row ? this.mapPlatformRow(row, warnBeforeDays, nowMs) : null
  }

  getPlatformAccountByHandle(
    platform: AccountPlatformId,
    handle: string,
    nowMs = Date.now()
  ): PlatformAssetAccount | null {
    const { warnBeforeDays } = this.getSettings()
    const row = this.db
      .prepare(
        "SELECT * FROM accounts_platforms WHERE platform = ? AND handle_lower = ?"
      )
      .get(platform, this.normalizePlatformKey(platform, handle)) as
      | PlatformRow
      | undefined
    return row ? this.mapPlatformRow(row, warnBeforeDays, nowMs) : null
  }

  createPlatformAccount(
    platform: AccountPlatformId,
    input: CreatePlatformAssetBody
  ): PlatformAssetAccount {
    const cfg = getAccountPlatformConfig(platform)
    const now = Date.now()
    const id = crypto.randomUUID()
    const handle = cfg.normalizeHandle(input.handle)
    const handleLower = this.normalizePlatformKey(platform, handle)
    const registeredAt =
      input.registeredAt !== undefined
        ? input.registeredAt
        : input.source === "guided_signup"
          ? now
          : null
    const initialTouch =
      input.initialCheckin || input.source === "guided_signup" ? now : null

    this.db
      .prepare(
        `INSERT INTO accounts_platforms (
          id, platform, handle, handle_lower, display_name, bound_email, bound_phone,
          password, security_note, status, services, tags, source, registered_at,
          keepalive_interval_days, last_active_at, last_keepalive_at, line_id, browser_profile, registered_ip, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        platform,
        handle,
        handleLower,
        input.displayName,
        input.boundEmail,
        input.boundPhone,
        input.password,
        input.securityNote,
        input.status,
        JSON.stringify([...new Set(input.services)]),
        JSON.stringify([...new Set(input.tags)]),
        input.source,
        registeredAt,
        input.keepaliveIntervalDays,
        initialTouch,
        initialTouch,
        input.lineId ?? "",
        input.browserProfile ?? "",
        input.registeredIp ?? "",
        input.notes,
        now,
        now
      )

    if (input.source === "guided_signup") {
      this.insertPlatformLog({
        accountId: id,
        platform,
        handle,
        action: "guided_signup",
        result: "ok",
        detail: `通过官方人工注册向导登记入库，已开启每 ${input.keepaliveIntervalDays} 天保活跟踪`,
        createdAt: now,
      })
    } else if (input.source === "import") {
      this.insertPlatformLog({
        accountId: id,
        platform,
        handle,
        action: "import",
        result: "ok",
        detail: `通过批量文本导入 ${cfg.name} 账号`,
        createdAt: now,
      })
    } else if (input.initialCheckin) {
      this.insertPlatformLog({
        accountId: id,
        platform,
        handle,
        action: "checkin",
        result: "ok",
        detail: `新增 ${cfg.name} 账号并完成首次保活打卡`,
        createdAt: now,
      })
    }

    const created = this.getPlatformAccountById(platform, id, now)
    if (!created) throw new Error(`创建 ${cfg.name} 账号后读取失败`)
    return created
  }

  updatePlatformAccount(
    platform: AccountPlatformId,
    id: string,
    patch: UpdatePlatformAssetBody
  ): PlatformAssetAccount | null {
    const existing = this.getPlatformAccountById(platform, id)
    if (!existing) return null
    const cfg = getAccountPlatformConfig(platform)
    const now = Date.now()
    const nextHandle =
      patch.handle !== undefined
        ? cfg.normalizeHandle(patch.handle)
        : existing.handle
    const nextHandleLower = this.normalizePlatformKey(platform, nextHandle)
    const nextStatus = patch.status ?? existing.status

    this.db
      .prepare(
        `UPDATE accounts_platforms SET
          handle = ?, handle_lower = ?, display_name = ?, bound_email = ?,
          bound_phone = ?, password = ?, security_note = ?, status = ?,
          services = ?, tags = ?, registered_at = ?, keepalive_interval_days = ?,
          line_id = ?, browser_profile = ?, registered_ip = ?,
          notes = ?, updated_at = ?
        WHERE platform = ? AND id = ?`
      )
      .run(
        nextHandle,
        nextHandleLower,
        patch.displayName ?? existing.displayName,
        patch.boundEmail ?? existing.boundEmail,
        patch.boundPhone ?? existing.boundPhone,
        patch.password ?? existing.password,
        patch.securityNote ?? existing.securityNote,
        nextStatus,
        JSON.stringify(
          patch.services !== undefined
            ? [...new Set(patch.services)]
            : existing.services
        ),
        JSON.stringify(
          patch.tags !== undefined ? [...new Set(patch.tags)] : existing.tags
        ),
        patch.registeredAt !== undefined
          ? patch.registeredAt
          : existing.registeredAt,
        patch.keepaliveIntervalDays ?? existing.keepaliveIntervalDays,
        patch.lineId ?? existing.lineId,
        patch.browserProfile ?? existing.browserProfile,
        patch.registeredIp ?? existing.registeredIp,
        patch.notes ?? existing.notes,
        now,
        platform,
        id
      )

    if (patch.status !== undefined && patch.status !== existing.status) {
      this.insertPlatformLog({
        accountId: id,
        platform,
        handle: nextHandle,
        action: "status_change",
        result: nextStatus === "active" ? "ok" : "warn",
        detail: `账号状态变更：${existing.status} → ${nextStatus}`,
        createdAt: now,
      })
    }
    return this.getPlatformAccountById(platform, id, now)
  }

  deletePlatformAccount(platform: AccountPlatformId, id: string): boolean {
    return (
      this.db
        .prepare("DELETE FROM accounts_platforms WHERE platform = ? AND id = ?")
        .run(platform, id).changes > 0
    )
  }

  recordPlatformKeepalive(
    platform: AccountPlatformId,
    accountId: string,
    options: {
      action: AccountRecordLogAction
      result?: "ok" | "warn" | "fail"
      detail: string
      status?: AccountPlatformStatus
      nowMs?: number
    }
  ): PlatformAssetAccount | null {
    const existing = this.getPlatformAccountById(platform, accountId)
    if (!existing) return null
    const now = options.nowMs ?? Date.now()
    const nextStatus = options.status ?? existing.status

    this.db
      .prepare(
        `UPDATE accounts_platforms SET
          status = ?, last_active_at = ?, last_keepalive_at = ?, updated_at = ?
        WHERE platform = ? AND id = ?`
      )
      .run(nextStatus, now, now, now, platform, accountId)

    this.insertPlatformLog({
      accountId,
      platform,
      handle: existing.handle,
      action: options.action,
      result: options.result ?? "ok",
      detail: options.detail,
      createdAt: now,
    })
    return this.getPlatformAccountById(platform, accountId, now)
  }

  listPlatformLogs(
    platform: AccountPlatformId,
    options?: { accountId?: string; limit?: number }
  ): PlatformAssetLog[] {
    const limit = Math.min(Math.max(options?.limit ?? 80, 1), 500)
    const rows = options?.accountId
      ? (this.db
          .prepare(
            `SELECT * FROM accounts_platform_logs
             WHERE platform = ? AND account_id = ?
             ORDER BY created_at DESC, rowid DESC
             LIMIT ?`
          )
          .all(platform, options.accountId, limit) as PlatformLogRow[])
      : (this.db
          .prepare(
            `SELECT * FROM accounts_platform_logs
             WHERE platform = ?
             ORDER BY created_at DESC, rowid DESC
             LIMIT ?`
          )
          .all(platform, limit) as PlatformLogRow[])
    return rows.map((row) => ({
      id: row.id,
      accountId: row.account_id,
      platform: row.platform as AccountPlatformId,
      handle: row.handle,
      action: row.action as AccountRecordLogAction,
      result: row.result as "ok" | "warn" | "fail",
      detail: row.detail,
      createdAt: row.created_at,
    }))
  }

  computePlatformStats(accounts: PlatformAssetAccount[]): PlatformAssetStats {
    const stats: PlatformAssetStats = {
      total: accounts.length,
      active: 0,
      attention: 0,
      restricted: 0,
      banned: 0,
      disabled: 0,
      healthy: 0,
      dueSoon: 0,
      overdue: 0,
      unknown: 0,
    }
    for (const acc of accounts) {
      stats[acc.status] += 1
      if (acc.keepalive.health === "healthy") stats.healthy += 1
      else if (acc.keepalive.health === "due_soon") stats.dueSoon += 1
      else if (acc.keepalive.health === "overdue") stats.overdue += 1
      else stats.unknown += 1
    }
    return stats
  }

  getSummary(nowMs = Date.now()): AccountsSummaryResponse {
    const googleAccounts = this.listGoogleAccounts(nowMs)
    const googleStats = this.computeGoogleStats(googleAccounts)
    const qqAccounts = this.listQqAccounts(nowMs)
    const qqStats = this.computeQqStats(qqAccounts)
    const platforms = ACCOUNTS_PLATFORM_IDS.map((platform) => {
      const list = this.listPlatformAccounts(platform, nowMs)
      const st = this.computePlatformStats(list)
      return {
        platform,
        total: st.total,
        urgent: st.overdue + st.dueSoon,
      }
    })
    return {
      google: {
        total: googleStats.total,
        urgent: googleStats.overdue + googleStats.dueSoon,
      },
      qq: {
        total: qqStats.total,
        urgent: qqStats.overdue + qqStats.dueSoon,
      },
      platforms,
    }
  }

  // ---------------- 跨主机同步 ----------------

  getLineStats(): AccountsLineStatsResponse {
    const googleRows = this.db
      .prepare(
        "SELECT id, email, status, line_id, browser_profile, registered_ip FROM accounts_google ORDER BY updated_at DESC"
      )
      .all() as Array<{
      id: string
      email: string
      status: string
      line_id: string
      browser_profile: string
      registered_ip: string
    }>
    const qqRows = this.db
      .prepare(
        "SELECT id, qq_number, status, line_id, browser_profile, registered_ip FROM accounts_qq ORDER BY updated_at DESC"
      )
      .all() as Array<{
      id: string
      qq_number: string
      status: string
      line_id: string
      browser_profile: string
      registered_ip: string
    }>
    const platformRows = this.db
      .prepare(
        "SELECT id, platform, handle, status, line_id, browser_profile, registered_ip FROM accounts_platforms ORDER BY platform ASC, updated_at DESC"
      )
      .all() as Array<{
      id: string
      platform: string
      handle: string
      status: string
      line_id: string
      browser_profile: string
      registered_ip: string
    }>
    return {
      records: [
        ...googleRows.map((row) => ({
          accountId: row.id,
          platform: "google",
          handle: row.email,
          status: row.status,
          lineId: row.line_id,
          browserProfile: row.browser_profile,
          registeredIp: row.registered_ip,
        })),
        ...qqRows.map((row) => ({
          accountId: row.id,
          platform: "qq",
          handle: row.qq_number,
          status: row.status,
          lineId: row.line_id,
          browserProfile: row.browser_profile,
          registeredIp: row.registered_ip,
        })),
        ...platformRows.map((row) => ({
          accountId: row.id,
          platform: row.platform,
          handle: row.handle,
          status: row.status,
          lineId: row.line_id,
          browserProfile: row.browser_profile,
          registeredIp: row.registered_ip,
        })),
      ],
    }
  }

  buildSyncSnapshot(): AccountsSyncSnapshot {
    const settings = this.getSettings()
    const googleRows = this.db
      .prepare("SELECT * FROM accounts_google ORDER BY email_lower ASC")
      .all() as GoogleRow[]
    const googleLogRows = this.db
      .prepare("SELECT * FROM accounts_google_logs ORDER BY id ASC")
      .all() as GoogleLogRow[]
    const qqRows = this.db
      .prepare("SELECT * FROM accounts_qq ORDER BY qq_number ASC")
      .all() as QqRow[]
    const qqLogRows = this.db
      .prepare("SELECT * FROM accounts_qq_logs ORDER BY id ASC")
      .all() as QqLogRow[]
    const platformRows = this.db
      .prepare(
        "SELECT * FROM accounts_platforms ORDER BY platform ASC, handle_lower ASC"
      )
      .all() as PlatformRow[]
    const platformLogRows = this.db
      .prepare("SELECT * FROM accounts_platform_logs ORDER BY id ASC")
      .all() as PlatformLogRow[]

    const googleAccounts = googleRows.map((row) => ({
      id: row.id,
      email: row.email,
      displayName: row.display_name,
      gaiaId: row.gaia_id,
      avatarUrl: row.avatar_url,
      hostedDomain: row.hosted_domain,
      password: row.password,
      recoveryEmail: row.recovery_email,
      recoveryPhone: row.recovery_phone,
      totpNote: row.totp_note,
      status: row.status as GoogleAssetStatus,
      services: parseJsonArray<string>(row.services),
      tags: parseJsonArray<string>(row.tags),
      source: row.source as GoogleAssetSource,
      chromeProfiles: parseJsonArray<ChromeProfileLink>(row.chrome_profiles),
      keepaliveIntervalDays: row.keepalive_interval_days,
      lastActiveAt: row.last_active_at,
      lastKeepaliveAt: row.last_keepalive_at,
      lineId: row.line_id,
      browserProfile: row.browser_profile,
      registeredIp: row.registered_ip,
      notes: row.notes,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }))

    const googleLogs = googleLogRows.map((row) => ({
      id: row.id,
      accountId: row.account_id,
      accountEmail: row.account_email,
      action: row.action as GoogleKeepaliveAction,
      result: row.result as "ok" | "warn" | "fail",
      detail: row.detail,
      createdAt: row.created_at,
    }))

    const qqAccounts = qqRows.map((row) => ({
      id: row.id,
      qqNumber: row.qq_number,
      nickname: row.nickname,
      email: row.email || `${row.qq_number}@qq.com`,
      password: row.password,
      boundPhone: row.bound_phone,
      securityNote: row.security_note,
      status: row.status as QqAccountStatus,
      services: parseJsonArray<string>(row.services),
      tags: parseJsonArray<string>(row.tags),
      source: row.source as AccountRecordSource,
      registeredAt: row.registered_at,
      keepaliveIntervalDays: row.keepalive_interval_days,
      lastActiveAt: row.last_active_at,
      lastKeepaliveAt: row.last_keepalive_at,
      lineId: row.line_id,
      browserProfile: row.browser_profile,
      registeredIp: row.registered_ip,
      notes: row.notes,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }))

    const qqLogs = qqLogRows.map((row) => ({
      id: row.id,
      accountId: row.account_id,
      qqNumber: row.qq_number,
      action: row.action as AccountRecordLogAction,
      result: row.result as "ok" | "warn" | "fail",
      detail: row.detail,
      createdAt: row.created_at,
    }))

    const platformAccounts = platformRows.map((row) => ({
      id: row.id,
      platform: row.platform as AccountPlatformId,
      handle: row.handle,
      displayName: row.display_name,
      boundEmail: row.bound_email,
      boundPhone: row.bound_phone,
      password: row.password,
      securityNote: row.security_note,
      status: row.status as AccountPlatformStatus,
      services: parseJsonArray<string>(row.services),
      tags: parseJsonArray<string>(row.tags),
      source: row.source as AccountRecordSource,
      registeredAt: row.registered_at,
      keepaliveIntervalDays: row.keepalive_interval_days,
      lastActiveAt: row.last_active_at,
      lastKeepaliveAt: row.last_keepalive_at,
      lineId: row.line_id,
      browserProfile: row.browser_profile,
      registeredIp: row.registered_ip,
      notes: row.notes,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }))

    const platformLogs = platformLogRows.map((row) => ({
      id: row.id,
      accountId: row.account_id,
      platform: row.platform as AccountPlatformId,
      handle: row.handle,
      action: row.action as AccountRecordLogAction,
      result: row.result as "ok" | "warn" | "fail",
      detail: row.detail,
      createdAt: row.created_at,
    }))

    const payload: AccountsSyncPayload = {
      defaultKeepaliveDays: settings.defaultKeepaliveDays,
      warnBeforeDays: settings.warnBeforeDays,
      googleAccounts,
      googleLogs,
      qqAccounts,
      qqLogs,
      platformAccounts,
      platformLogs,
    }

    const updatedAtCandidates = [
      ...googleAccounts.map((r) => r.updatedAt),
      ...googleLogs.map((r) => r.createdAt),
      ...qqAccounts.map((r) => r.updatedAt),
      ...qqLogs.map((r) => r.createdAt),
      ...platformAccounts.map((r) => r.updatedAt),
      ...platformLogs.map((r) => r.createdAt),
    ]
    const updatedAt =
      updatedAtCandidates.length > 0 ? Math.max(...updatedAtCandidates) : 0

    return {
      version: 1,
      updatedAt,
      digest: computeAccountsSyncDigest(payload),
      ...payload,
    }
  }

  applySyncSnapshot(
    snapshot: AccountsSyncSnapshot,
    expectedDigest: string
  ): ApplyAccountsSyncResult {
    const recomputedIncoming = computeAccountsSyncDigest(snapshot)
    const current = this.buildSyncSnapshot()

    if (recomputedIncoming !== snapshot.digest) {
      return {
        ok: false,
        status: 400,
        message: "账号同步快照摘要校验失败，已拒绝写入",
        digest: current.digest,
      }
    }

    if (current.digest === snapshot.digest) {
      return {
        ok: true,
        applied: false,
        previousDigest: current.digest,
        digest: current.digest,
        googleCount: snapshot.googleAccounts.length,
        qqCount: snapshot.qqAccounts.length,
        platformCount: snapshot.platformAccounts.length,
      }
    }

    if (current.digest !== expectedDigest) {
      return {
        ok: false,
        status: 409,
        message: "目标主机账号数据已被其他操作修改（摘要不匹配），已拒绝覆盖",
        digest: current.digest,
      }
    }

    this.db.exec("BEGIN")
    try {
      this.db.exec(`
        DELETE FROM accounts_google_logs;
        DELETE FROM accounts_google;
        DELETE FROM accounts_qq_logs;
        DELETE FROM accounts_qq;
        DELETE FROM accounts_platform_logs;
        DELETE FROM accounts_platforms;
      `)

      const insertGoogle = this.db.prepare(
        `INSERT INTO accounts_google (
          id, email, email_lower, display_name, gaia_id, avatar_url,
          hosted_domain, password, recovery_email, recovery_phone, totp_note,
          status, services, tags, source, chrome_profiles, keepalive_interval_days,
          last_active_at, last_keepalive_at, line_id, browser_profile, registered_ip, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      for (const acc of snapshot.googleAccounts) {
        insertGoogle.run(
          acc.id,
          acc.email,
          acc.email.toLowerCase(),
          acc.displayName,
          acc.gaiaId,
          acc.avatarUrl,
          acc.hostedDomain,
          acc.password,
          acc.recoveryEmail,
          acc.recoveryPhone,
          acc.totpNote,
          acc.status,
          JSON.stringify(acc.services),
          JSON.stringify(acc.tags),
          acc.source,
          JSON.stringify(acc.chromeProfiles),
          acc.keepaliveIntervalDays,
          acc.lastActiveAt,
          acc.lastKeepaliveAt,
          acc.lineId,
          acc.browserProfile,
          acc.registeredIp,
          acc.notes,
          acc.createdAt,
          acc.updatedAt
        )
      }

      const insertGoogleLogStmt = this.db.prepare(
        `INSERT INTO accounts_google_logs (id, account_id, account_email, action, result, detail, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      for (const log of snapshot.googleLogs) {
        insertGoogleLogStmt.run(
          log.id,
          log.accountId,
          log.accountEmail,
          log.action,
          log.result,
          log.detail,
          log.createdAt
        )
      }

      const insertQq = this.db.prepare(
        `INSERT INTO accounts_qq (
          id, qq_number, nickname, email, password, bound_phone, security_note,
          status, services, tags, source, registered_at, keepalive_interval_days,
          last_active_at, last_keepalive_at, line_id, browser_profile, registered_ip, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      for (const acc of snapshot.qqAccounts) {
        insertQq.run(
          acc.id,
          acc.qqNumber,
          acc.nickname,
          acc.email,
          acc.password,
          acc.boundPhone,
          acc.securityNote,
          acc.status,
          JSON.stringify(acc.services),
          JSON.stringify(acc.tags),
          acc.source,
          acc.registeredAt,
          acc.keepaliveIntervalDays,
          acc.lastActiveAt,
          acc.lastKeepaliveAt,
          acc.lineId,
          acc.browserProfile,
          acc.registeredIp,
          acc.notes,
          acc.createdAt,
          acc.updatedAt
        )
      }

      const insertQqLogStmt = this.db.prepare(
        `INSERT INTO accounts_qq_logs (id, account_id, qq_number, action, result, detail, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      for (const log of snapshot.qqLogs) {
        insertQqLogStmt.run(
          log.id,
          log.accountId,
          log.qqNumber,
          log.action,
          log.result,
          log.detail,
          log.createdAt
        )
      }

      const insertPlatform = this.db.prepare(
        `INSERT INTO accounts_platforms (
          id, platform, handle, handle_lower, display_name, bound_email, bound_phone,
          password, security_note, status, services, tags, source, registered_at,
          keepalive_interval_days, last_active_at, last_keepalive_at, line_id, browser_profile, registered_ip, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      for (const acc of snapshot.platformAccounts) {
        insertPlatform.run(
          acc.id,
          acc.platform,
          acc.handle,
          this.normalizePlatformKey(acc.platform, acc.handle),
          acc.displayName,
          acc.boundEmail,
          acc.boundPhone,
          acc.password,
          acc.securityNote,
          acc.status,
          JSON.stringify(acc.services),
          JSON.stringify(acc.tags),
          acc.source,
          acc.registeredAt,
          acc.keepaliveIntervalDays,
          acc.lastActiveAt,
          acc.lastKeepaliveAt,
          acc.lineId,
          acc.browserProfile,
          acc.registeredIp,
          acc.notes,
          acc.createdAt,
          acc.updatedAt
        )
      }

      const insertPlatformLogStmt = this.db.prepare(
        `INSERT INTO accounts_platform_logs (id, account_id, platform, handle, action, result, detail, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      for (const log of snapshot.platformLogs) {
        insertPlatformLogStmt.run(
          log.id,
          log.accountId,
          log.platform,
          log.handle,
          log.action,
          log.result,
          log.detail,
          log.createdAt
        )
      }

      // 仅同步跨主机通用的保活策略默认值，保留目标主机自身的 chrome_user_data_dir。
      this.setMeta(
        "default_keepalive_days",
        String(snapshot.defaultKeepaliveDays)
      )
      this.setMeta("warn_before_days", String(snapshot.warnBeforeDays))
      this.markInitialChromeSynced()

      this.db.exec("COMMIT")
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }

    const updated = this.buildSyncSnapshot()
    return {
      ok: true,
      applied: true,
      previousDigest: current.digest,
      digest: updated.digest,
      googleCount: snapshot.googleAccounts.length,
      qqCount: snapshot.qqAccounts.length,
      platformCount: snapshot.platformAccounts.length,
    }
  }
}

let sharedAccountsStore: AccountsStore | null = null

export const getAccountsStore = (): AccountsStore => {
  sharedAccountsStore ??= new AccountsStore(SETTINGS_DATABASE_FILE)
  return sharedAccountsStore
}
