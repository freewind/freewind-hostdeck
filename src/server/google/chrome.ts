import { execFile } from "node:child_process"
import { createDecipheriv, createHash, pbkdf2Sync } from "node:crypto"
import fs from "node:fs"
import fsp from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { promisify } from "node:util"
import { logduck } from "@server/common/logduck/client"
import { PublicOperationError } from "@server/common/public-error"
import type {
  GoogleChromeAccount,
  GoogleChromeCookieSummary,
  GoogleChromeInspectResponse,
  GoogleChromeLiveAccount,
  GoogleChromeOverview,
  GoogleChromeProfile,
  GoogleChromeSecretKind,
  GoogleChromeSecretResponse,
  GoogleGmailMessage,
  GoogleGmailUnread,
  GoogleLiveChromeAccount,
  GoogleLiveChromeProfile,
  GoogleTokenDigest,
} from "@shared/api-contract"

const execFileAsync = promisify(execFile)

const CHROME_SAFE_STORAGE_SERVICE = "Chrome Safe Storage"
const CHROME_KEYCHAIN_TIMEOUT_MS = 5_000
const LIST_ACCOUNTS_TIMEOUT_MS = 10_000
const LIST_ACCOUNTS_URL =
  "https://accounts.google.com/ListAccounts?gpsia=1&source=ChromiumBrowser&json=standard"
const WEBKIT_EPOCH_OFFSET_MS = 11_644_473_600_000n

const AUTH_COOKIE_NAMES = new Set([
  "SID",
  "HSID",
  "SSID",
  "APISID",
  "SAPISID",
  "__Secure-1PSID",
  "__Secure-3PSID",
  "__Secure-1PSIDTS",
  "__Secure-3PSIDTS",
  "LSID",
])

const SESSION_COOKIE_NAMES = new Set(["SID", "__Secure-1PSID"])

const GOOGLE_COOKIE_HOSTS = [
  ".google.com",
  "accounts.google.com",
  "myaccount.google.com",
  "mail.google.com",
] as const

export const LIST_ACCOUNTS_HOSTS = [
  ".google.com",
  "accounts.google.com",
] as const
export const GMAIL_COOKIE_HOSTS = [".google.com", "mail.google.com"] as const
export const ONE_COOKIE_HOSTS = [
  ".google.com",
  ".one.google.com",
  "one.google.com",
] as const
export const MYACCOUNT_COOKIE_HOSTS = [
  ".google.com",
  "myaccount.google.com",
  "accounts.google.com",
] as const
export const POLICIES_COOKIE_HOSTS = [
  ".google.com",
  ".policies.google.com",
  "policies.google.com",
] as const
const ALL_INSPECT_COOKIE_HOSTS = [
  ".google.com",
  "accounts.google.com",
  "mail.google.com",
  ".one.google.com",
  "one.google.com",
  "myaccount.google.com",
  ".policies.google.com",
  "policies.google.com",
] as const

export type ChromeSafeStorageOutcome =
  | { ok: true; password: string }
  | { ok: false; status: "missing" | "locked" | "error"; error: string }

export type ChromeReaderDeps = {
  homeDir: string
  readChromeSafeStorage?: () => Promise<ChromeSafeStorageOutcome>
  fetchFn?: typeof fetch
  nowMs?: () => number
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const asString = (value: unknown): string | null =>
  typeof value === "string" && value.trim().length > 0 ? value.trim() : null

const asNumber = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null

const sha256Prefix = (value: string): string =>
  createHash("sha256").update(value).digest("hex").slice(0, 16)

const emptyDigest = (): GoogleTokenDigest => ({
  present: false,
  preview: "",
  length: 0,
  sha256Prefix: "",
})

const buildDigest = (value: string | null): GoogleTokenDigest => {
  if (!value) return emptyDigest()
  const preview =
    value.length > 16
      ? `${value.slice(0, 6)}••••${value.slice(-4)}`
      : value.length > 8
        ? `••••${value.slice(-4)}`
        : "••••"
  return {
    present: true,
    preview,
    length: value.length,
    sha256Prefix: sha256Prefix(value),
  }
}

const normalizeHostedDomain = (raw: unknown): string | null => {
  const value = asString(raw)
  if (!value || value === "NO_HOSTED_DOMAIN") return null
  return value
}

const resolveChromeUserDataDir = (homeDir: string): string => {
  if (process.platform === "darwin") {
    return path.join(
      homeDir,
      "Library",
      "Application Support",
      "Google",
      "Chrome"
    )
  }
  return path.join(homeDir, ".config", "google-chrome")
}

const assertSafeProfileDir = (
  userDataDir: string,
  profileDir: string
): string => {
  const cleaned = profileDir.trim()
  if (
    !cleaned ||
    cleaned.includes("/") ||
    cleaned.includes("\\") ||
    cleaned.includes("..")
  ) {
    throw new PublicOperationError(400, "Chrome Profile 目录名无效")
  }
  const root = path.resolve(userDataDir)
  const target = path.resolve(root, cleaned)
  const rel = path.relative(root, target)
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new PublicOperationError(403, "不允许访问 Chrome 配置目录之外的路径")
  }
  return target
}

