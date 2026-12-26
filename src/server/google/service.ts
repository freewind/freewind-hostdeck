import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import fs from "node:fs"
import fsp from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { PublicOperationError } from "@server/common/public-error"
import type {
  GoogleChromeInspectResponse,
  GoogleChromeSecretKind,
  GoogleChromeSecretResponse,
  GoogleCredentialInspectResponse,
  GoogleCredentialSecretResponse,
  GoogleCredentialSource,
  GoogleCredentialsOverview,
  GoogleGeminiCliCredential,
  GoogleIdTokenClaims,
  GoogleKeychainCredential,
  GoogleLiveItemKey,
  GoogleLiveItemResponse,
  GoogleLiveOAuthResult,
  GoogleModelQuota,
  GoogleQuotaBucket,
  GoogleQuotaGroup,
  GoogleRemoteTokenInfo,
  GoogleRemoteUserInfo,
  GoogleTokenDigest,
  GoogleTokenField,
  GoogleToolAccount,
  GoogleToolsPool,
} from "@shared/api-contract"

import {
  type ChromeSafeStorageOutcome,
  fetchGmailUnread,
  GMAIL_COOKIE_HOSTS,
  getChromeOverview,
  getOptionalChromeAesKey,
  inspectChromeProfile,
  inspectChromeProfileAccountsOnly,
  joinCookiesForHosts,
  MYACCOUNT_COOKIE_HOSTS,
  ONE_COOKIE_HOSTS,
  POLICIES_COOKIE_HOSTS,
  readChromeSecret,
  resolveBestChromeSessionForEmail,
} from "./chrome"
import {
  fetchGoogleConnections,
  fetchGoogleLocationLanguage,
  fetchGoogleOneStorage,
  fetchGooglePayments,
  fetchGooglePersonalInfo,
  fetchGoogleSubscriptions,
} from "./web-data"

const execFileAsync = promisify(execFile)

const KEYCHAIN_SERVICE = "gemini"
const KEYCHAIN_ACCOUNT = "antigravity"
const KEYCHAIN_TIMEOUT_MS = 5_000
const INSPECT_TIMEOUT_MS = 10_000

const USERINFO_URL = "https://www.googleapis.com/oauth2/v3/userinfo"
const TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo"

type KeychainReadOutcome =
  | { ok: true; raw: string }
  | { ok: false; status: "missing" | "locked" | "error"; error: string }

export type GoogleServiceDeps = {
  homeDir?: string
  readKeychain?: () => Promise<KeychainReadOutcome>
  readChromeSafeStorage?: () => Promise<ChromeSafeStorageOutcome>
  fetchFn?: typeof fetch
  nowMs?: () => number
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const asString = (value: unknown): string | null =>
  typeof value === "string" && value.trim().length > 0 ? value.trim() : null

const asRawString = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null

const asNumber = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null

const asBoolean = (value: unknown): boolean | null =>
  typeof value === "boolean" ? value : null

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

const parseIdTokenClaims = (
  idToken: string | null
): GoogleIdTokenClaims | null => {
  if (!idToken) return null
  const parts = idToken.split(".")
  if (parts.length !== 3 || !parts[1]) return null
  try {
    const decoded = Buffer.from(parts[1], "base64url").toString("utf8")
    const parsed: unknown = JSON.parse(decoded)
    if (!isRecord(parsed)) return null
    return {
      email: asString(parsed.email),
      emailVerified: asBoolean(parsed.email_verified),
      name: asString(parsed.name),
      hd: asString(parsed.hd),
      iss: asString(parsed.iss),
      aud: asString(parsed.aud),
      sub: asString(parsed.sub),
      iat: asNumber(parsed.iat),
      exp: asNumber(parsed.exp),
    }
  } catch {
    return null
  }
}

const parseExpiryMs = (raw: string | null): number | null => {
  if (!raw) return null
  const parsed = Date.parse(raw)
  return Number.isFinite(parsed) ? parsed : null
}

const normalizeTimestampMs = (raw: number | null): number | null => {
  if (raw === null) return null
  // Antigravity Tools 使用秒级时间戳，Gemini CLI 使用毫秒级时间戳
  return raw < 10_000_000_000 ? raw * 1000 : raw
}

const defaultReadKeychain = async (): Promise<KeychainReadOutcome> => {
  if (process.platform !== "darwin") {
    return {
      ok: false,
      status: "missing",
      error: "仅 macOS 支持读取系统钥匙串",
    }
  }
  try {
    const { stdout } = await execFileAsync(
      "security",
      [
        "find-generic-password",
        "-a",
        KEYCHAIN_ACCOUNT,
        "-s",
        KEYCHAIN_SERVICE,
        "-w",
      ],
      { timeout: KEYCHAIN_TIMEOUT_MS, maxBuffer: 256 * 1024 }
    )
    const raw = stdout.trim()
    if (!raw) {
      return { ok: false, status: "missing", error: "钥匙串条目内容为空" }
    }
    return { ok: true, raw }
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
          "钥匙串当前拒绝非交互访问（errSecInteractionNotAllowed），请在桌面会话中解锁授权",
      }
    }
    if (code === 44) {
      return {
        ok: false,
        status: "missing",
        error: "未找到钥匙串条目（svce=gemini, acct=antigravity）",
      }
    }
    const message =
      error instanceof Error ? error.message.trim() : "读取钥匙串失败"
    return { ok: false, status: "error", error: message }
  }
}

