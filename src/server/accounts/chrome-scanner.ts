import { execFile } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { logduck } from "@server/common/logduck/client"
import { CHROME_OPEN_TARGETS, type ChromeOpenTargetKey } from "@shared/accounts"
import type { ChromeProfileLink } from "@shared/api-contract"

const execFileAsync = promisify(execFile)

export const resolveDefaultChromeUserDataDir = (): string => {
  if (process.env.FREEWIND_CHROME_DIR) {
    return process.env.FREEWIND_CHROME_DIR
  }
  const home = os.homedir()
  if (process.platform === "darwin") {
    return path.join(home, "Library/Application Support/Google/Chrome")
  }
  if (process.platform === "win32") {
    const localAppData =
      process.env.LOCALAPPDATA ?? path.join(home, "AppData/Local")
    return path.join(localAppData, "Google/Chrome/User Data")
  }
  return path.join(home, ".config/google-chrome")
}

type RawLocalState = {
  profile?: {
    info_cache?: Record<string, RawProfileInfo>
  }
}

type RawProfileInfo = {
  name?: unknown
  user_name?: unknown
  gaia_name?: unknown
  gaia_id?: unknown
  hosted_domain?: unknown
  active_time?: unknown
}

type RawPreferences = {
  account_info?: Array<{
    email?: unknown
    full_name?: unknown
    gaia?: unknown
    hd?: unknown
    picture_url?: unknown
  }>
}

export type RawChromeProfileEntry = {
  profileDir: string
  profileName: string
  primaryEmail: string
  gaiaName: string
  hostedDomain: string
  activeTimeMs: number | null
  accountCount: number
  emails: string[]
}

export type RawChromeAccountCandidate = {
  email: string
  displayName: string
  gaiaId: string
  avatarUrl: string
  hostedDomain: string
  activeTimeMs: number | null
  chromeProfiles: ChromeProfileLink[]
}

export type RawChromeScanResult = {
  chromeUserDataDir: string
  exists: boolean
  localStateFound: boolean
  scannedAt: number
  error: string | null
  profiles: RawChromeProfileEntry[]
  accounts: RawChromeAccountCandidate[]
}

const isSafeProfileDirName = (name: string): boolean =>
  name.length > 0 &&
  !name.includes("/") &&
  !name.includes("\\") &&
  !name.includes("..") &&
  name !== "."

const normalizeHostedDomain = (value: unknown): string => {
  if (typeof value !== "string") return ""
  const trimmed = value.trim()
  if (!trimmed || trimmed === "NO_HOSTED_DOMAIN") return ""
  return trimmed
}

const normalizeActiveTimeMs = (value: unknown): number | null => {
  if (typeof value !== "number" || !Number.isFinite(value)) return null
  if (value <= 1_000_000_000) return null
  return value > 10_000_000_000 ? Math.round(value) : Math.round(value * 1000)
}

const readJsonSafe = <T>(filePath: string): T | null => {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as T
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
      return null
    }
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(`解析 Chrome JSON 文件失败（${filePath}）：${detail}`, {
      tag: "accounts",
    })
    throw new Error(`解析 Chrome JSON 文件失败（${filePath}）：${detail}`, {
      cause: error,
    })
  }
}

/**
 * 只读扫描本机 Chrome 的 Local State 与各 Profile/Preferences，提取已登录 Google 账号元数据。
 * 不访问 macOS Keychain，不读取或解密 Cookies / Login Data 密码库。
 */