const defaultReadChromeSafeStorage =
  async (): Promise<ChromeSafeStorageOutcome> => {
    if (process.platform !== "darwin") {
      return {
        ok: false,
        status: "missing",
        error: "仅 macOS 支持读取 Chrome Safe Storage 钥匙串",
      }
    }
    try {
      const { stdout } = await execFileAsync(
        "security",
        ["find-generic-password", "-s", CHROME_SAFE_STORAGE_SERVICE, "-w"],
        { timeout: CHROME_KEYCHAIN_TIMEOUT_MS, maxBuffer: 64 * 1024 }
      )
      const password = stdout.trim()
      if (!password) {
        return {
          ok: false,
          status: "missing",
          error: "Chrome Safe Storage 钥匙串内容为空",
        }
      }
      return { ok: true, password }
    } catch (error) {
      const code =
        typeof error === "object" && error !== null && "code" in error
          ? error.code
          : null
      if (code === 36) {
        return {
          ok: false,
          status: "locked",
          error:
            "Chrome Safe Storage 拒绝非交互访问（errSecInteractionNotAllowed），请在桌面会话中解锁授权",
        }
      }
      if (code === 44) {
        return {
          ok: false,
          status: "missing",
          error: "未找到 Chrome Safe Storage 钥匙串条目",
        }
      }
      return {
        ok: false,
        status: "error",
        error:
          error instanceof Error
            ? error.message.trim()
            : "读取 Chrome Safe Storage 失败",
      }
    }
  }

export const deriveChromeAesKey = (safeStoragePassword: string): Buffer =>
  pbkdf2Sync(safeStoragePassword, "saltysalt", 1003, 16, "sha1")

export const decryptChromeValue = (
  encrypted: Uint8Array,
  aesKey: Buffer,
  hostKey?: string
): string | null => {
  const buf = Buffer.from(encrypted)
  if (buf.length < 3) return null
  const prefix = buf.subarray(0, 3).toString("ascii")
  if (prefix !== "v10" && prefix !== "v11") return null
  try {
    const iv = Buffer.alloc(16, " ")
    const decipher = createDecipheriv("aes-128-cbc", aesKey, iv)
    let out = Buffer.concat([
      decipher.update(buf.subarray(3)),
      decipher.final(),
    ])
    if (hostKey) {
      // Chrome Cookies DB v24+ 在明文前拼了 32 字节 SHA256(host_key)
      const hostHash = createHash("sha256").update(hostKey).digest()
      if (out.length >= 32 && out.subarray(0, 32).equals(hostHash)) {
        out = out.subarray(32)
      }
    }
    const text = out.toString("utf8")
    return text.length > 0 ? text : null
  } catch {
    return null
  }
}

const webkitMicrosToMs = (raw: unknown): number | null => {
  if (typeof raw !== "string" || !/^\d+$/.test(raw)) return null
  const micros = BigInt(raw)
  if (micros === 0n) return null
  const ms = micros / 1000n - WEBKIT_EPOCH_OFFSET_MS
  if (ms <= 0n || ms > BigInt(Number.MAX_SAFE_INTEGER)) return null
  return Number(ms)
}

/** 将 SQLite 主库及可选 WAL/SHM 复制到独立临时目录后只读打开，避免与运行中的 Chrome 冲突。 */
const withCopiedSqliteDb = async <T>(
  dbPath: string,
  fn: (db: DatabaseSync) => T
): Promise<T> => {
  const tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), "hostdeck-chrome-"))
  const tempDbPath = path.join(tempDir, "copy.db")
  try {
    await fsp.copyFile(dbPath, tempDbPath)
    for (const suffix of ["-wal", "-shm"]) {
      const src = `${dbPath}${suffix}`
      if (fs.existsSync(src)) {
        try {
          await fsp.copyFile(src, `${tempDbPath}${suffix}`)
        } catch {
          // 忽略瞬时消失的 WAL/SHM 文件
        }
      }
    }
    const db = new DatabaseSync(tempDbPath, { readOnly: true })
    try {
      return fn(db)
    } finally {
      db.close()
    }
  } finally {
    await fsp.rm(tempDir, { recursive: true, force: true })
  }
}

const resolveCookiesDbPath = (profilePath: string): string => {
  const modern = path.join(profilePath, "Network", "Cookies")
  if (fs.existsSync(modern)) return modern
  return path.join(profilePath, "Cookies")
}

const readJsonFile = async (
  filePath: string
): Promise<Record<string, unknown> | null> => {
  try {
    const text = await fsp.readFile(filePath, "utf8")
    const parsed: unknown = JSON.parse(text)
    if (!isRecord(parsed)) {
      throw new Error("JSON 根节点不是对象")
    }
    return parsed
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
      return null
    }
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(`读取 Chrome JSON 文件失败（${filePath}）：${detail}`, {
      tag: "google",
    })
    throw error
  }
}