type DecodedKeychainPayload = {
  authMethod: string | null
  email: string | null
  writerId: string | null
  tokenType: string | null
  expiry: string | null
  expiryMs: number | null
  accessToken: string | null
  refreshToken: string | null
}

const decodeKeychainPayload = (raw: string): DecodedKeychainPayload => {
  const colonIdx = raw.indexOf(":")
  const b64 = colonIdx >= 0 ? raw.slice(colonIdx + 1) : raw
  const decoded = Buffer.from(b64, "base64").toString("utf8")
  const parsed: unknown = JSON.parse(decoded)
  if (!isRecord(parsed)) {
    throw new Error("钥匙串解码结果不是 JSON 对象")
  }
  const tokenObj = isRecord(parsed.token) ? parsed.token : {}
  const expiry = asString(tokenObj.expiry)
  return {
    authMethod: asString(parsed.auth_method),
    email: asString(parsed.id_token_email),
    writerId: asString(parsed.writer_id),
    tokenType: asString(tokenObj.token_type),
    expiry,
    expiryMs: parseExpiryMs(expiry),
    accessToken: asRawString(tokenObj.access_token),
    refreshToken: asRawString(tokenObj.refresh_token),
  }
}

const readJsonFile = async (
  filePath: string
): Promise<Record<string, unknown>> => {
  const content = await fsp.readFile(filePath, "utf8")
  const parsed: unknown = JSON.parse(content)
  if (!isRecord(parsed)) {
    throw new Error(`文件不是 JSON 对象：${path.basename(filePath)}`)
  }
  return parsed
}

const isEnoent = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "ENOENT"

const readKeychainState = async (
  readKeychain: () => Promise<KeychainReadOutcome>,
  now: number
): Promise<{
  summary: GoogleKeychainCredential
  secrets: Partial<Record<GoogleTokenField, string>>
}> => {
  const outcome = await readKeychain()
  if (!outcome.ok) {
    return {
      summary: {
        available: false,
        status: outcome.status,
        error: outcome.error,
        service: KEYCHAIN_SERVICE,
        account: KEYCHAIN_ACCOUNT,
        authMethod: null,
        email: null,
        writerId: null,
        tokenType: null,
        expiry: null,
        expiryMs: null,
        expired: null,
        accessToken: emptyDigest(),
        refreshToken: emptyDigest(),
      },
      secrets: {},
    }
  }
  try {
    const payload = decodeKeychainPayload(outcome.raw)
    const secrets: Partial<Record<GoogleTokenField, string>> = {}
    if (payload.accessToken) secrets.access_token = payload.accessToken
    if (payload.refreshToken) secrets.refresh_token = payload.refreshToken
    return {
      summary: {
        available: true,
        status: "ok",
        error: null,
        service: KEYCHAIN_SERVICE,
        account: KEYCHAIN_ACCOUNT,
        authMethod: payload.authMethod,
        email: payload.email,
        writerId: payload.writerId,
        tokenType: payload.tokenType,
        expiry: payload.expiry,
        expiryMs: payload.expiryMs,
        expired: payload.expiryMs !== null ? payload.expiryMs <= now : null,
        accessToken: buildDigest(payload.accessToken),
        refreshToken: buildDigest(payload.refreshToken),
      },
      secrets,
    }
  } catch (error) {
    return {
      summary: {
        available: false,
        status: "error",
        error:
          error instanceof Error
            ? `解析钥匙串凭据失败：${error.message}`
            : "解析钥匙串凭据失败",
        service: KEYCHAIN_SERVICE,
        account: KEYCHAIN_ACCOUNT,
        authMethod: null,
        email: null,
        writerId: null,
        tokenType: null,
        expiry: null,
        expiryMs: null,
        expired: null,
        accessToken: emptyDigest(),
        refreshToken: emptyDigest(),
      },
      secrets: {},
    }
  }
}

const readGeminiCliState = async (
  homeDir: string,
  now: number
): Promise<{
  summary: GoogleGeminiCliCredential
  secrets: Partial<Record<GoogleTokenField, string>>
}> => {
  const oauthCredsPath = path.join(homeDir, ".gemini", "oauth_creds.json")
  const googleAccountsPath = path.join(
    homeDir,
    ".gemini",
    "google_accounts.json"
  )

  let activeAccount: string | null = null
  let oldAccounts: string[] = []
  try {
    const accountsJson = await readJsonFile(googleAccountsPath)
    activeAccount = asString(accountsJson.active)
    if (Array.isArray(accountsJson.old)) {
      oldAccounts = accountsJson.old.filter(
        (item): item is string =>
          typeof item === "string" && item.trim().length > 0
      )
    }
  } catch {
    // 缺少 google_accounts.json 时不阻塞读取 oauth_creds.json
  }

  try {
    const creds = await readJsonFile(oauthCredsPath)
    const accessToken = asRawString(creds.access_token)
    const refreshToken = asRawString(creds.refresh_token)
    const idToken = asRawString(creds.id_token)
    const expiryDateMs = normalizeTimestampMs(asNumber(creds.expiry_date))
    const rawScope = asString(creds.scope)
    const scopes = rawScope ? rawScope.split(/\s+/).filter(Boolean) : []

    const secrets: Partial<Record<GoogleTokenField, string>> = {}
    if (accessToken) secrets.access_token = accessToken
    if (refreshToken) secrets.refresh_token = refreshToken
    if (idToken) secrets.id_token = idToken

    return {
      summary: {
        available: true,
        status: "ok",
        error: null,
        oauthCredsPath,
        googleAccountsPath,
        activeAccount,
        oldAccounts,
        tokenType: asString(creds.token_type),
        scopes,
        expiryDateMs,
        expired: expiryDateMs !== null ? expiryDateMs <= now : null,
        idTokenClaims: parseIdTokenClaims(idToken),
        accessToken: buildDigest(accessToken),
        refreshToken: buildDigest(refreshToken),
        idToken: buildDigest(idToken),
      },
      secrets,
    }
  } catch (error) {
    const missing = isEnoent(error)
    return {
      summary: {
        available: false,
        status: missing ? "missing" : "error",
        error: missing
          ? "未找到 ~/.gemini/oauth_creds.json"
          : error instanceof Error
            ? error.message
            : "读取 oauth_creds.json 失败",
        oauthCredsPath,
        googleAccountsPath,
        activeAccount,
        oldAccounts,
        tokenType: null,
        scopes: [],
        expiryDateMs: null,
        expired: null,
        idTokenClaims: null,
        accessToken: emptyDigest(),
        refreshToken: emptyDigest(),
        idToken: emptyDigest(),
      },
      secrets: {},
    }
  }
}