export const scanLocalChrome = (
  chromeUserDataDir: string
): RawChromeScanResult => {
  const scannedAt = Date.now()
  const resolvedDir = path.resolve(chromeUserDataDir)

  if (!fs.existsSync(resolvedDir)) {
    return {
      chromeUserDataDir: resolvedDir,
      exists: false,
      localStateFound: false,
      scannedAt,
      error: "未找到 Chrome 用户数据目录",
      profiles: [],
      accounts: [],
    }
  }

  const localStatePath = path.join(resolvedDir, "Local State")
  if (!fs.existsSync(localStatePath)) {
    return {
      chromeUserDataDir: resolvedDir,
      exists: true,
      localStateFound: false,
      scannedAt,
      error: "目录存在，但未找到 Local State 文件",
      profiles: [],
      accounts: [],
    }
  }

  const localState = readJsonSafe<RawLocalState>(localStatePath)
  const infoCache = localState?.profile?.info_cache
  if (!infoCache || typeof infoCache !== "object") {
    return {
      chromeUserDataDir: resolvedDir,
      exists: true,
      localStateFound: true,
      scannedAt,
      error: "Local State 缺少 profile.info_cache 字段",
      profiles: [],
      accounts: [],
    }
  }

  const profiles: RawChromeProfileEntry[] = []
  const accountMap = new Map<string, RawChromeAccountCandidate>()

  const upsertCandidate = (candidate: {
    email: string
    displayName: string
    gaiaId: string
    avatarUrl: string
    hostedDomain: string
    activeTimeMs: number | null
    profileLink: ChromeProfileLink
  }) => {
    const key = candidate.email.toLowerCase()
    const existing = accountMap.get(key)
    if (!existing) {
      accountMap.set(key, {
        email: candidate.email,
        displayName: candidate.displayName,
        gaiaId: candidate.gaiaId,
        avatarUrl: candidate.avatarUrl,
        hostedDomain: candidate.hostedDomain,
        activeTimeMs: candidate.activeTimeMs,
        chromeProfiles: [candidate.profileLink],
      })
      return
    }

    if (!existing.displayName && candidate.displayName) {
      existing.displayName = candidate.displayName
    }
    if (!existing.gaiaId && candidate.gaiaId) {
      existing.gaiaId = candidate.gaiaId
    }
    if (!existing.avatarUrl && candidate.avatarUrl) {
      existing.avatarUrl = candidate.avatarUrl
    }
    if (!existing.hostedDomain && candidate.hostedDomain) {
      existing.hostedDomain = candidate.hostedDomain
    }
    if (
      candidate.activeTimeMs !== null &&
      (existing.activeTimeMs === null ||
        candidate.activeTimeMs > existing.activeTimeMs)
    ) {
      existing.activeTimeMs = candidate.activeTimeMs
    }

    const existingLink = existing.chromeProfiles.find(
      (item) => item.profileDir === candidate.profileLink.profileDir
    )
    if (!existingLink) {
      existing.chromeProfiles.push(candidate.profileLink)
    } else if (candidate.profileLink.isPrimary) {
      existingLink.isPrimary = true
    }
  }

  for (const [profileDir, rawInfo] of Object.entries(infoCache)) {
    if (!isSafeProfileDirName(profileDir) || !rawInfo) continue

    const profileName =
      typeof rawInfo.name === "string" && rawInfo.name.trim()
        ? rawInfo.name.trim()
        : profileDir
    const primaryEmail =
      typeof rawInfo.user_name === "string" ? rawInfo.user_name.trim() : ""
    const gaiaName =
      typeof rawInfo.gaia_name === "string" ? rawInfo.gaia_name.trim() : ""
    const gaiaId =
      typeof rawInfo.gaia_id === "string" ? rawInfo.gaia_id.trim() : ""
    const hostedDomain = normalizeHostedDomain(rawInfo.hosted_domain)
    const activeTimeMs = normalizeActiveTimeMs(rawInfo.active_time)

    const profileEmails = new Set<string>()
    if (primaryEmail) {
      profileEmails.add(primaryEmail)
      upsertCandidate({
        email: primaryEmail,
        displayName: gaiaName,
        gaiaId,
        avatarUrl: "",
        hostedDomain,
        activeTimeMs,
        profileLink: {
          profileDir,
          profileName,
          isPrimary: true,
          activeTimeMs,
        },
      })
    }

    const prefsPath = path.join(resolvedDir, profileDir, "Preferences")
    const prefs = fs.existsSync(prefsPath)
      ? readJsonSafe<RawPreferences>(prefsPath)
      : null
    const accountInfoList = Array.isArray(prefs?.account_info)
      ? prefs.account_info
      : []

    for (const info of accountInfoList) {
      const email = typeof info.email === "string" ? info.email.trim() : ""
      if (!email) continue
      const isPrimary =
        primaryEmail.length > 0 &&
        email.toLowerCase() === primaryEmail.toLowerCase()
      profileEmails.add(email)
      upsertCandidate({
        email,
        displayName:
          typeof info.full_name === "string" ? info.full_name.trim() : "",
        gaiaId: typeof info.gaia === "string" ? info.gaia.trim() : "",
        avatarUrl:
          typeof info.picture_url === "string" ? info.picture_url.trim() : "",
        hostedDomain: normalizeHostedDomain(info.hd),
        activeTimeMs,
        profileLink: {
          profileDir,
          profileName,
          isPrimary,
          activeTimeMs,
        },
      })
    }

    profiles.push({
      profileDir,
      profileName,
      primaryEmail,
      gaiaName,
      hostedDomain,
      activeTimeMs,
      accountCount: profileEmails.size,
      emails: Array.from(profileEmails),
    })
  }

  profiles.sort((a, b) => (b.activeTimeMs ?? 0) - (a.activeTimeMs ?? 0))
  const accounts = Array.from(accountMap.values()).sort(
    (a, b) => (b.activeTimeMs ?? 0) - (a.activeTimeMs ?? 0)
  )

  return {
    chromeUserDataDir: resolvedDir,
    exists: true,
    localStateFound: true,
    scannedAt,
    error: null,
    profiles,
    accounts,
  }
}

export const openChromeProfileForKeepalive = async (
  chromeUserDataDir: string,
  profileDir: string,
  target: ChromeOpenTargetKey
): Promise<{ url: string; profileDir: string }> => {
  if (!isSafeProfileDirName(profileDir)) {
    throw new Error("非法的 Chrome Profile 目录名")
  }
  const scan = scanLocalChrome(chromeUserDataDir)
  const matched = scan.profiles.find((p) => p.profileDir === profileDir)
  if (!matched) {
    throw new Error(`未在本机 Chrome 中找到 Profile：${profileDir}`)
  }

  const targetUrl = CHROME_OPEN_TARGETS[target].url
  if (process.platform === "darwin") {
    await execFileAsync("open", [
      "-na",
      "Google Chrome",
      "--args",
      `--profile-directory=${profileDir}`,
      targetUrl,
    ])
    return { url: targetUrl, profileDir }
  }
  throw new Error("当前一键唤起 Chrome Profile 仅支持 macOS")
}