const readProfileTokenService = async (
  profilePath: string,
  aesKey: Buffer | null
): Promise<Map<string, string | null>> => {
  const result = new Map<string, string | null>()
  const webDataPath = path.join(profilePath, "Web Data")
  if (!fs.existsSync(webDataPath)) return result
  try {
    await withCopiedSqliteDb(webDataPath, (db) => {
      const rows = db
        .prepare("SELECT service, encrypted_token FROM token_service")
        .all() as Array<{ service?: unknown; encrypted_token?: unknown }>
      for (const row of rows) {
        const service = asString(row.service)
        if (!service?.startsWith("AccountId-")) continue
        const accountId = service.slice("AccountId-".length)
        if (!accountId) continue
        if (!aesKey || !(row.encrypted_token instanceof Uint8Array)) {
          result.set(accountId, null)
          continue
        }
        result.set(accountId, decryptChromeValue(row.encrypted_token, aesKey))
      }
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    if (/no such table/i.test(detail)) {
      return result
    }
    logduck.warn(`读取 Chrome Web Data 失败（${webDataPath}）：${detail}`, {
      tag: "google",
    })
    throw error
  }
  return result
}

const readProfileCookieSummary = async (
  profilePath: string
): Promise<GoogleChromeCookieSummary> => {
  const dbPath = resolveCookiesDbPath(profilePath)
  if (!fs.existsSync(dbPath)) {
    return {
      available: false,
      dbPath,
      totalGoogleCookies: 0,
      authCookieNames: [],
      hasSession: false,
      lastAccessMs: null,
      latestExpiryMs: null,
      error: "未找到 Cookies 数据库",
    }
  }
  try {
    return await withCopiedSqliteDb(dbPath, (db) => {
      const placeholders = GOOGLE_COOKIE_HOSTS.map(() => "?").join(", ")
      const rows = db
        .prepare(
          `SELECT name, CAST(expires_utc AS TEXT) AS expires_utc, CAST(last_access_utc AS TEXT) AS last_access_utc
           FROM cookies
           WHERE host_key IN (${placeholders})`
        )
        .all(...GOOGLE_COOKIE_HOSTS) as Array<{
        name?: unknown
        expires_utc?: unknown
        last_access_utc?: unknown
      }>

      const authNames = new Set<string>()
      let hasSession = false
      let lastAccessMs: number | null = null
      let latestExpiryMs: number | null = null

      for (const row of rows) {
        const name = asString(row.name)
        if (name && AUTH_COOKIE_NAMES.has(name)) {
          authNames.add(name)
          if (SESSION_COOKIE_NAMES.has(name)) hasSession = true
        }
        const access = webkitMicrosToMs(row.last_access_utc)
        if (
          access !== null &&
          (lastAccessMs === null || access > lastAccessMs)
        ) {
          lastAccessMs = access
        }
        const expiry = webkitMicrosToMs(row.expires_utc)
        if (
          expiry !== null &&
          (latestExpiryMs === null || expiry > latestExpiryMs)
        ) {
          latestExpiryMs = expiry
        }
      }

      return {
        available: true,
        dbPath,
        totalGoogleCookies: rows.length,
        authCookieNames: [...authNames].sort(),
        hasSession,
        lastAccessMs,
        latestExpiryMs,
        error: null,
      }
    })
  } catch (error) {
    return {
      available: false,
      dbPath,
      totalGoogleCookies: 0,
      authCookieNames: [],
      hasSession: false,
      lastAccessMs: null,
      latestExpiryMs: null,
      error: error instanceof Error ? error.message : "读取 Cookies 失败",
    }
  }
}

const buildChromeAccounts = (
  info: Record<string, unknown>,
  prefs: Record<string, unknown> | null,
  tokenMap: Map<string, string | null>
): GoogleChromeAccount[] => {
  const primaryGaiaId = asString(info.gaia_id)
  const primaryEmail = asString(info.user_name)?.toLowerCase() ?? null
  const byId = new Map<string, GoogleChromeAccount>()

  const rawAccounts =
    prefs && Array.isArray(prefs.account_info) ? prefs.account_info : []
  for (const entry of rawAccounts) {
    if (!isRecord(entry)) continue
    const accountId = asString(entry.gaia) ?? asString(entry.account_id)
    const email = asString(entry.email)
    if (!accountId || !email) continue
    const hasTokenService = tokenMap.has(accountId)
    const refreshValue = tokenMap.get(accountId) ?? null
    const isPrimary =
      (primaryGaiaId !== null && accountId === primaryGaiaId) ||
      (primaryEmail !== null && email.toLowerCase() === primaryEmail)
    byId.set(accountId, {
      accountId,
      email,
      fullName: asString(entry.full_name),
      givenName: asString(entry.given_name),
      hostedDomain: normalizeHostedDomain(entry.hd),
      pictureUrl: asString(entry.picture_url),
      isPrimary,
      hasTokenService,
      refreshToken: buildDigest(refreshValue),
    })
  }

  // 若 Preferences 中无 account_info，回退使用 Local State 的主账号信息
  if (primaryGaiaId && asString(info.user_name) && !byId.has(primaryGaiaId)) {
    const email = asString(info.user_name) as string
    const hasTokenService = tokenMap.has(primaryGaiaId)
    byId.set(primaryGaiaId, {
      accountId: primaryGaiaId,
      email,
      fullName: asString(info.gaia_name),
      givenName: asString(info.gaia_given_name),
      hostedDomain: normalizeHostedDomain(info.hosted_domain),
      pictureUrl: null,
      isPrimary: true,
      hasTokenService,
      refreshToken: buildDigest(tokenMap.get(primaryGaiaId) ?? null),
    })
  }

  return [...byId.values()].sort((a, b) => {
    if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1
    return a.email.localeCompare(b.email)
  })
}

export const getChromeOverview = async (
  deps: ChromeReaderDeps
): Promise<GoogleChromeOverview> => {
  const userDataDir = resolveChromeUserDataDir(deps.homeDir)
  const localStatePath = path.join(userDataDir, "Local State")
  if (!fs.existsSync(localStatePath)) {
    return {
      available: false,
      status: "missing",
      error: `未找到 Google Chrome 数据目录（${userDataDir}）`,
      userDataDir,
      safeStorageReadable: false,
      safeStorageError: null,
      lastUsedProfile: null,
      lastActiveProfiles: [],
      uniqueAccountCount: 0,
      profiles: [],
    }
  }

  const localState = await readJsonFile(localStatePath)
  const profileSection =
    localState && isRecord(localState.profile) ? localState.profile : null
  const infoCache =
    profileSection && isRecord(profileSection.info_cache)
      ? profileSection.info_cache
      : null

  if (!infoCache) {
    return {
      available: false,
      status: "error",
      error: "Chrome Local State 中缺少 profile.info_cache",
      userDataDir,
      safeStorageReadable: false,
      safeStorageError: null,
      lastUsedProfile: null,
      lastActiveProfiles: [],
      uniqueAccountCount: 0,
      profiles: [],
    }
  }

  const safeStorageFn =
    deps.readChromeSafeStorage ?? defaultReadChromeSafeStorage
  const safeStorage = await safeStorageFn()
  const aesKey = safeStorage.ok
    ? deriveChromeAesKey(safeStorage.password)
    : null

  const lastUsedProfile = asString(profileSection?.last_used)
  const lastActiveProfiles = Array.isArray(profileSection?.last_active_profiles)
    ? profileSection.last_active_profiles.filter(
        (item): item is string =>
          typeof item === "string" && item.trim().length > 0
      )
    : []
  const activeSet = new Set(lastActiveProfiles)

  const profiles: GoogleChromeProfile[] = []
  const uniqueEmails = new Set<string>()

  for (const [dirName, rawInfo] of Object.entries(infoCache)) {
    if (!isRecord(rawInfo)) continue
    let profilePath: string
    try {
      profilePath = assertSafeProfileDir(userDataDir, dirName)
    } catch {
      continue
    }
    if (!fs.existsSync(profilePath)) continue

    const [prefs, tokenMap, cookieSummary] = await Promise.all([
      readJsonFile(path.join(profilePath, "Preferences")),
      readProfileTokenService(profilePath, aesKey),
      readProfileCookieSummary(profilePath),
    ])

    const accounts = buildChromeAccounts(rawInfo, prefs, tokenMap)
    for (const acct of accounts) {
      uniqueEmails.add(acct.email.toLowerCase())
    }

    const activeTimeRaw = asNumber(rawInfo.active_time)
    const picFile = asString(rawInfo.gaia_picture_file_name)
    const hasLocalAvatar = Boolean(
      picFile && fs.existsSync(path.join(profilePath, picFile))
    )

    profiles.push({
      dirName,
      displayName: asString(rawInfo.name) ?? dirName,
      userName: asString(rawInfo.user_name),
      gaiaName: asString(rawInfo.gaia_name),
      gaiaId: asString(rawInfo.gaia_id),
      hostedDomain: normalizeHostedDomain(rawInfo.hosted_domain),
      isLastUsed: lastUsedProfile === dirName,
      isLastActive: activeSet.has(dirName),
      activeTimeMs:
        activeTimeRaw !== null ? Math.round(activeTimeRaw * 1000) : null,
      hasLocalAvatar,
      cookieSummary,
      accounts,
    })
  }

  profiles.sort((a, b) => {
    if (a.isLastUsed !== b.isLastUsed) return a.isLastUsed ? -1 : 1
    if (a.isLastActive !== b.isLastActive) return a.isLastActive ? -1 : 1
    if (b.activeTimeMs !== a.activeTimeMs) {
      return (b.activeTimeMs ?? 0) - (a.activeTimeMs ?? 0)
    }
    return a.dirName.localeCompare(b.dirName)
  })

  return {
    available: profiles.length > 0,
    status: "ok",
    error: null,
    userDataDir,
    safeStorageReadable: safeStorage.ok,
    safeStorageError: safeStorage.ok ? null : safeStorage.error,
    lastUsedProfile,
    lastActiveProfiles,
    uniqueAccountCount: uniqueEmails.size,
    profiles,
  }
}

const readDecryptedCookiePairs = async (
  profilePath: string,
  aesKey: Buffer,
  hosts: readonly string[]
): Promise<Array<{ name: string; value: string }>> => {
  const dbPath = resolveCookiesDbPath(profilePath)
  if (!fs.existsSync(dbPath)) {
    throw new PublicOperationError(404, "未找到该 Profile 的 Cookies 数据库")
  }
  return withCopiedSqliteDb(dbPath, (db) => {
    const placeholders = hosts.map(() => "?").join(", ")
    const rows = db
      .prepare(
        `SELECT host_key, name, value, encrypted_value
         FROM cookies
         WHERE host_key IN (${placeholders})
         ORDER BY host_key, name`
      )
      .all(...hosts) as Array<{
      host_key?: unknown
      name?: unknown
      value?: unknown
      encrypted_value?: unknown
    }>
    const pairs: Array<{ name: string; value: string }> = []
    const seen = new Set<string>()
    for (const row of rows) {
      const hostKey = asString(row.host_key)
      const name = asString(row.name)
      if (!hostKey || !name) continue
      let value = asString(row.value)
      if (!value && row.encrypted_value instanceof Uint8Array) {
        value = decryptChromeValue(row.encrypted_value, aesKey, hostKey)
      }
      if (!value) continue
      // 同名 cookie 以最后出现的为准（通常 accounts.google.com 优先）
      const dedupeKey = `${hostKey}:${name}`
      if (seen.has(dedupeKey)) continue
      seen.add(dedupeKey)
      pairs.push({ name, value })
    }
    return pairs
  })
}

const requireChromeAesKey = async (deps: ChromeReaderDeps): Promise<Buffer> => {
  const safeStorageFn =
    deps.readChromeSafeStorage ?? defaultReadChromeSafeStorage
  const safeStorage = await safeStorageFn()
  if (!safeStorage.ok) {
    throw new PublicOperationError(
      safeStorage.status === "locked" ? 403 : 404,
      safeStorage.error
    )
  }
  return deriveChromeAesKey(safeStorage.password)
}

export const readChromeSecret = async (
  input: {
    profileDir: string
    kind: GoogleChromeSecretKind
    accountId?: string
  },
  deps: ChromeReaderDeps
): Promise<GoogleChromeSecretResponse> => {
  const userDataDir = resolveChromeUserDataDir(deps.homeDir)
  const profilePath = assertSafeProfileDir(userDataDir, input.profileDir)
  if (!fs.existsSync(profilePath)) {
    throw new PublicOperationError(
      404,
      `未找到 Chrome Profile：${input.profileDir}`
    )
  }
  const aesKey = await requireChromeAesKey(deps)

  if (input.kind === "refresh_token") {
    const accountId = input.accountId?.trim()
    if (!accountId) {
      throw new PublicOperationError(
        400,
        "读取 refresh_token 必须指定 accountId"
      )
    }
    const tokenMap = await readProfileTokenService(profilePath, aesKey)
    const value = tokenMap.get(accountId)
    if (!value) {
      throw new PublicOperationError(
        404,
        `Profile ${input.profileDir} 中未找到账号 ${accountId} 的 refresh_token`
      )
    }
    return {
      profileDir: input.profileDir,
      kind: "refresh_token",
      accountId,
      value,
      length: value.length,
      sha256Prefix: sha256Prefix(value),
      cookieCount: null,
    }
  }

  const pairs = await readDecryptedCookiePairs(
    profilePath,
    aesKey,
    LIST_ACCOUNTS_HOSTS
  )
  if (pairs.length === 0) {
    throw new PublicOperationError(
      404,
      `Profile ${input.profileDir} 中没有可解密的 Google Cookie`
    )
  }
  const cookieHeader = pairs
    .map((item) => `${item.name}=${item.value}`)
    .join("; ")
  return {
    profileDir: input.profileDir,
    kind: "cookie_header",
    accountId: null,
    value: cookieHeader,
    length: cookieHeader.length,
    sha256Prefix: sha256Prefix(cookieHeader),
    cookieCount: pairs.length,
  }
}

export const parseListAccountsPayload = (
  payload: unknown
): GoogleChromeLiveAccount[] => {
  if (!Array.isArray(payload) || !Array.isArray(payload[1])) return []
  const accounts: GoogleChromeLiveAccount[] = []
  for (const raw of payload[1]) {
    if (!Array.isArray(raw)) continue
    accounts.push({
      displayName: asString(raw[2]),
      email: asString(raw[3]),
      pictureUrl: asString(raw[4]),
      isDefault: raw[5] === 1 || raw[5] === true,
      isSignedIn: raw[6] === 1 || raw[6] === true,
      sessionIndex: asNumber(raw[7]),
      isAuthValid: raw[9] === 1 || raw[9] === true,
      gaiaId: asString(raw[10]),
      givenName: asString(raw[16]),
    })
  }
  return accounts
}

export const inspectChromeProfile = async (
  profileDir: string,
  deps: ChromeReaderDeps
): Promise<GoogleChromeInspectResponse> => {
  const userDataDir = resolveChromeUserDataDir(deps.homeDir)
  const profilePath = assertSafeProfileDir(userDataDir, profileDir)
  if (!fs.existsSync(profilePath)) {
    throw new PublicOperationError(404, `未找到 Chrome Profile：${profileDir}`)
  }
  const aesKey = await requireChromeAesKey(deps)
  const pairs = await readDecryptedCookiePairs(
    profilePath,
    aesKey,
    LIST_ACCOUNTS_HOSTS
  )
  const now = (deps.nowMs ?? Date.now)()
  if (pairs.length === 0) {
    return {
      profileDir,
      checkedAt: new Date(now).toISOString(),
      ok: false,
      status: null,
      error: "没有找到可解密的 Google Cookie，无法查询在线登录态",
      accounts: [],
    }
  }

  const cookieHeader = pairs
    .map((item) => `${item.name}=${item.value}`)
    .join("; ")
  const fetchFn = deps.fetchFn ?? fetch
  try {
    const response = await fetchFn(LIST_ACCOUNTS_URL, {
      method: "POST",
      headers: {
        Cookie: cookieHeader,
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: "https://accounts.google.com",
      },
      body: " ",
      signal: AbortSignal.timeout(LIST_ACCOUNTS_TIMEOUT_MS),
    })
    if (!response.ok) {
      return {
        profileDir,
        checkedAt: new Date(now).toISOString(),
        ok: false,
        status: response.status,
        error: `Google ListAccounts 返回 HTTP ${response.status}`,
        accounts: [],
      }
    }
    const parsed: unknown = await response.json()
    return {
      profileDir,
      checkedAt: new Date(now).toISOString(),
      ok: true,
      status: response.status,
      error: null,
      accounts: parseListAccountsPayload(parsed),
    }
  } catch (error) {
    return {
      profileDir,
      checkedAt: new Date(now).toISOString(),
      ok: false,
      status: null,
      error:
        error instanceof Error && error.name === "TimeoutError"
          ? "请求 Google ListAccounts 超时"
          : "请求 Google ListAccounts 失败",
      accounts: [],
    }
  }
}

const decodeXmlEntities = (raw: string): string =>
  raw
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")

const extractXmlTag = (block: string, tag: string): string | null => {
  const match = block.match(
    new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i")
  )
  return match?.[1] ? decodeXmlEntities(match[1].trim()) : null
}

export const parseGmailAtomFeed = (
  xml: string
): Pick<
  GoogleGmailUnread,
  "unreadCount" | "feedTitle" | "modified" | "recentMessages"
> => {
  const countMatch = xml.match(/<fullcount>(\d+)<\/fullcount>/i)
  const titleMatch = xml.match(/<title>([^<]+)<\/title>/i)
  const modifiedMatch = xml.match(/<modified>([^<]+)<\/modified>/i)
  const entryBlocks = xml.match(/<entry>[\s\S]*?<\/entry>/gi) ?? []
  const recentMessages: GoogleGmailMessage[] = entryBlocks
    .slice(0, 20)
    .map((block) => {
      const authorBlock =
        block.match(/<author>([\s\S]*?)<\/author>/i)?.[1] ?? ""
      return {
        id: extractXmlTag(block, "id"),
        title: extractXmlTag(block, "title") ?? "(无主题)",
        summary: extractXmlTag(block, "summary"),
        authorName: extractXmlTag(authorBlock, "name"),
        authorEmail: extractXmlTag(authorBlock, "email"),
        issued: extractXmlTag(block, "issued"),
      }
    })
  return {
    unreadCount: countMatch?.[1] ? Number(countMatch[1]) : null,
    feedTitle: titleMatch?.[1] ? decodeXmlEntities(titleMatch[1].trim()) : null,
    modified: modifiedMatch?.[1]?.trim() ?? null,
    recentMessages,
  }
}

export const fetchGmailUnread = async (
  fetchFn: typeof fetch,
  cookieHeader: string,
  sessionIndex: number
): Promise<GoogleGmailUnread> => {
  try {
    const response = await fetchFn(
      `https://mail.google.com/mail/u/${sessionIndex}/feed/atom`,
      {
        headers: { Cookie: cookieHeader },
        signal: AbortSignal.timeout(LIST_ACCOUNTS_TIMEOUT_MS),
      }
    )
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error: `Gmail Atom 返回 HTTP ${response.status}`,
        unreadCount: null,
        feedTitle: null,
        modified: null,
        recentMessages: [],
      }
    }
    const xml = await response.text()
    const parsed = parseGmailAtomFeed(xml)
    if (parsed.unreadCount === null) {
      return {
        ok: false,
        status: response.status,
        error: "Gmail Atom 响应格式异常（可能未登录或需重新验证）",
        unreadCount: null,
        feedTitle: parsed.feedTitle,
        modified: parsed.modified,
        recentMessages: [],
      }
    }
    return {
      ok: true,
      status: response.status,
      error: null,
      ...parsed,
    }
  } catch (error) {
    return {
      ok: false,
      status: null,
      error:
        error instanceof Error && error.name === "TimeoutError"
          ? "请求 Gmail Atom 超时"
          : "请求 Gmail Atom 失败",
      unreadCount: null,
      feedTitle: null,
      modified: null,
      recentMessages: [],
    }
  }
}

