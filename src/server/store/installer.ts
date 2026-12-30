import { createHash, randomUUID } from "node:crypto"
import fs from "node:fs"
import fsp from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { findCliBin } from "@server/common/cli"
import { logduck } from "@server/common/logduck/client"
import { PublicOperationError } from "@server/common/public-error"
import { tryExecText } from "@server/common/system-exec"
import type {
  StoreApp,
  StoreArch,
  StoreCatalogResponse,
  StoreInstallResponse,
  StoreLocalInstallState,
  StoreLocalStatusResponse,
  StorePlatform,
  StoreRelease,
} from "@shared/api-contract"
import { StoreCatalogResponseSchema } from "@shared/api-contract/schemas/store"
import { ApiPath } from "@shared/api-path"
import { inspectStorageStatus, resolveArtifactAbsPath } from "./storage"
import type { StoreRepository } from "./store"

const SEMVER_RE = /\d+\.\d+\.\d+(?:[-+][\w.]+)?/
const FETCH_TIMEOUT_MS = 10_000
const DOWNLOAD_TIMEOUT_MS = 5 * 60_000

export const detectHostTarget = (): {
  platform: StorePlatform
  arch: StoreArch
  hostPlatform: string
} => {
  const platform: StorePlatform =
    process.platform === "darwin"
      ? "darwin"
      : process.platform === "win32"
        ? "windows"
        : "linux"
  const arch: StoreArch =
    process.arch === "arm64" ? "arm64" : process.arch === "x64" ? "x64" : "any"
  return { platform, arch, hostPlatform: `${process.platform}/${process.arch}` }
}

const archPriority = (candidate: StoreArch, hostArch: StoreArch): number => {
  if (candidate === hostArch) return 3
  if (candidate === "universal") return 2
  if (candidate === "any") return 1
  return 0
}

export const pickLatestReleaseForTarget = (
  app: StoreApp,
  platform: StorePlatform,
  arch: StoreArch
): StoreRelease | null => {
  if (app.kind === "web") return null
  const matching = app.releases
    .filter(
      (rel) => rel.platform === platform && archPriority(rel.arch, arch) > 0
    )
    .sort((a, b) => {
      const archDiff = archPriority(b.arch, arch) - archPriority(a.arch, arch)
      if (archDiff !== 0) return archDiff
      if (b.buildCode !== a.buildCode) return b.buildCode - a.buildCode
      return b.createdAt - a.createdAt
    })
  return matching[0] ?? null
}

export const fetchStoreCatalogData = async (
  repo: StoreRepository
): Promise<StoreCatalogResponse> => {
  const config = repo.getConfig()
  if (config.isSource) {
    return {
      sourceMode: "local",
      sourceUrl: config.sourceUrl,
      config,
      storageStatus: inspectStorageStatus(config.storageDir),
      apps: repo.listApps(),
      fetchedAt: Date.now(),
    }
  }
  if (!config.sourceUrl) {
    return {
      sourceMode: "unconfigured",
      sourceUrl: "",
      config,
      storageStatus: null,
      apps: [],
      fetchedAt: Date.now(),
    }
  }
  const url = `${config.sourceUrl}${ApiPath.storeCatalog}`
  const response = await fetch(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  if (!response.ok) {
    throw new PublicOperationError(
      500,
      `拉取源站目录失败（HTTP ${response.status}）：${url}`
    )
  }
  const parsed = StoreCatalogResponseSchema.safeParse(await response.json())
  if (!parsed.success) {
    throw new PublicOperationError(500, "源站返回的应用商店目录格式异常")
  }
  return {
    sourceMode: "remote",
    sourceUrl: config.sourceUrl,
    config,
    storageStatus: null,
    apps: parsed.data.apps,
    fetchedAt: Date.now(),
  }
}

type InstalledMacApp = {
  bundleId: string
  version: string | null
  buildCode: number | null
  path: string
}

const scanMacApplications = async (): Promise<Map<string, InstalledMacApp>> => {
  const map = new Map<string, InstalledMacApp>()
  if (process.platform !== "darwin") return map
  const roots = ["/Applications", path.join(os.homedir(), "Applications")]
  for (const root of roots) {
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(root, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (!entry.name.endsWith(".app") || entry.name.startsWith(".")) continue
      const appPath = path.join(root, entry.name)
      const plistPath = path.join(appPath, "Contents", "Info.plist")
      if (!fs.existsSync(plistPath)) continue
      const jsonText = await tryExecText("/usr/bin/plutil", [
        "-convert",
        "json",
        "-o",
        "-",
        plistPath,
      ])
      if (!jsonText) continue
      try {
        const info = JSON.parse(jsonText) as Record<string, unknown>
        const bundleId =
          typeof info.CFBundleIdentifier === "string"
            ? info.CFBundleIdentifier.trim()
            : ""
        if (!bundleId) continue
        const shortVer =
          typeof info.CFBundleShortVersionString === "string"
            ? info.CFBundleShortVersionString.trim()
            : null
        const buildStr =
          typeof info.CFBundleVersion === "string"
            ? info.CFBundleVersion.trim()
            : ""
        const parsedBuild = /^\d+$/.test(buildStr) ? Number(buildStr) : null
        map.set(bundleId, {
          bundleId,
          version: shortVer || buildStr || null,
          buildCode:
            parsedBuild !== null && Number.isSafeInteger(parsedBuild)
              ? parsedBuild
              : null,
          path: appPath,
        })
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error)
        logduck.warn(`解析应用 Info.plist 失败（${appPath}）：${detail}`, {
          tag: "store",
        })
      }
    }
  }
  return map
}