const parseQuotaGroups = (raw: unknown): GoogleQuotaGroup[] => {
  if (!Array.isArray(raw)) return []
  const groups: GoogleQuotaGroup[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    const buckets: GoogleQuotaBucket[] = []
    if (Array.isArray(item.buckets)) {
      for (const bucket of item.buckets) {
        if (!isRecord(bucket)) continue
        const remainingFraction = asNumber(bucket.remaining_fraction)
        if (remainingFraction === null) continue
        buckets.push({
          bucketId: asString(bucket.bucket_id) ?? "",
          window: asString(bucket.window) ?? "",
          remainingFraction,
          resetTime: asString(bucket.reset_time),
          observedAt: asNumber(bucket.observed_at),
          displayName: asString(bucket.display_name),
          description: asString(bucket.description),
        })
      }
    }
    groups.push({
      displayName: asString(item.display_name) ?? "未命名分组",
      description: asString(item.description),
      buckets,
    })
  }
  return groups
}

const parseModels = (raw: unknown): GoogleModelQuota[] => {
  if (!Array.isArray(raw)) return []
  const models: GoogleModelQuota[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    const name = asString(item.name)
    if (!name) continue
    models.push({
      name,
      displayName: asString(item.display_name),
      percentage: asNumber(item.percentage),
      resetTime: asString(item.reset_time),
      maxTokens: asNumber(item.max_tokens),
      maxOutputTokens: asNumber(item.max_output_tokens),
      supportsThinking: asBoolean(item.supports_thinking),
      supportsImages: asBoolean(item.supports_images),
      recommended: asBoolean(item.recommended),
    })
  }
  models.sort((a, b) => {
    const aRec = a.recommended ? 0 : 1
    const bRec = b.recommended ? 0 : 1
    if (aRec !== bRec) return aRec - bRec
    return (a.displayName ?? a.name).localeCompare(b.displayName ?? b.name)
  })
  return models
}

const parseStringRecord = (raw: unknown): Record<string, string> => {
  if (!isRecord(raw)) return {}
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string" && value.trim().length > 0) {
      result[key] = value
    }
  }
  return result
}

const assertSafeAccountId = (accountId: string): string => {
  const cleaned = accountId.trim()
  if (
    !cleaned ||
    cleaned.includes("/") ||
    cleaned.includes("\\") ||
    cleaned.includes("..")
  ) {
    throw new PublicOperationError(400, "账号 ID 格式无效")
  }
  return cleaned
}