const readDecryptedCookiesByHost = async (
  profilePath: string,
  aesKey: Buffer
): Promise<Map<string, Array<{ name: string; value: string }>>> => {
  const dbPath = resolveCookiesDbPath(profilePath)
  const byHost = new Map<string, Array<{ name: string; value: string }>>()
  if (!fs.existsSync(dbPath)) return byHost
  await withCopiedSqliteDb(dbPath, (db) => {
    const placeholders = ALL_INSPECT_COOKIE_HOSTS.map(() => "?").join(", ")
    const rows = db
      .prepare(
        `SELECT host_key, name, value, encrypted_value
         FROM cookies
         WHERE host_key IN (${placeholders})
         ORDER BY host_key, name`
      )
      .all(...ALL_INSPECT_COOKIE_HOSTS) as Array<{
      host_key?: unknown
      name?: unknown
      value?: unknown
      encrypted_value?: unknown
    }>
    const seen = new Set<string>()
    for (const row of rows) {
      const hostKey = asString(row.host_key)
      const name = asString(row.name)
      if (!hostKey || !name) continue
      let value = asString(row.value)
      if (!value && row.encrypted_value instanceof Uint8Array) {
        value = decryptChromeValue(row.encrypted_value, aesKey, hostKey)
      }
      if (!value) continue
      const dedupeKey = `${hostKey}:${name}`
      if (seen.has(dedupeKey)) continue
      seen.add(dedupeKey)
      const list = byHost.get(hostKey) ?? []
      list.push({ name, value })
      byHost.set(hostKey, list)
    }
  })
  return byHost
}