const scanCliInstalled = async (
  cliName: string
): Promise<{
  installed: boolean
  version: string | null
  path: string | null
}> => {
  const localBin = path.join(os.homedir(), ".local", "bin", cliName)
  const resolved = findCliBin(cliName, {
    candidates: [
      localBin,
      `/usr/local/bin/${cliName}`,
      `/opt/homebrew/bin/${cliName}`,
    ],
  })
  if (!resolved) return { installed: false, version: null, path: null }
  const out = await tryExecText(resolved, ["--version"], { timeoutMs: 3000 })
  const match = out ? SEMVER_RE.exec(out) : null
  return { installed: true, version: match ? match[0] : null, path: resolved }
}

const computeHasUpdate = (input: {
  installed: boolean
  installedVersion: string | null
  installedBuildCode: number | null
  latest: StoreRelease | null
}): boolean => {
  if (!input.installed || !input.latest) return false
  if (
    input.installedBuildCode !== null &&
    input.latest.buildCode > 0 &&
    input.installedBuildCode !== input.latest.buildCode
  ) {
    return input.latest.buildCode > input.installedBuildCode
  }
  if (!input.installedVersion) return false
  return input.installedVersion !== input.latest.version
}

export const collectLocalStoreStatus = async (
  repo: StoreRepository
): Promise<StoreLocalStatusResponse> => {
  const { platform, arch, hostPlatform } = detectHostTarget()
  const catalog = await fetchStoreCatalogData(repo)
  const macApps =
    platform === "darwin" ? await scanMacApplications() : new Map()
  const items: StoreLocalInstallState[] = []

  for (const app of catalog.apps) {
    const latest = pickLatestReleaseForTarget(app, platform, arch)
    if (app.kind === "macos-app" && platform === "darwin") {
      const hit = app.bundleId ? macApps.get(app.bundleId) : undefined
      items.push({
        appId: app.id,
        installed: Boolean(hit),
        installedVersion: hit?.version ?? null,
        installedBuildCode: hit?.buildCode ?? null,
        installedPath: hit?.path ?? null,
        latestRelease: latest,
        hasUpdate: computeHasUpdate({
          installed: Boolean(hit),
          installedVersion: hit?.version ?? null,
          installedBuildCode: hit?.buildCode ?? null,
          latest,
        }),
      })
    } else if (app.kind === "cli" && app.cliName) {
      const hit = await scanCliInstalled(app.cliName)
      items.push({
        appId: app.id,
        installed: hit.installed,
        installedVersion: hit.version,
        installedBuildCode: null,
        installedPath: hit.path,
        latestRelease: latest,
        hasUpdate: computeHasUpdate({
          installed: hit.installed,
          installedVersion: hit.version,
          installedBuildCode: null,
          latest,
        }),
      })
    } else if (latest) {
      items.push({
        appId: app.id,
        installed: false,
        installedVersion: null,
        installedBuildCode: null,
        installedPath: null,
        latestRelease: latest,
        hasUpdate: false,
      })
    }
  }

  return {
    platform,
    arch,
    hostPlatform,
    checkedAt: Date.now(),
    items,
  }
}