const readToolsPoolState = async (
  homeDir: string,
  keychainRefreshHash: string,
  now: number
): Promise<{
  summary: GoogleToolsPool
  secretsByAccount: Map<string, Partial<Record<GoogleTokenField, string>>>
}> => {
  const toolsDir = path.join(homeDir, ".antigravity_tools")
  const accountsIndexPath = path.join(toolsDir, "accounts.json")
  const accountsDir = path.join(toolsDir, "accounts")
  const secretsByAccount = new Map<
    string,
    Partial<Record<GoogleTokenField, string>>
  >()

  if (!fs.existsSync(accountsIndexPath) && !fs.existsSync(accountsDir)) {
    return {
      summary: {
        available: false,
        status: "missing",
        error: "未找到 ~/.antigravity_tools 目录",
        accountsIndexPath,
        currentAccountId: null,
        currentClassicAccountId: null,
        currentTargetIde: null,
        accounts: [],
      },
      secretsByAccount,
    }
  }

  let currentAccountId: string | null = null
  let currentClassicAccountId: string | null = null
  let currentTargetIde: string | null = null
  const indexOrder = new Map<string, number>()

  try {
    const index = await readJsonFile(accountsIndexPath)
    currentAccountId = asString(index.current_account_id)
    currentClassicAccountId = asString(index.current_classic_account_id)
    currentTargetIde = asString(index.current_target_ide)
    if (Array.isArray(index.accounts)) {
      index.accounts.forEach((entry, idx) => {
        if (isRecord(entry)) {
          const id = asString(entry.id)
          if (id) indexOrder.set(id, idx)
        }
      })
    }
  } catch (error) {
    if (!isEnoent(error)) {
      return {
        summary: {
          available: false,
          status: "error",
          error:
            error instanceof Error
              ? `读取 accounts.json 失败：${error.message}`
              : "读取 accounts.json 失败",
          accountsIndexPath,
          currentAccountId: null,
          currentClassicAccountId: null,
          currentTargetIde: null,
          accounts: [],
        },
        secretsByAccount,
      }
    }
  }

  let filenames: string[] = []
  try {
    filenames = (await fsp.readdir(accountsDir)).filter((name) =>
      name.endsWith(".json")
    )
  } catch (error) {
    if (!isEnoent(error)) {
      return {
        summary: {
          available: false,
          status: "error",
          error: error instanceof Error ? error.message : "读取账号目录失败",
          accountsIndexPath,
          currentAccountId,
          currentClassicAccountId,
          currentTargetIde,
          accounts: [],
        },
        secretsByAccount,
      }
    }
  }

  const accounts: GoogleToolAccount[] = []
  for (const filename of filenames) {
    const filePath = path.join(accountsDir, filename)
    try {
      const raw = await readJsonFile(filePath)
      const id = asString(raw.id) ?? path.basename(filename, ".json")
      const tokenObj = isRecord(raw.token) ? raw.token : {}
      const quotaObj = isRecord(raw.quota) ? raw.quota : {}

      const accessToken = asRawString(tokenObj.access_token)
      const refreshToken = asRawString(tokenObj.refresh_token)
      const idToken = asRawString(tokenObj.id_token)
      const expiryTimestampMs = normalizeTimestampMs(
        asNumber(tokenObj.expiry_timestamp)
      )
      const refreshDigest = buildDigest(refreshToken)

      const secrets: Partial<Record<GoogleTokenField, string>> = {}
      if (accessToken) secrets.access_token = accessToken
      if (refreshToken) secrets.refresh_token = refreshToken
      if (idToken) secrets.id_token = idToken
      secretsByAccount.set(id, secrets)

      const deviceProfileRecord = parseStringRecord(raw.device_profile)

      accounts.push({
        id,
        email: asString(raw.email) ?? asString(tokenObj.email) ?? id,
        name: asString(raw.name),
        priority: asNumber(raw.priority),
        isCurrent: currentAccountId === id,
        isClassicCurrent: currentClassicAccountId === id,
        disabled: Boolean(raw.disabled),
        proxyDisabled: Boolean(raw.proxy_disabled),
        manualProxyDisabled: Boolean(raw.manual_proxy_disabled),
        validationBlocked: Boolean(raw.validation_blocked),
        banned: Boolean(raw.banned),
        createdAt: normalizeTimestampMs(asNumber(raw.created_at)),
        lastUsed: normalizeTimestampMs(asNumber(raw.last_used)),
        projectId: asString(tokenObj.project_id),
        oauthClientKey: asString(tokenObj.oauth_client_key),
        isGcpTos: asBoolean(tokenObj.is_gcp_tos),
        tokenType: asString(tokenObj.token_type),
        expiryTimestampMs,
        expired: expiryTimestampMs !== null ? expiryTimestampMs <= now : null,
        matchesKeychain:
          Boolean(keychainRefreshHash) &&
          refreshDigest.sha256Prefix === keychainRefreshHash,
        accessToken: buildDigest(accessToken),
        refreshToken: refreshDigest,
        idToken: buildDigest(idToken),
        idTokenClaims: parseIdTokenClaims(idToken),
        subscriptionTier: asString(quotaObj.subscription_tier),
        rawTier: asString(quotaObj.raw_tier),
        isForbidden: Boolean(quotaObj.is_forbidden),
        forbiddenReason: asString(quotaObj.forbidden_reason),
        quotaLastUpdated: normalizeTimestampMs(asNumber(quotaObj.last_updated)),
        quotaGroups: parseQuotaGroups(quotaObj.quota_groups),
        models: parseModels(quotaObj.models),
        modelForwardingRules: parseStringRecord(
          quotaObj.model_forwarding_rules
        ),
        deviceProfile:
          Object.keys(deviceProfileRecord).length > 0
            ? deviceProfileRecord
            : null,
      })
    } catch {
      // 跳过损坏的单个账号文件，避免阻塞整个账号池读取
    }
  }

  accounts.sort((a, b) => {
    if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1
    const orderA = indexOrder.get(a.id) ?? Number.MAX_SAFE_INTEGER
    const orderB = indexOrder.get(b.id) ?? Number.MAX_SAFE_INTEGER
    if (orderA !== orderB) return orderA - orderB
    return a.email.localeCompare(b.email)
  })

  return {
    summary: {
      available: accounts.length > 0 || fs.existsSync(accountsIndexPath),
      status: "ok",
      error: null,
      accountsIndexPath,
      currentAccountId,
      currentClassicAccountId,
      currentTargetIde,
      accounts,
    },
    secretsByAccount,
  }
}