export const readProfileCookieMap = async (
  profileDir: string,
  aesKey: Buffer,
  deps: ChromeReaderDeps
): Promise<Map<string, Array<{ name: string; value: string }>>> => {
  const userDataDir = resolveChromeUserDataDir(deps.homeDir)
  const profilePath = assertSafeProfileDir(userDataDir, profileDir)
  return readDecryptedCookiesByHost(profilePath, aesKey)
}

export const joinCookiesForHosts = (
  byHost: Map<string, Array<{ name: string; value: string }>>,
  hosts: readonly string[]
): string => {
  const pairs: string[] = []
  for (const host of hosts) {
    for (const item of byHost.get(host) ?? []) {
      pairs.push(`${item.name}=${item.value}`)
    }
  }
  return pairs.join("; ")
}

/** 查询指定 Chrome Profile 的 ListAccounts 在线登录态，并过滤出目标邮箱（不顺带拉 Gmail）。 */
export const inspectChromeProfileAccountsOnly = async (
  profile: GoogleChromeProfile,
  aesKey: Buffer | null,
  targetEmail: string,
  deps: ChromeReaderDeps
): Promise<GoogleLiveChromeProfile> => {
  if (!profile.cookieSummary.hasSession) {
    return {
      dirName: profile.dirName,
      displayName: profile.displayName,
      isLastUsed: profile.isLastUsed,
      isLastActive: profile.isLastActive,
      hasSession: false,
      ok: false,
      status: null,
      error: "无有效会话 Cookie",
      accounts: [],
    }
  }
  if (!aesKey) {
    return {
      dirName: profile.dirName,
      displayName: profile.displayName,
      isLastUsed: profile.isLastUsed,
      isLastActive: profile.isLastActive,
      hasSession: true,
      ok: false,
      status: null,
      error: "Chrome Safe Storage 不可用，无法解密 Cookie",
      accounts: [],
    }
  }

  const userDataDir = resolveChromeUserDataDir(deps.homeDir)
  const profilePath = assertSafeProfileDir(userDataDir, profile.dirName)
  const byHost = await readDecryptedCookiesByHost(profilePath, aesKey)
  const listAccountsCookie = joinCookiesForHosts(byHost, LIST_ACCOUNTS_HOSTS)
  if (!listAccountsCookie) {
    return {
      dirName: profile.dirName,
      displayName: profile.displayName,
      isLastUsed: profile.isLastUsed,
      isLastActive: profile.isLastActive,
      hasSession: true,
      ok: false,
      status: null,
      error: "没有可解密的 Google Cookie",
      accounts: [],
    }
  }

  const fetchFn = deps.fetchFn ?? fetch
  try {
    const response = await fetchFn(LIST_ACCOUNTS_URL, {
      method: "POST",
      headers: {
        Cookie: listAccountsCookie,
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: "https://accounts.google.com",
      },
      body: " ",
      signal: AbortSignal.timeout(LIST_ACCOUNTS_TIMEOUT_MS),
    })
    if (!response.ok) {
      return {
        dirName: profile.dirName,
        displayName: profile.displayName,
        isLastUsed: profile.isLastUsed,
        isLastActive: profile.isLastActive,
        hasSession: true,
        ok: false,
        status: response.status,
        error: `Google ListAccounts 返回 HTTP ${response.status}`,
        accounts: [],
      }
    }
    const parsed: unknown = await response.json()
    const normalizedEmail = targetEmail.trim().toLowerCase()
    const matchedAccounts: GoogleLiveChromeAccount[] = parseListAccountsPayload(
      parsed
    )
      .filter((acct) => acct.email?.trim().toLowerCase() === normalizedEmail)
      .map((acct) => ({ ...acct, gmail: null }))

    return {
      dirName: profile.dirName,
      displayName: profile.displayName,
      isLastUsed: profile.isLastUsed,
      isLastActive: profile.isLastActive,
      hasSession: true,
      ok: true,
      status: response.status,
      error: null,
      accounts: matchedAccounts,
    }
  } catch (error) {
    return {
      dirName: profile.dirName,
      displayName: profile.displayName,
      isLastUsed: profile.isLastUsed,
      isLastActive: profile.isLastActive,
      hasSession: true,
      ok: false,
      status: null,
      error:
        error instanceof Error && error.name === "TimeoutError"
          ? "请求 Google ListAccounts 超时"
          : "请求 Google ListAccounts 失败",
      accounts: [],
    }
  }
}