const computeSha256 = async (filePath: string): Promise<string> => {
  const hash = createHash("sha256")
  for await (const chunk of fs.createReadStream(filePath)) {
    hash.update(chunk as Buffer)
  }
  return hash.digest("hex")
}

const downloadArtifactToTemp = async (input: {
  repo: StoreRepository
  release: StoreRelease
  destFile: string
}): Promise<void> => {
  const config = input.repo.getConfig()
  if (config.isSource) {
    const row = input.repo.getReleaseRow(input.release.id)
    if (!row) {
      throw new PublicOperationError(404, "本地源站中未找到该发布版本")
    }
    const src = resolveArtifactAbsPath(config.storageDir, row.relative_path)
    await fsp.copyFile(src, input.destFile)
  } else {
    if (!config.sourceUrl) {
      throw new PublicOperationError(400, "尚未配置商店源站地址")
    }
    const url = `${config.sourceUrl}${ApiPath.storeDownloadArtifact.replace(
      ":releaseId",
      encodeURIComponent(input.release.id)
    )}`
    const response = await fetch(url, {
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    })
    if (!response.ok || !response.body) {
      throw new PublicOperationError(
        500,
        `下载制品失败（HTTP ${response.status}）：${url}`
      )
    }
    const readable = Readable.fromWeb(
      response.body as Parameters<typeof Readable.fromWeb>[0]
    )
    await pipeline(readable, fs.createWriteStream(input.destFile))
  }

  const actualSha = await computeSha256(input.destFile)
  if (actualSha !== input.release.sha256.toLowerCase()) {
    throw new PublicOperationError(
      409,
      `制品 SHA-256 校验失败（期望 ${input.release.sha256.slice(0, 12)}…，实得 ${actualSha.slice(0, 12)}…）`
    )
  }
}

const findExtractedAppBundle = async (dir: string): Promise<string | null> => {
  const entries = await fsp.readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    if (entry.isDirectory() && entry.name.endsWith(".app")) {
      return path.join(dir, entry.name)
    }
  }
  for (const entry of entries) {
    if (entry.isDirectory() && !entry.name.startsWith("__MACOSX")) {
      const nested = await findExtractedAppBundle(path.join(dir, entry.name))
      if (nested) return nested
    }
  }
  return null
}

const installMacAppFromZip = async (input: {
  zipPath: string
  app: StoreApp
  relaunch: boolean
}): Promise<{ path: string; note: string }> => {
  const extractDir = path.join(os.tmpdir(), `hostdeck-store-${randomUUID()}`)
  await fsp.mkdir(extractDir, { recursive: true })
  try {
    const unzipOut = await tryExecText(
      "/usr/bin/ditto",
      ["-x", "-k", input.zipPath, extractDir],
      { timeoutMs: 60_000 }
    )
    if (unzipOut === null) {
      throw new PublicOperationError(500, "解压 macOS 应用包失败（ditto）")
    }
    const appBundle = await findExtractedAppBundle(extractDir)
    if (!appBundle) {
      throw new PublicOperationError(400, "压缩包中未找到 .app 目录")
    }
    const plistPath = path.join(appBundle, "Contents", "Info.plist")
    if (!fs.existsSync(plistPath)) {
      throw new PublicOperationError(400, "应用包缺少 Contents/Info.plist")
    }
    const targetName = path.basename(appBundle)
    const targetPath = path.join("/Applications", targetName)
    await tryExecText("/usr/bin/xattr", [
      "-dr",
      "com.apple.quarantine",
      appBundle,
    ])
    const signOk = await tryExecText("/usr/bin/codesign", [
      "--verify",
      "--deep",
      "--strict",
      appBundle,
    ])
    const signNote =
      signOk === null ? "（签名校验未通过，如影响授权请确认固定签名）" : ""

    if (input.relaunch && fs.existsSync(targetPath)) {
      const appDisplay = path.basename(targetName, ".app")
      await tryExecText("/usr/bin/osascript", [
        "-e",
        `tell application "${appDisplay.replaceAll('"', '\\"')}" to quit`,
      ])
    }

    const backupPath = `${targetPath}.store-backup-${Date.now()}`
    let movedOld = false
    try {
      if (fs.existsSync(targetPath)) {
        await fsp.rename(targetPath, backupPath)
        movedOld = true
      }
      await fsp.cp(appBundle, targetPath, {
        recursive: true,
        verbatimSymlinks: true,
      })
      if (movedOld) {
        await fsp.rm(backupPath, { recursive: true, force: true })
      }
    } catch (error) {
      if (movedOld && fs.existsSync(backupPath)) {
        await fsp
          .rm(targetPath, { recursive: true, force: true })
          .catch(() => {})
        await fsp.rename(backupPath, targetPath).catch(() => {})
      }
      throw error
    }

    if (input.relaunch) {
      await tryExecText("/usr/bin/open", ["-a", targetPath])
    }
    return { path: targetPath, note: signNote }
  } finally {
    await fsp.rm(extractDir, { recursive: true, force: true }).catch(() => {})
  }
}