const loadSecretsForTarget = async (
  source: GoogleCredentialSource,
  accountId: string | undefined,
  deps: GoogleServiceDeps
): Promise<{
  accountId: string | null
  secrets: Partial<Record<GoogleTokenField, string>>
}> => {
  const homeDir = deps.homeDir ?? os.homedir()
  const readKeychain = deps.readKeychain ?? defaultReadKeychain
  const now = (deps.nowMs ?? Date.now)()

  if (source === "keychain") {
    const state = await readKeychainState(readKeychain, now)
    if (!state.summary.available) {
      throw new PublicOperationError(
        state.summary.status === "locked" ? 403 : 404,
        state.summary.error ?? "无法读取钥匙串凭据"
      )
    }
    return { accountId: null, secrets: state.secrets }
  }

  if (source === "gemini-cli") {
    const state = await readGeminiCliState(homeDir, now)
    if (!state.summary.available) {
      throw new PublicOperationError(
        404,
        state.summary.error ?? "无法读取 Gemini CLI 凭据"
      )
    }
    return { accountId: null, secrets: state.secrets }
  }

  if (!accountId) {
    throw new PublicOperationError(400, "Antigravity Tools 来源必须指定账号 ID")
  }
  const safeId = assertSafeAccountId(accountId)
  const filePath = path.join(
    homeDir,
    ".antigravity_tools",
    "accounts",
    `${safeId}.json`
  )
  let raw: Record<string, unknown>
  try {
    raw = await readJsonFile(filePath)
  } catch (error) {
    if (isEnoent(error)) {
      throw new PublicOperationError(404, `未找到账号文件：${safeId}`)
    }
    throw new PublicOperationError(
      500,
      error instanceof Error ? error.message : "读取账号文件失败"
    )
  }
  const tokenObj = isRecord(raw.token) ? raw.token : {}
  const secrets: Partial<Record<GoogleTokenField, string>> = {}
  const accessToken = asRawString(tokenObj.access_token)
  const refreshToken = asRawString(tokenObj.refresh_token)
  const idToken = asRawString(tokenObj.id_token)
  if (accessToken) secrets.access_token = accessToken
  if (refreshToken) secrets.refresh_token = refreshToken
  if (idToken) secrets.id_token = idToken
  return { accountId: safeId, secrets }
}

export const getGoogleCredentialsOverview = async (
  deps: GoogleServiceDeps = {}
): Promise<GoogleCredentialsOverview> => {
  const homeDir = deps.homeDir ?? os.homedir()
  const readKeychain = deps.readKeychain ?? defaultReadKeychain
  const now = (deps.nowMs ?? Date.now)()

  const [chrome, keychainState, geminiCliState] = await Promise.all([
    getChromeOverview({
      homeDir,
      readChromeSafeStorage: deps.readChromeSafeStorage,
      fetchFn: deps.fetchFn,
      nowMs: deps.nowMs,
    }),
    readKeychainState(readKeychain, now),
    readGeminiCliState(homeDir, now),
  ])
  const toolsState = await readToolsPoolState(
    homeDir,
    keychainState.summary.refreshToken.sha256Prefix,
    now
  )

  return {
    checkedAt: new Date(now).toISOString(),
    chrome,
    keychain: keychainState.summary,
    geminiCli: geminiCliState.summary,
    antigravityTools: toolsState.summary,
  }
}

export const readGoogleChromeSecret = async (
  input: {
    profileDir: string
    kind: GoogleChromeSecretKind
    accountId?: string
  },
  deps: GoogleServiceDeps = {}
): Promise<GoogleChromeSecretResponse> =>
  readChromeSecret(input, {
    homeDir: deps.homeDir ?? os.homedir(),
    readChromeSafeStorage: deps.readChromeSafeStorage,
    fetchFn: deps.fetchFn,
    nowMs: deps.nowMs,
  })

export const inspectGoogleChromeProfile = async (
  profileDir: string,
  deps: GoogleServiceDeps = {}
): Promise<GoogleChromeInspectResponse> =>
  inspectChromeProfile(profileDir, {
    homeDir: deps.homeDir ?? os.homedir(),
    readChromeSafeStorage: deps.readChromeSafeStorage,
    fetchFn: deps.fetchFn,
    nowMs: deps.nowMs,
  })

export const readGoogleCredentialSecret = async (
  input: {
    source: GoogleCredentialSource
    accountId?: string
    field: GoogleTokenField
  },
  deps: GoogleServiceDeps = {}
): Promise<GoogleCredentialSecretResponse> => {
  const { accountId, secrets } = await loadSecretsForTarget(
    input.source,
    input.accountId,
    deps
  )
  const value = secrets[input.field]
  if (!value) {
    throw new PublicOperationError(404, `该来源不包含 ${input.field} 字段`)
  }
  return {
    source: input.source,
    accountId,
    field: input.field,
    value,
    length: value.length,
    sha256Prefix: sha256Prefix(value),
  }
}

const emptyUserInfo = (
  status: number | null,
  error: string
): GoogleRemoteUserInfo => ({
  ok: false,
  status,
  error,
  sub: null,
  email: null,
  emailVerified: null,
  name: null,
  givenName: null,
  familyName: null,
  picture: null,
  hd: null,
  locale: null,
})

const emptyTokenInfo = (
  status: number | null,
  error: string
): GoogleRemoteTokenInfo => ({
  ok: false,
  status,
  error,
  aud: null,
  azp: null,
  sub: null,
  email: null,
  emailVerified: null,
  accessType: null,
  expiresIn: null,
  exp: null,
  scopes: [],
})