/** 选出最适合查询目标邮箱网页数据的 Chrome Profile 与会话索引 /u/i。 */
export const resolveBestChromeSessionForEmail = async (
  profiles: GoogleChromeProfile[],
  targetEmail: string,
  aesKey: Buffer,
  deps: ChromeReaderDeps
): Promise<
  | {
      ok: true
      profile: GoogleChromeProfile
      sessionIndex: number
      isAuthValid: boolean
      cookieMap: Map<string, Array<{ name: string; value: string }>>
    }
  | { ok: false; status: number | null; error: string }
> => {
  const normalizedEmail = targetEmail.trim().toLowerCase()
  const candidates = profiles
    .filter(
      (profile) =>
        profile.cookieSummary.hasSession &&
        profile.accounts.some(
          (acct) => acct.email.trim().toLowerCase() === normalizedEmail
        )
    )
    .sort((a, b) => {
      const aPrimary = a.accounts.some(
        (acct) =>
          acct.isPrimary && acct.email.trim().toLowerCase() === normalizedEmail
      )
      const bPrimary = b.accounts.some(
        (acct) =>
          acct.isPrimary && acct.email.trim().toLowerCase() === normalizedEmail
      )
      if (aPrimary !== bPrimary) return aPrimary ? -1 : 1
      if (a.isLastUsed !== b.isLastUsed) return a.isLastUsed ? -1 : 1
      return (b.activeTimeMs ?? 0) - (a.activeTimeMs ?? 0)
    })

  if (candidates.length === 0) {
    return {
      ok: false,
      status: null,
      error: "未在本机 Chrome Profile 中找到该账号的有效会话",
    }
  }

  let lastError = "无法解析该账号的在线会话索引"
  let lastStatus: number | null = null
  const fetchFn = deps.fetchFn ?? fetch

  for (const profile of candidates) {
    const cookieMap = await readProfileCookieMap(profile.dirName, aesKey, deps)
    const listCookie = joinCookiesForHosts(cookieMap, LIST_ACCOUNTS_HOSTS)
    if (!listCookie) continue
    try {
      const response = await fetchFn(LIST_ACCOUNTS_URL, {
        method: "POST",
        headers: {
          Cookie: listCookie,
          "Content-Type": "application/x-www-form-urlencoded",
          Origin: "https://accounts.google.com",
        },
        body: " ",
        signal: AbortSignal.timeout(LIST_ACCOUNTS_TIMEOUT_MS),
      })
      lastStatus = response.status
      if (!response.ok) {
        lastError = `ListAccounts 返回 HTTP ${response.status}`
        continue
      }
      const parsed: unknown = await response.json()
      const matched = parseListAccountsPayload(parsed).find(
        (acct) => acct.email?.trim().toLowerCase() === normalizedEmail
      )
      if (!matched || matched.sessionIndex === null) {
        lastError = `Chrome ${profile.dirName} 在线列表中未包含该账号`
        continue
      }
      if (!matched.isAuthValid) {
        lastError = `Chrome ${profile.dirName} 中该账号会话已失效，需重新登录`
        continue
      }
      return {
        ok: true,
        profile,
        sessionIndex: matched.sessionIndex,
        isAuthValid: matched.isAuthValid,
        cookieMap,
      }
    } catch {
      lastError = `请求 Chrome ${profile.dirName} ListAccounts 失败`
    }
  }

  return { ok: false, status: lastStatus, error: lastError }
}

export const getOptionalChromeAesKey = async (
  deps: ChromeReaderDeps
): Promise<Buffer | null> => {
  const safeStorageFn =
    deps.readChromeSafeStorage ?? defaultReadChromeSafeStorage
  const safeStorage = await safeStorageFn()
  return safeStorage.ok ? deriveChromeAesKey(safeStorage.password) : null
}