export const installStoreReleaseLocally = async (input: {
  repo: StoreRepository
  appId: string
  releaseId: string
  relaunch?: boolean
}): Promise<StoreInstallResponse> => {
  const catalog = await fetchStoreCatalogData(input.repo)
  const app = catalog.apps.find((item) => item.id === input.appId)
  if (!app) {
    throw new PublicOperationError(404, `未找到应用：${input.appId}`)
  }
  const release = app.releases.find((item) => item.id === input.releaseId)
  if (!release) {
    throw new PublicOperationError(404, `未找到发布版本：${input.releaseId}`)
  }
  const { platform } = detectHostTarget()
  if (release.platform !== platform) {
    throw new PublicOperationError(
      400,
      `目标平台不匹配：制品为 ${release.platform}，本机为 ${platform}`
    )
  }

  const tempFile = path.join(
    os.tmpdir(),
    `hostdeck-store-${randomUUID()}-${path.basename(release.filename)}`
  )
  try {
    await downloadArtifactToTemp({
      repo: input.repo,
      release,
      destFile: tempFile,
    })

    if (app.kind === "macos-app") {
      if (platform !== "darwin") {
        throw new PublicOperationError(400, "非 macOS 主机无法安装 .app 应用")
      }
      const result = await installMacAppFromZip({
        zipPath: tempFile,
        app,
        relaunch: Boolean(input.relaunch),
      })
      logduck.info("应用商店已安装 macOS 应用", {
        tag: "store",
        extra: { appId: app.id, version: release.version, target: result.path },
      })
      return {
        mode: "replaced",
        message: `已安装 ${app.name} ${release.version}${result.note}`,
        installedVersion: release.version,
        installedPath: result.path,
      }
    }

    if (app.kind === "cli") {
      const binName = app.cliName?.trim() || app.id
      const binDir = path.join(os.homedir(), ".local", "bin")
      await fsp.mkdir(binDir, { recursive: true })
      const targetPath = path.join(binDir, binName)
      const stagingPath = `${targetPath}.store-tmp-${randomUUID()}`
      await fsp.copyFile(tempFile, stagingPath)
      await fsp.chmod(stagingPath, 0o755)
      await fsp.rename(stagingPath, targetPath)
      logduck.info("应用商店已安装 CLI", {
        tag: "store",
        extra: { appId: app.id, version: release.version, target: targetPath },
      })
      return {
        mode: "replaced",
        message: `已安装 CLI ${binName} ${release.version} 到 ${targetPath}`,
        installedVersion: release.version,
        installedPath: targetPath,
      }
    }

    throw new PublicOperationError(
      400,
      `当前主机不支持直接安装类型：${app.kind}`
    )
  } finally {
    await fsp.rm(tempFile, { force: true }).catch(() => {})
  }
}