const readRemoteErrorDescription = async (
  response: Response
): Promise<string> => {
  try {
    const text = await response.text()
    if (!text) return `HTTP ${response.status}`
    try {
      const parsed: unknown = JSON.parse(text)
      if (isRecord(parsed)) {
        const msg = asString(parsed.error_description) ?? asString(parsed.error)
        if (msg) return msg
      }
    } catch {
      // 非 JSON 文本
    }
    return text.slice(0, 200)
  } catch {
    return `HTTP ${response.status}`
  }
}

const fetchRemoteUserInfo = async (
  fetchFn: typeof fetch,
  accessToken: string
): Promise<GoogleRemoteUserInfo> => {
  try {
    const response = await fetchFn(USERINFO_URL, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(INSPECT_TIMEOUT_MS),
    })
    if (!response.ok) {
      return emptyUserInfo(
        response.status,
        await readRemoteErrorDescription(response)
      )
    }
    const parsed: unknown = await response.json()
    if (!isRecord(parsed)) {
      return emptyUserInfo(response.status, "userinfo 响应格式异常")
    }
    return {
      ok: true,
      status: response.status,
      error: null,
      sub: asString(parsed.sub),
      email: asString(parsed.email),
      emailVerified: asBoolean(parsed.email_verified),
      name: asString(parsed.name),
      givenName: asString(parsed.given_name),
      familyName: asString(parsed.family_name),
      picture: asString(parsed.picture),
      hd: asString(parsed.hd),
      locale: asString(parsed.locale),
    }
  } catch (error) {
    return emptyUserInfo(
      null,
      error instanceof Error && error.name === "TimeoutError"
        ? "请求 Google userinfo 超时"
        : "请求 Google userinfo 失败"
    )
  }
}

const fetchRemoteTokenInfo = async (
  fetchFn: typeof fetch,
  accessToken: string
): Promise<GoogleRemoteTokenInfo> => {
  try {
    const url = `${TOKENINFO_URL}?access_token=${encodeURIComponent(accessToken)}`
    const response = await fetchFn(url, {
      signal: AbortSignal.timeout(INSPECT_TIMEOUT_MS),
    })
    if (!response.ok) {
      return emptyTokenInfo(
        response.status,
        await readRemoteErrorDescription(response)
      )
    }
    const parsed: unknown = await response.json()
    if (!isRecord(parsed)) {
      return emptyTokenInfo(response.status, "tokeninfo 响应格式异常")
    }
    const rawExpiresIn =
      asString(parsed.expires_in) ?? asNumber(parsed.expires_in)
    const rawExp = asString(parsed.exp) ?? asNumber(parsed.exp)
    const rawEmailVerified = parsed.email_verified
    const emailVerified =
      typeof rawEmailVerified === "boolean"
        ? rawEmailVerified
        : rawEmailVerified === "true"
          ? true
          : rawEmailVerified === "false"
            ? false
            : null
    const rawScope = asString(parsed.scope)
    return {
      ok: true,
      status: response.status,
      error: null,
      aud: asString(parsed.aud),
      azp: asString(parsed.azp),
      sub: asString(parsed.sub),
      email: asString(parsed.email),
      emailVerified,
      accessType: asString(parsed.access_type),
      expiresIn:
        rawExpiresIn !== null && Number.isFinite(Number(rawExpiresIn))
          ? Number(rawExpiresIn)
          : null,
      exp:
        rawExp !== null && Number.isFinite(Number(rawExp))
          ? Number(rawExp)
          : null,
      scopes: rawScope ? rawScope.split(/\s+/).filter(Boolean) : [],
    }
  } catch (error) {
    // 绝不透传包含 access_token query 参数的错误文本
    return emptyTokenInfo(
      null,
      error instanceof Error && error.name === "TimeoutError"
        ? "请求 Google tokeninfo 超时"
        : "请求 Google tokeninfo 失败"
    )
  }
}

export const inspectGoogleCredential = async (
  input: {
    source: GoogleCredentialSource
    accountId?: string
  },
  deps: GoogleServiceDeps = {}
): Promise<GoogleCredentialInspectResponse> => {
  const { accountId, secrets } = await loadSecretsForTarget(
    input.source,
    input.accountId,
    deps
  )
  const accessToken = secrets.access_token
  if (!accessToken) {
    throw new PublicOperationError(404, "该来源缺少 access_token，无法在线查询")
  }
  const fetchFn = deps.fetchFn ?? fetch
  const now = (deps.nowMs ?? Date.now)()

  const [userInfo, tokenInfo] = await Promise.all([
    fetchRemoteUserInfo(fetchFn, accessToken),
    fetchRemoteTokenInfo(fetchFn, accessToken),
  ])

  return {
    source: input.source,
    accountId,
    checkedAt: new Date(now).toISOString(),
    userInfo,
    tokenInfo,
  }
}

const emptyLiveItemResponse = (
  email: string,
  item: GoogleLiveItemKey,
  startedAt: number,
  nowFn: () => number,
  extra: Partial<GoogleLiveItemResponse>
): GoogleLiveItemResponse => {
  const finishedAt = nowFn()
  return {
    email,
    item,
    ok: false,
    status: null,
    error: null,
    checkedAt: new Date(finishedAt).toISOString(),
    durationMs: Math.max(0, Math.round(finishedAt - startedAt)),
    sourceLabel: null,
    sourceUrl: null,
    chromeProfiles: null,
    personalInfo: null,
    location: null,
    payments: null,
    gmail: null,
    storage: null,
    subscriptions: null,
    connections: null,
    oauthResults: null,
    ...extra,
  }
}

/** 按指定邮箱与单项 key 拉取对应在线 Google 数据，支持前端逐项独立刷新。 */
export const fetchGoogleLiveItem = async (
  input: { email: string; item: GoogleLiveItemKey },
  deps: GoogleServiceDeps = {}
): Promise<GoogleLiveItemResponse> => {
  const email = input.email.trim()
  const normalizedEmail = email.toLowerCase()
  const homeDir = deps.homeDir ?? os.homedir()
  const fetchFn = deps.fetchFn ?? fetch
  const nowFn = deps.nowMs ?? Date.now
  const startedAt = nowFn()

  const chromeDeps = {
    homeDir,
    readChromeSafeStorage: deps.readChromeSafeStorage,
    fetchFn,
    nowMs: nowFn,
  }

  const overview = await getGoogleCredentialsOverview(deps)
  const matchesEmail = (candidate: string | null | undefined): boolean =>
    candidate?.trim().toLowerCase() === normalizedEmail

  if (input.item === "oauth") {
    const oauthTargets: Array<{
      key: string
      label: string
      source: GoogleCredentialSource
      accountId: string | null
      localEmail: string | null
      subscriptionTier: string | null
      rawTier: string | null
      quotaSummary: GoogleLiveOAuthResult["quotaSummary"]
    }> = []

    if (
      overview.keychain.available &&
      overview.keychain.accessToken.present &&
      matchesEmail(overview.keychain.email)
    ) {
      oauthTargets.push({
        key: "keychain",
        label: "Antigravity IDE（钥匙串）",
        source: "keychain",
        accountId: null,
        localEmail: overview.keychain.email,
        subscriptionTier: null,
        rawTier: null,
        quotaSummary: [],
      })
    }
    const geminiCliEmail =
      overview.geminiCli.activeAccount ??
      overview.geminiCli.idTokenClaims?.email ??
      null
    if (
      overview.geminiCli.available &&
      overview.geminiCli.accessToken.present &&
      matchesEmail(geminiCliEmail)
    ) {
      oauthTargets.push({
        key: "gemini-cli",
        label: "Gemini CLI（~/.gemini）",
        source: "gemini-cli",
        accountId: null,
        localEmail: geminiCliEmail,
        subscriptionTier: null,
        rawTier: null,
        quotaSummary: [],
      })
    }
    for (const acct of overview.antigravityTools.accounts) {
      if (!acct.accessToken.present || !matchesEmail(acct.email)) continue
      oauthTargets.push({
        key: `antigravity-tools:${acct.id}`,
        label: `Antigravity Tools（${acct.email}）`,
        source: "antigravity-tools",
        accountId: acct.id,
        localEmail: acct.email,
        subscriptionTier: acct.subscriptionTier,
        rawTier: acct.rawTier,
        quotaSummary: acct.quotaGroups.flatMap((group) =>
          group.buckets.map((bucket) => ({
            group: group.displayName,
            window: bucket.window || bucket.displayName || bucket.bucketId,
            remainingPercent: Math.round(
              Math.max(0, Math.min(100, bucket.remainingFraction * 100))
            ),
            resetTime: bucket.resetTime,
          }))
        ),
      })
    }

    if (oauthTargets.length === 0) {
      return emptyLiveItemResponse(email, input.item, startedAt, nowFn, {
        ok: true,
        error: null,
        sourceLabel: "本机无匹配 OAuth 凭据",
        oauthResults: [],
      })
    }

    const oauthResults = await Promise.all(
      oauthTargets.map(async (target): Promise<GoogleLiveOAuthResult> => {
        try {
          const result = await inspectGoogleCredential(
            {
              source: target.source,
              ...(target.accountId ? { accountId: target.accountId } : {}),
            },
            deps
          )
          return {
            ...target,
            userInfo: result.userInfo,
            tokenInfo: result.tokenInfo,
          }
        } catch (error) {
          const message =
            error instanceof Error ? error.message : "读取凭据失败"
          return {
            ...target,
            userInfo: emptyUserInfo(null, message),
            tokenInfo: emptyTokenInfo(null, message),
          }
        }
      })
    )
    const okCount = oauthResults.filter(
      (item) => item.userInfo.ok && item.tokenInfo.ok
    ).length
    return emptyLiveItemResponse(email, input.item, startedAt, nowFn, {
      ok: okCount > 0,
      status: okCount > 0 ? 200 : null,
      error: okCount > 0 ? null : "所有 OAuth 凭据均已过期或验证失败",
      sourceLabel: `${oauthResults.length} 个 OAuth 来源`,
      sourceUrl: "https://oauth2.googleapis.com/tokeninfo",
      oauthResults,
    })
  }

  const chromeAesKey = await getOptionalChromeAesKey(chromeDeps)

  if (input.item === "chrome_sessions") {
    const matchingProfiles = overview.chrome.profiles.filter((profile) =>
      profile.accounts.some((acct) => matchesEmail(acct.email))
    )
    const chromeProfiles = await Promise.all(
      matchingProfiles.map((profile) =>
        inspectChromeProfileAccountsOnly(
          profile,
          chromeAesKey,
          normalizedEmail,
          chromeDeps
        )
      )
    )
    const validCount = chromeProfiles.reduce(
      (sum, p) => sum + p.accounts.filter((a) => a.isAuthValid).length,
      0
    )
    return emptyLiveItemResponse(email, input.item, startedAt, nowFn, {
      ok: chromeProfiles.some((p) => p.ok),
      status: chromeProfiles.find((p) => p.status !== null)?.status ?? null,
      error:
        chromeProfiles.length === 0
          ? "未在本地 Chrome Profile 中找到该账号"
          : validCount === 0
            ? "未检测到有效在线会话"
            : null,
      sourceLabel: `${chromeProfiles.length} 个 Chrome Profile`,
      sourceUrl:
        "https://accounts.google.com/ListAccounts?gpsia=1&source=ChromiumBrowser&json=standard",
      chromeProfiles,
    })
  }

  // 以下四项（gmail / google_one_storage / subscriptions / connections）依赖单个 Chrome 会话 Cookie
  if (!chromeAesKey) {
    return emptyLiveItemResponse(email, input.item, startedAt, nowFn, {
      error: "Chrome Safe Storage 不可用，无法解密 Cookie",
    })
  }

  const session = await resolveBestChromeSessionForEmail(
    overview.chrome.profiles,
    normalizedEmail,
    chromeAesKey,
    chromeDeps
  )
  if (!session.ok) {
    return emptyLiveItemResponse(email, input.item, startedAt, nowFn, {
      status: session.status,
      error: session.error,
    })
  }

  const sourceLabel = `Chrome ${session.profile.dirName} · /u/${session.sessionIndex}`

  if (input.item === "personal_info") {
    const cookie = joinCookiesForHosts(
      session.cookieMap,
      MYACCOUNT_COOKIE_HOSTS
    )
    const result = await fetchGooglePersonalInfo(
      fetchFn,
      session.sessionIndex,
      cookie
    )
    return emptyLiveItemResponse(email, input.item, startedAt, nowFn, {
      ok: result.ok,
      status: result.status,
      error: result.error,
      sourceLabel,
      sourceUrl: result.url,
      personalInfo: result.data,
    })
  }

  if (input.item === "location") {
    const policiesCookie = joinCookiesForHosts(
      session.cookieMap,
      POLICIES_COOKIE_HOSTS
    )
    const myAccountCookie = joinCookiesForHosts(
      session.cookieMap,
      MYACCOUNT_COOKIE_HOSTS
    )
    const result = await fetchGoogleLocationLanguage(
      fetchFn,
      session.sessionIndex,
      policiesCookie,
      myAccountCookie
    )
    return emptyLiveItemResponse(email, input.item, startedAt, nowFn, {
      ok: result.ok,
      status: result.status,
      error: result.error,
      sourceLabel,
      sourceUrl: result.url,
      location: result.data,
    })
  }

  if (input.item === "payments") {
    const cookie = joinCookiesForHosts(
      session.cookieMap,
      MYACCOUNT_COOKIE_HOSTS
    )
    const result = await fetchGooglePayments(
      fetchFn,
      session.sessionIndex,
      cookie
    )
    return emptyLiveItemResponse(email, input.item, startedAt, nowFn, {
      ok: result.ok,
      status: result.status,
      error: result.error,
      sourceLabel,
      sourceUrl: result.url,
      payments: result.data,
    })
  }

  if (input.item === "gmail") {
    const gmailCookie = joinCookiesForHosts(
      session.cookieMap,
      GMAIL_COOKIE_HOSTS
    )
    const url = `https://mail.google.com/mail/u/${session.sessionIndex}/feed/atom`
    const gmail = await fetchGmailUnread(
      fetchFn,
      gmailCookie,
      session.sessionIndex
    )
    return emptyLiveItemResponse(email, input.item, startedAt, nowFn, {
      ok: gmail.ok,
      status: gmail.status,
      error: gmail.error,
      sourceLabel,
      sourceUrl: url,
      gmail,
    })
  }

  if (input.item === "google_one_storage") {
    const cookie = joinCookiesForHosts(session.cookieMap, ONE_COOKIE_HOSTS)
    const result = await fetchGoogleOneStorage(
      fetchFn,
      session.sessionIndex,
      cookie
    )
    return emptyLiveItemResponse(email, input.item, startedAt, nowFn, {
      ok: result.ok,
      status: result.status,
      error: result.error,
      sourceLabel,
      sourceUrl: result.url,
      storage: result.data,
    })
  }

  if (input.item === "subscriptions") {
    const cookie = joinCookiesForHosts(
      session.cookieMap,
      MYACCOUNT_COOKIE_HOSTS
    )
    const result = await fetchGoogleSubscriptions(
      fetchFn,
      session.sessionIndex,
      cookie
    )
    return emptyLiveItemResponse(email, input.item, startedAt, nowFn, {
      ok: result.ok,
      status: result.status,
      error: result.error,
      sourceLabel,
      sourceUrl: result.url,
      subscriptions: result.data,
    })
  }

  const cookie = joinCookiesForHosts(session.cookieMap, MYACCOUNT_COOKIE_HOSTS)
  const result = await fetchGoogleConnections(
    fetchFn,
    session.sessionIndex,
    cookie
  )
  return emptyLiveItemResponse(email, input.item, startedAt, nowFn, {
    ok: result.ok,
    status: result.status,
    error: result.error,
    sourceLabel,
    sourceUrl: result.url,
    connections: result.data,
  })
}
