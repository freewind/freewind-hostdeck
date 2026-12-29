import { execFile } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import fs from "node:fs"
import fsp from "node:fs/promises"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { promisify } from "node:util"
import type { AppHono } from "@server/common/hono"
import { streamToWebResponse, webBodyToReadable } from "@server/common/hono"
import { kickstartRestart, readRuntime } from "@server/common/launchd"
import { logduck } from "@server/common/logduck/client"
import { PublicOperationError } from "@server/common/public-error"
import {
  APP_BUILT_AT,
  APP_VERSION,
  DATA_DIR,
  IS_ROUTER_BUNDLE,
  PROJECT_ROOT,
} from "@server/env"
import {
  clearRelayCache,
  fetchHostWithRelay,
  getCachedRelayOrigin,
  isConnectFailure,
  listRelayCandidates,
} from "@server/hosts/relay"
import type { HostStore } from "@server/hosts/store"
import type {
  GlobalSelfDeployHost,
  GlobalSelfDeployResponse,
  GlobalSelfDeploySyncBody,
  SelfDeployBuildTarget,
  SelfDeployJob,
  SelfDeployNodeInfo,
  SelfDeployRestartMethod,
  SelfDeployTargetKind,
  SelfDeployTargetProgress,
} from "@shared/api-contract"
import { SelfDeployNodeInfoSchema } from "@shared/api-contract/schemas/global"
import { ApiPath } from "@shared/api-path"
import { describeError } from "@shared/format"
import {
  buildProxyTargetUrl,
  LOCAL_HOST_ID,
  PROXY_HOP_HEADER,
  PROXY_RELAY_ERROR_HEADER,
  PROXY_RELAY_TARGET_HEADER,
  PROXY_UPSTREAM_HEADER,
} from "@shared/hosts"

const execFileAsync = promisify(execFile)

const BUNDLE_FILE_NAME = "hostdeck.mjs"
const BUNDLE_META_FILE_NAME = "hostdeck.meta.json"
const ANDROID_PROJECT_DIR = path.join(PROJECT_ROOT, "android")
const ANDROID_APK_FILE_NAME = "app-release.apk"
const ANDROID_APK_PATH = path.join(
  ANDROID_PROJECT_DIR,
  "app",
  "build",
  "outputs",
  "apk",
  "release",
  ANDROID_APK_FILE_NAME
)
const ANDROID_OUTPUT_METADATA_PATH = path.join(
  path.dirname(ANDROID_APK_PATH),
  "output-metadata.json"
)
const ANDROID_BUILD_CONFIG_PATH = path.join(
  ANDROID_PROJECT_DIR,
  "app",
  "build",
  "generated",
  "source",
  "buildConfig",
  "release",
  "com",
  "freewind",
  "hostdeck",
  "BuildConfig.java"
)
const STAGING_DIR = path.join(DATA_DIR, "self-deploy-staging")
const PROBE_TIMEOUT_MS = 8_000
const BUILD_TIMEOUT_MS = 5 * 60_000
const UPLOAD_TIMEOUT_MS = 5 * 60_000
const VERIFY_INITIAL_DELAY_MS = 1_500
const VERIFY_POLL_INTERVAL_MS = 1_500
const VERIFY_TIMEOUT_MS = 45_000
const FREE_SPACE_HEADROOM_BYTES = 64 * 1024 * 1024
const MAX_KEPT_JOBS = 20

const HEADER_BUNDLE_SHA256 = "x-hostdeck-bundle-sha256"
const HEADER_BUNDLE_VERSION = "x-hostdeck-bundle-version"
const HEADER_BUNDLE_BUILT_AT = "x-hostdeck-bundle-built-at"
const HEADER_BUNDLE_SIZE = "x-hostdeck-bundle-size"

type SelfRestartHandler = (exitCode: number) => void

let registeredRestartHandler: SelfRestartHandler | null = null
let buildInProgress = false

/** 由 main.ts 启动后注册优雅退出回调，以便自部署替换完成后平滑重启。 */
export const registerSelfRestartHandler = (
  handler: SelfRestartHandler
): void => {
  registeredRestartHandler = handler
}

type BundleMetaSidecar = {
  version?: unknown
  builtAt?: unknown
  size?: unknown
  sha256?: unknown
}

type ShaCacheEntry = {
  key: string
  sha256: string
}

let shaCache: ShaCacheEntry | null = null
let androidShaCache: ShaCacheEntry | null = null

const computeFileSha256 = async (filePath: string): Promise<string> => {
  const hash = createHash("sha256")
  const stream = fs.createReadStream(filePath)
  for await (const chunk of stream) {
    hash.update(chunk as Buffer)
  }
  return hash.digest("hex")
}

const getCachedSha256 = async (
  cacheSlot: "single" | "android",
  filePath: string,
  size: number,
  mtimeMs: number
): Promise<string> => {
  const key = `${filePath}:${size}:${mtimeMs}`
  const current = cacheSlot === "android" ? androidShaCache : shaCache
  if (current && current.key === key) return current.sha256
  const sha256 = await computeFileSha256(filePath)
  const entry = { key, sha256 }
  if (cacheSlot === "android") {
    androidShaCache = entry
  } else {
    shaCache = entry
  }
  return sha256
}

export const clearBundleShaCache = (): void => {
  shaCache = null
  androidShaCache = null
}

const resolveJavaHome = (): string | null => {
  const candidates = [
    process.env.JAVA_HOME,
    "/usr/local/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home",
    "/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home",
    "/usr/local/opt/openjdk/libexec/openjdk.jdk/Contents/Home",
    "/opt/homebrew/opt/openjdk/libexec/openjdk.jdk/Contents/Home",
    "/Applications/Android Studio.app/Contents/jbr/Contents/Home",
  ]
  for (const dir of candidates) {
    if (dir && fs.existsSync(path.join(dir, "bin", "java"))) {
      return dir
    }
  }
  return null
}

const resolveGradleBinary = (): string | null => {
  const pathEnv = process.env.PATH ?? ""
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue
    const candidate = path.join(dir, "gradle")
    if (fs.existsSync(candidate)) return candidate
  }
  const distsDir = path.join(os.homedir(), ".gradle", "wrapper", "dists")
  try {
    const entries = fs
      .readdirSync(distsDir)
      .filter((name) => name.startsWith("gradle-8.13"))
      .concat(
        fs
          .readdirSync(distsDir)
          .filter(
            (name) =>
              name.startsWith("gradle-") && !name.startsWith("gradle-8.13")
          )
      )
    for (const dist of entries) {
      const distPath = path.join(distsDir, dist)
      if (!fs.statSync(distPath).isDirectory()) continue
      for (const hashDir of fs.readdirSync(distPath)) {
        const hashPath = path.join(distPath, hashDir)
        if (!fs.statSync(hashPath).isDirectory()) continue
        for (const inner of fs.readdirSync(hashPath)) {
          const candidate = path.join(hashPath, inner, "bin", "gradle")
          if (fs.existsSync(candidate)) return candidate
        }
      }
    }
  } catch {
    return null
  }
  return null
}

const readAndroidBuildMeta = async (): Promise<{
  version: string | null
  builtAt: number | null
}> => {
  let version: string | null = null
  let builtAt: number | null = null
  try {
    const javaSrc = await fsp.readFile(ANDROID_BUILD_CONFIG_PATH, "utf8")
    const verMatch = javaSrc.match(/VERSION_NAME\s*=\s*"([^"]+)"/)
    const shaMatch = javaSrc.match(/GIT_SHA\s*=\s*"([^"]+)"/)
    if (verMatch?.[1]) {
      const baseVer = verMatch[1].trim()
      const sha = shaMatch?.[1]?.trim()
      version = sha && sha !== "nogit" ? `${baseVer}+${sha}` : baseVer
    }
    const builtMatch = javaSrc.match(/BUILT_AT\s*=\s*(\d+)L?/)
    if (builtMatch?.[1]) {
      const parsed = Number(builtMatch[1])
      if (Number.isFinite(parsed) && parsed > 0) builtAt = Math.floor(parsed)
    }
  } catch {
    // fallback to output-metadata.json
  }
  if (!version) {
    try {
      const raw = await fsp.readFile(ANDROID_OUTPUT_METADATA_PATH, "utf8")
      const meta = JSON.parse(raw) as {
        elements?: Array<{ versionName?: unknown }>
      }
      const ver = meta.elements?.[0]?.versionName
      if (typeof ver === "string" && ver.trim()) version = ver.trim()
    } catch {
      // ignore
    }
  }
  return { version, builtAt }
}

const hasSourceCheckout = (): boolean =>
  fs.existsSync(path.join(PROJECT_ROOT, "scripts", "build-router-bundle.ts"))

const readAndroidArtifactInfo = async () => {
  const hasProject =
    hasSourceCheckout() &&
    fs.existsSync(path.join(ANDROID_PROJECT_DIR, "app", "build.gradle.kts"))
  const canBuildAndroid = hasProject && resolveGradleBinary() !== null
  let androidApkAvailable = false
  let androidApkSize: number | null = null
  let androidApkMtimeMs: number | null = null
  let androidApkSha256: string | null = null
  let androidApkVersion: string | null = null
  let androidApkBuiltAt: number | null = null

  if (hasSourceCheckout()) {
    try {
      const stat = await fsp.stat(ANDROID_APK_PATH)
      if (stat.isFile() && stat.size > 0) {
        androidApkAvailable = true
        androidApkSize = stat.size
        androidApkMtimeMs = stat.mtimeMs
        androidApkSha256 = await getCachedSha256(
          "android",
          ANDROID_APK_PATH,
          stat.size,
          stat.mtimeMs
        )
        const meta = await readAndroidBuildMeta()
        androidApkVersion = meta.version
        androidApkBuiltAt = meta.builtAt ?? Math.floor(stat.mtimeMs)
      }
    } catch {
      androidApkAvailable = false
    }
  }

  return {
    canBuildAndroid,
    androidApkAvailable,
    androidApkSize,
    androidApkMtimeMs,
    androidApkSha256,
    androidApkVersion,
    androidApkBuiltAt,
  }
}

const resolveBundlePath = (): string => {
  if (hasSourceCheckout()) {
    return path.join(PROJECT_ROOT, "dist-router", BUNDLE_FILE_NAME)
  }
  if (IS_ROUTER_BUNDLE) {
    return path.resolve(
      process.argv[1] ?? path.join(PROJECT_ROOT, BUNDLE_FILE_NAME)
    )
  }
  return path.join(PROJECT_ROOT, "dist-router", BUNDLE_FILE_NAME)
}

const resolveMetaPath = (bundlePath: string): string =>
  path.join(path.dirname(bundlePath), BUNDLE_META_FILE_NAME)

const isWritable = async (targetPath: string): Promise<boolean> => {
  try {
    await fsp.access(targetPath, fs.constants.W_OK)
    return true
  } catch {
    return false
  }
}

const readMetaSidecar = async (
  bundlePath: string,
  size: number,
  sha256: string
): Promise<{ version: string | null; builtAt: number | null }> => {
  try {
    const raw = await fsp.readFile(resolveMetaPath(bundlePath), "utf8")
    const parsed = JSON.parse(raw) as BundleMetaSidecar
    if (typeof parsed.size === "number" && parsed.size !== size) {
      return { version: null, builtAt: null }
    }
    if (typeof parsed.sha256 === "string" && parsed.sha256 !== sha256) {
      return { version: null, builtAt: null }
    }
    return {
      version:
        typeof parsed.version === "string" && parsed.version.trim()
          ? parsed.version.trim()
          : null,
      builtAt:
        typeof parsed.builtAt === "number" && Number.isFinite(parsed.builtAt)
          ? Math.floor(parsed.builtAt)
          : null,
    }
  } catch {
    return { version: null, builtAt: null }
  }
}

const HOSTDECK_LAUNCHD_LABEL = "com.freewind.hostdeck"

const detectRestartCapability = async (): Promise<{
  restartMethod: SelfDeployRestartMethod
  managedBySupervisor: boolean
}> => {
  if (process.platform === "darwin") {
    const runtime = await readRuntime("user", HOSTDECK_LAUNCHD_LABEL)
    if (runtime.loaded) {
      return { restartMethod: "launchd", managedBySupervisor: true }
    }
    return {
      restartMethod: IS_ROUTER_BUNDLE ? "process-exit" : "none",
      managedBySupervisor: false,
    }
  }
  if (process.platform === "linux") {
    if (IS_ROUTER_BUNDLE && process.env.INVOCATION_ID) {
      return { restartMethod: "systemd-exit", managedBySupervisor: true }
    }
    return {
      restartMethod: IS_ROUTER_BUNDLE ? "process-exit" : "none",
      managedBySupervisor: false,
    }
  }
  return {
    restartMethod: IS_ROUTER_BUNDLE ? "process-exit" : "none",
    managedBySupervisor: false,
  }
}

export const readSelfDeployNodeInfo = async (): Promise<SelfDeployNodeInfo> => {
  const isSource = hasSourceCheckout()
  const bundlePath = resolveBundlePath()
  const runtimeMode = isSource ? "source" : "bundle"
  const canBuildBundle = isSource

  let bundleAvailable = false
  let bundleSize: number | null = null
  let bundleMtimeMs: number | null = null
  let bundleSha256: string | null = null
  let bundleVersion: string | null = null
  let bundleBuiltAt: number | null = null

  try {
    const stat = await fsp.stat(bundlePath)
    if (stat.isFile() && stat.size > 0) {
      bundleAvailable = true
      bundleSize = stat.size
      bundleMtimeMs = stat.mtimeMs
      bundleSha256 = await getCachedSha256(
        "single",
        bundlePath,
        stat.size,
        stat.mtimeMs
      )
      if (isSource) {
        const meta = await readMetaSidecar(bundlePath, stat.size, bundleSha256)
        bundleVersion = meta.version
        bundleBuiltAt = meta.builtAt
      } else {
        bundleVersion = APP_VERSION
        bundleBuiltAt = APP_BUILT_AT
      }
    }
  } catch {
    bundleAvailable = false
  }

  const canReceiveBundle =
    !isSource &&
    IS_ROUTER_BUNDLE &&
    (await isWritable(path.dirname(bundlePath))) &&
    (!bundleAvailable || (await isWritable(bundlePath)))

  const { restartMethod, managedBySupervisor } = await detectRestartCapability()
  const androidInfo = await readAndroidArtifactInfo()

  return {
    version: APP_VERSION,
    builtAt: APP_BUILT_AT,
    platform: process.platform,
    runtimeMode,
    bundlePath,
    bundleAvailable,
    bundleSize,
    bundleMtimeMs,
    bundleSha256,
    bundleVersion,
    bundleBuiltAt,
    canBuildBundle,
    canReceiveBundle,
    restartMethod,
    managedBySupervisor,
    ...androidInfo,
  }
}

export const buildLocalSelfDeployBundle = async (
  target: SelfDeployBuildTarget = "single"
): Promise<SelfDeployNodeInfo> => {
  if (!hasSourceCheckout()) {
    throw new PublicOperationError(
      409,
      "当前节点为单文件运行模式，不能在本机打包"
    )
  }
  if (buildInProgress) {
    throw new PublicOperationError(409, "已有构建任务正在进行中")
  }

  const buildSingle = target === "single" || target === "all"
  const buildAndroid = target === "android" || target === "all"

  if (buildSingle) {
    const scriptPath = path.join(
      PROJECT_ROOT,
      "scripts",
      "build-router-bundle.ts"
    )
    if (!fs.existsSync(scriptPath)) {
      throw new PublicOperationError(
        409,
        "未找到 scripts/build-router-bundle.ts"
      )
    }
  }

  let gradleBin: string | null = null
  let javaHome: string | null = null
  if (buildAndroid) {
    gradleBin = resolveGradleBinary()
    if (
      !gradleBin ||
      !fs.existsSync(path.join(ANDROID_PROJECT_DIR, "app", "build.gradle.kts"))
    ) {
      throw new PublicOperationError(
        409,
        "未检测到 Android 子工程或可用的 Gradle"
      )
    }
    javaHome = resolveJavaHome()
    if (!javaHome) {
      throw new PublicOperationError(
        409,
        "未检测到可用的 Java 运行时（请安装 JDK 17 或设置 JAVA_HOME）"
      )
    }
  }

  buildInProgress = true
  try {
    if (buildSingle) {
      await execFileAsync("pnpm", ["build:single"], {
        cwd: PROJECT_ROOT,
        timeout: BUILD_TIMEOUT_MS,
        maxBuffer: 10 * 1024 * 1024,
      })
    }
    if (buildAndroid && gradleBin && javaHome) {
      const gradleEnv: NodeJS.ProcessEnv = {
        ...process.env,
        JAVA_HOME: javaHome,
        PATH: `${path.join(javaHome, "bin")}${path.delimiter}${process.env.PATH ?? ""}`,
      }
      await execFileAsync(gradleBin, ["assembleRelease"], {
        cwd: ANDROID_PROJECT_DIR,
        env: gradleEnv,
        timeout: BUILD_TIMEOUT_MS,
        maxBuffer: 10 * 1024 * 1024,
      })
    }
    clearBundleShaCache()
    return await readSelfDeployNodeInfo()
  } catch (error) {
    const stderr =
      error && typeof error === "object" && "stderr" in error
        ? String(error.stderr ?? "").trim()
        : ""
    const tail = stderr ? stderr.split("\n").slice(-6).join(" | ") : ""
    const label =
      target === "android"
        ? "构建 Android APK"
        : target === "all"
          ? "构建全部版本"
          : "构建单文件"
    throw new PublicOperationError(
      500,
      tail ? `${label}失败：${tail}` : `${label}失败：${describeError(error)}`
    )
  } finally {
    buildInProgress = false
  }
}

const scheduleSelfRestart = (restartMethod: SelfDeployRestartMethod): void => {
  const timer = setTimeout(() => {
    if (restartMethod === "launchd") {
      void kickstartRestart("user", HOSTDECK_LAUNCHD_LABEL).catch((error) => {
        logduck.error(`自部署重启 launchd 失败：${describeError(error)}`, {
          tag: "self-deploy",
        })
      })
      return
    }
    if (registeredRestartHandler) {
      registeredRestartHandler(75)
      return
    }
    logduck.info("自部署替换完成，即将以退出码 75 退出以触发进程守护重启", {
      tag: "self-deploy",
    })
    void logduck.shutdown(1000).finally(() => process.exit(75))
  }, 250)
  timer.unref()
}

const ensureFreeSpace = async (
  targetDir: string,
  requiredBytes: number
): Promise<void> => {
  try {
    const statfs = await fsp.statfs(targetDir)
    const available = Number(statfs.bavail) * Number(statfs.bsize)
    if (
      Number.isFinite(available) &&
      available < requiredBytes + FREE_SPACE_HEADROOM_BYTES
    ) {
      const needMb = Math.ceil(
        (requiredBytes + FREE_SPACE_HEADROOM_BYTES) / 1024 / 1024
      )
      const availMb = Math.floor(available / 1024 / 1024)
      throw new PublicOperationError(
        409,
        `目标磁盘剩余空间不足（需要至少 ${needMb} MB，当前可用 ${availMb} MB）`
      )
    }
  } catch (error) {
    if (error instanceof PublicOperationError) throw error
  }
}

const replaceBundleAtomically = async (
  bundlePath: string,
  sourceStream: Readable,
  options: {
    expectedSha256?: string | null
    contentLength?: number | null
  }
): Promise<{ sha256: string; size: number }> => {
  const dir = path.dirname(bundlePath)
  await fsp.mkdir(dir, { recursive: true })
  if (options.contentLength && options.contentLength > 0) {
    await ensureFreeSpace(dir, options.contentLength)
  }

  let originalMode: number | null = null
  try {
    originalMode = (await fsp.stat(bundlePath)).mode & 0o777
  } catch {
    originalMode = null
  }

  const tmpPath = path.join(
    dir,
    `.${BUNDLE_FILE_NAME}.tmp-${Date.now()}-${randomUUID().slice(0, 8)}`
  )
  const hash = createHash("sha256")
  let size = 0

  try {
    const writeStream = fs.createWriteStream(tmpPath, {
      mode: originalMode ?? 0o644,
    })
    sourceStream.on("data", (chunk: Buffer | Uint8Array) => {
      size += chunk.byteLength
      hash.update(chunk)
    })
    await pipeline(sourceStream, writeStream)

    if (size === 0) {
      throw new PublicOperationError(400, "上传的单文件包为空")
    }
    const sha256 = hash.digest("hex")
    if (
      options.expectedSha256 &&
      sha256.toLowerCase() !== options.expectedSha256.trim().toLowerCase()
    ) {
      throw new PublicOperationError(
        400,
        `单文件校验失败：期望 SHA-256 ${options.expectedSha256.slice(0, 8)}，实际 ${sha256.slice(0, 8)}`
      )
    }
    if (originalMode !== null) {
      await fsp.chmod(tmpPath, originalMode)
    }
    await fsp.rename(tmpPath, bundlePath)
    clearBundleShaCache()
    return { sha256, size }
  } catch (error) {
    await fsp.unlink(tmpPath).catch(() => undefined)
    throw error
  }
}

export const applyLocalBundleFromFile = async (
  stagedFilePath: string,
  options: { expectedSha256?: string | null; restart: boolean }
): Promise<{
  sha256: string
  size: number
  restarting: boolean
  restartMethod: SelfDeployRestartMethod
}> => {
  if (hasSourceCheckout() || !IS_ROUTER_BUNDLE) {
    throw new PublicOperationError(
      409,
      "当前节点为源码主机，不支持通过单文件在线覆盖替换"
    )
  }
  const bundlePath = resolveBundlePath()
  const stat = await fsp.stat(stagedFilePath)
  const result = await replaceBundleAtomically(
    bundlePath,
    fs.createReadStream(stagedFilePath),
    {
      expectedSha256: options.expectedSha256,
      contentLength: stat.size,
    }
  )
  const { restartMethod } = await detectRestartCapability()
  const restarting = options.restart && restartMethod !== "none"
  if (restarting) {
    scheduleSelfRestart(restartMethod)
  }
  return { ...result, restarting, restartMethod }
}

/** 注册单文件与 Android APK 流式下载/上传端点（传输例外，不进 OpenAPI JSON 契约）。 */
export const registerSelfDeployEndpoints = (app: AppHono): void => {
  app.get(ApiPath.selfDeployAndroidBundle, async (c) => {
    const info = await readSelfDeployNodeInfo()
    if (!info.androidApkAvailable || info.androidApkSize === null) {
      return c.json({ message: "当前主机没有可用的 Android APK 安装包" }, 404)
    }
    const headers: Record<string, string> = {
      "content-type": "application/vnd.android.package-archive",
      "content-length": String(info.androidApkSize),
      "content-disposition": `attachment; filename="${ANDROID_APK_FILE_NAME}"`,
      [HEADER_BUNDLE_SIZE]: String(info.androidApkSize),
    }
    if (info.androidApkSha256) {
      headers[HEADER_BUNDLE_SHA256] = info.androidApkSha256
    }
    if (info.androidApkVersion) {
      headers[HEADER_BUNDLE_VERSION] = info.androidApkVersion
    }
    if (info.androidApkBuiltAt !== null) {
      headers[HEADER_BUNDLE_BUILT_AT] = String(info.androidApkBuiltAt)
    }
    return streamToWebResponse(
      fs.createReadStream(ANDROID_APK_PATH),
      200,
      headers
    )
  })

  app.get(ApiPath.selfDeployBundle, async (c) => {
    const info = await readSelfDeployNodeInfo()
    if (!info.bundleAvailable || info.bundleSize === null) {
      return c.json(
        { message: "当前主机没有可用的 hostdeck.mjs 单文件包" },
        404
      )
    }
    const headers: Record<string, string> = {
      "content-type": "application/octet-stream",
      "content-length": String(info.bundleSize),
      "content-disposition": `attachment; filename="${BUNDLE_FILE_NAME}"`,
      [HEADER_BUNDLE_SIZE]: String(info.bundleSize),
    }
    if (info.bundleSha256) {
      headers[HEADER_BUNDLE_SHA256] = info.bundleSha256
    }
    if (info.bundleVersion) {
      headers[HEADER_BUNDLE_VERSION] = info.bundleVersion
    }
    if (info.bundleBuiltAt !== null) {
      headers[HEADER_BUNDLE_BUILT_AT] = String(info.bundleBuiltAt)
    }
    return streamToWebResponse(
      fs.createReadStream(info.bundlePath),
      200,
      headers
    )
  })

  app.post(ApiPath.selfDeployBundle, async (c) => {
    if (hasSourceCheckout() || !IS_ROUTER_BUNDLE) {
      return c.json(
        {
          message: "当前主机为源码主机，不接受在线覆盖单文件包",
        },
        409
      )
    }
    const expectedSha256 = c.req.query("sha256")?.trim() || null
    const restart = c.req.query("restart") !== "0"
    const rawLen = Number(c.req.header("content-length"))
    const contentLength =
      Number.isFinite(rawLen) && rawLen > 0 ? Math.floor(rawLen) : null
    const bundlePath = resolveBundlePath()

    try {
      const readable = webBodyToReadable(c, UPLOAD_TIMEOUT_MS)
      const replaced = await replaceBundleAtomically(bundlePath, readable, {
        expectedSha256,
        contentLength,
      })
      const { restartMethod } = await detectRestartCapability()
      const restarting = restart && restartMethod !== "none"
      logduck.info("已通过自部署接口替换 hostdeck.mjs", {
        tag: "self-deploy",
        extra: {
          size: replaced.size,
          sha256: replaced.sha256.slice(0, 12),
          restarting,
          restartMethod,
        },
      })
      if (restarting) {
        scheduleSelfRestart(restartMethod)
      }
      return c.json(
        {
          message: restarting
            ? "已替换 hostdeck.mjs 并触发重启"
            : "已替换 hostdeck.mjs（未重启）",
          sha256: replaced.sha256,
          size: replaced.size,
          restarting,
          restartMethod,
        },
        200
      )
    } catch (error) {
      if (error instanceof PublicOperationError) {
        return c.json({ message: error.message }, error.status)
      }
      return c.json({ message: `写入失败：${describeError(error)}` }, 500)
    }
  })
}

const isNetworkFailure = (error: unknown): boolean => {
  if (!(error instanceof Error)) return true
  return (
    error.name === "AbortError" ||
    error.name === "TimeoutError" ||
    error.name === "TypeError"
  )
}

const formatProbeError = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

const probeRemoteHealth = async (
  hostStore: HostStore,
  host: { host: string; port: number }
): Promise<{
  reachable: boolean
  version: string | null
  builtAt: number | null
  relayOrigin: string | null
}> => {
  const url = buildProxyTargetUrl(host.host, host.port, ApiPath.health)
  try {
    const { response, relayOrigin } = await fetchHostWithRelay(hostStore, url, {
      method: "GET",
      timeoutMs: PROBE_TIMEOUT_MS,
    })
    if (!response.ok) {
      return { reachable: true, version: null, builtAt: null, relayOrigin }
    }
    const data = (await response.json()) as {
      version?: unknown
      builtAt?: unknown
    }
    return {
      reachable: true,
      version: typeof data.version === "string" ? data.version : null,
      builtAt:
        typeof data.builtAt === "number" && Number.isFinite(data.builtAt)
          ? Math.floor(data.builtAt)
          : null,
      relayOrigin,
    }
  } catch {
    return {
      reachable: false,
      version: null,
      builtAt: null,
      relayOrigin: null,
    }
  }
}

const probeRemoteSelfDeploy = async (
  hostStore: HostStore,
  host: {
    id: string
    name: string
    host: string
    port: number
    icon: string | null
    iconColor: string | null
  }
): Promise<GlobalSelfDeployHost> => {
  const base = {
    id: host.id,
    name: host.name,
    isLocal: false,
    hostAddress: `${host.host}:${host.port}`,
    icon: host.icon,
    iconColor: host.iconColor,
  }
  const url = buildProxyTargetUrl(host.host, host.port, ApiPath.selfDeployInfo)
  try {
    const { response, relayOrigin } = await fetchHostWithRelay(hostStore, url, {
      method: "GET",
      timeoutMs: PROBE_TIMEOUT_MS,
    })
    if (response.ok) {
      const parsed = SelfDeployNodeInfoSchema.safeParse(await response.json())
      if (parsed.success) {
        return {
          ...base,
          reachable: true,
          supported: true,
          error: null,
          version: parsed.data.version,
          builtAt: parsed.data.builtAt,
          info: parsed.data,
          relayOrigin,
        }
      }
      return {
        ...base,
        reachable: true,
        supported: false,
        error: "自部署信息格式不兼容",
        version: null,
        builtAt: null,
        info: null,
        relayOrigin,
      }
    }
    if (response.status === 404) {
      const health = await probeRemoteHealth(hostStore, host)
      return {
        ...base,
        reachable: health.reachable,
        supported: false,
        error: "版本较旧，不支持在线同步（请先手动升级一次）",
        version: health.version,
        builtAt: health.builtAt,
        info: null,
        relayOrigin: health.relayOrigin ?? relayOrigin,
      }
    }
    return {
      ...base,
      reachable: true,
      supported: false,
      error: `HTTP ${response.status}`,
      version: null,
      builtAt: null,
      info: null,
      relayOrigin,
    }
  } catch (error) {
    return {
      ...base,
      reachable: !isNetworkFailure(error),
      supported: false,
      error: formatProbeError(error),
      version: null,
      builtAt: null,
      info: null,
      relayOrigin: null,
    }
  }
}

export const collectGlobalSelfDeploy = async (
  hostStore: HostStore
): Promise<GlobalSelfDeployResponse> => {
  const localSettings = hostStore.getLocalSettings()
  const remoteHosts = hostStore.listRemoteHosts().filter((item) => item.enabled)

  const [localInfoRes, ...remoteResults] = await Promise.allSettled([
    readSelfDeployNodeInfo(),
    ...remoteHosts.map((host) => probeRemoteSelfDeploy(hostStore, host)),
  ])

  const localEntry: GlobalSelfDeployHost =
    localInfoRes.status === "fulfilled"
      ? {
          id: LOCAL_HOST_ID,
          name: localSettings.displayName,
          isLocal: true,
          hostAddress: null,
          reachable: true,
          supported: true,
          error: null,
          version: localInfoRes.value.version,
          builtAt: localInfoRes.value.builtAt,
          info: localInfoRes.value,
          relayOrigin: null,
          icon: localSettings.icon,
          iconColor: localSettings.iconColor,
        }
      : {
          id: LOCAL_HOST_ID,
          name: localSettings.displayName,
          isLocal: true,
          hostAddress: null,
          reachable: true,
          supported: false,
          error: formatProbeError(localInfoRes.reason),
          version: APP_VERSION,
          builtAt: APP_BUILT_AT,
          info: null,
          relayOrigin: null,
          icon: localSettings.icon,
          iconColor: localSettings.iconColor,
        }

  const hosts: GlobalSelfDeployHost[] = [localEntry]
  for (const [index, result] of remoteResults.entries()) {
    const remote = remoteHosts[index]
    if (!remote) continue
    if (result.status === "fulfilled") {
      hosts.push(result.value)
    } else {
      hosts.push({
        id: remote.id,
        name: remote.name,
        isLocal: false,
        hostAddress: `${remote.host}:${remote.port}`,
        reachable: false,
        supported: false,
        error: formatProbeError(result.reason),
        version: null,
        builtAt: null,
        info: null,
        relayOrigin: null,
        icon: remote.icon,
        iconColor: remote.iconColor,
      })
    }
  }

  return {
    sampledAt: Date.now(),
    hosts: hostStore.sortWithLocal(hosts, localSettings, remoteHosts),
  }
}

/* -------------------------------------------------------------------------- */
/*                               Sync Job Runner                              */
/* -------------------------------------------------------------------------- */

const jobs = new Map<string, SelfDeployJob>()
let latestJobId: string | null = null

const cloneJob = (job: SelfDeployJob): SelfDeployJob => ({
  ...job,
  targets: job.targets.map((item) => ({ ...item })),
})

const saveJob = (job: SelfDeployJob): void => {
  jobs.set(job.jobId, job)
  latestJobId = job.jobId
  if (jobs.size > MAX_KEPT_JOBS) {
    const oldest = jobs.keys().next().value
    if (oldest) jobs.delete(oldest)
  }
}

export const getSelfDeployJob = (jobId: string): SelfDeployJob | null => {
  const job = jobs.get(jobId)
  return job ? cloneJob(job) : null
}

export const getLatestSelfDeployJob = (): SelfDeployJob | null => {
  if (!latestJobId) return null
  return getSelfDeployJob(latestJobId)
}

const hasRunningJob = (): boolean => {
  for (const job of jobs.values()) {
    if (job.status === "running") return true
  }
  return false
}

const updateTarget = (
  job: SelfDeployJob,
  hostId: string,
  patch: Partial<SelfDeployTargetProgress>
): void => {
  const target = job.targets.find((item) => item.hostId === hostId)
  if (!target) return
  Object.assign(target, patch)
  job.updatedAt = Date.now()
}

type StagedBundle = {
  filePath: string
  shouldDelete: boolean
  size: number
  sha256: string
  version: string | null
  builtAt: number | null
}

const stageSourceBundle = async (
  hostStore: HostStore,
  source:
    | { isLocal: true; name: string }
    | { isLocal: false; name: string; host: string; port: number },
  kind: SelfDeployTargetKind = "single"
): Promise<StagedBundle> => {
  const isAndroid = kind === "android"
  const label = isAndroid ? "Android APK" : "hostdeck.mjs 单文件包"
  if (source.isLocal) {
    const info = await readSelfDeployNodeInfo()
    if (isAndroid) {
      if (
        !info.androidApkAvailable ||
        info.androidApkSize === null ||
        !info.androidApkSha256
      ) {
        throw new Error(`源主机（本机）没有可用的 ${label}`)
      }
      return {
        filePath: ANDROID_APK_PATH,
        shouldDelete: false,
        size: info.androidApkSize,
        sha256: info.androidApkSha256,
        version: info.androidApkVersion,
        builtAt: info.androidApkBuiltAt,
      }
    }
    if (
      !info.bundleAvailable ||
      info.bundleSize === null ||
      !info.bundleSha256
    ) {
      throw new Error(`源主机（本机）没有可用的 ${label}`)
    }
    return {
      filePath: info.bundlePath,
      shouldDelete: false,
      size: info.bundleSize,
      sha256: info.bundleSha256,
      version: info.bundleVersion,
      builtAt: info.bundleBuiltAt,
    }
  }

  await fsp.mkdir(STAGING_DIR, { recursive: true })
  const url = buildProxyTargetUrl(
    source.host,
    source.port,
    isAndroid ? ApiPath.selfDeployAndroidBundle : ApiPath.selfDeployBundle
  )
  const { response } = await fetchHostWithRelay(hostStore, url, {
    method: "GET",
    timeoutMs: UPLOAD_TIMEOUT_MS,
  })
  if (!response.ok) {
    let detail = `HTTP ${response.status}`
    try {
      const body = (await response.json()) as { message?: string }
      if (body.message) detail = body.message
    } catch {
      // keep status text
    }
    throw new Error(`从源主机「${source.name}」拉取 ${label} 失败：${detail}`)
  }
  if (!response.body) {
    throw new Error(`源主机「${source.name}」返回的响应体为空`)
  }

  const expectedSha = response.headers.get(HEADER_BUNDLE_SHA256)?.trim() || null
  const headerVersion =
    response.headers.get(HEADER_BUNDLE_VERSION)?.trim() || null
  const headerBuiltAtRaw = Number(
    response.headers.get(HEADER_BUNDLE_BUILT_AT) ?? ""
  )
  const headerBuiltAt =
    Number.isFinite(headerBuiltAtRaw) && headerBuiltAtRaw > 0
      ? Math.floor(headerBuiltAtRaw)
      : null

  const tmpPath = path.join(
    STAGING_DIR,
    `hostdeck-${Date.now()}-${randomUUID().slice(0, 8)}.${isAndroid ? "apk" : "mjs"}`
  )
  const hash = createHash("sha256")
  let size = 0

  try {
    const readable = Readable.fromWeb(
      response.body as import("node:stream/web").ReadableStream<Uint8Array>
    )
    readable.on("data", (chunk: Buffer | Uint8Array) => {
      size += chunk.byteLength
      hash.update(chunk)
    })
    await pipeline(readable, fs.createWriteStream(tmpPath))
    if (size === 0) {
      throw new Error(`源主机「${source.name}」返回的 hostdeck.mjs 为空`)
    }
    const sha256 = hash.digest("hex")
    if (expectedSha && sha256.toLowerCase() !== expectedSha.toLowerCase()) {
      throw new Error(
        `拉取校验失败：期望 SHA-256 ${expectedSha.slice(0, 8)}，实际 ${sha256.slice(0, 8)}`
      )
    }
    return {
      filePath: tmpPath,
      shouldDelete: true,
      size,
      sha256,
      version: headerVersion,
      builtAt: headerBuiltAt,
    }
  } catch (error) {
    await fsp.unlink(tmpPath).catch(() => undefined)
    throw error
  }
}

type UploadResult = {
  message: string
  restarting: boolean
}

const sendBundleHttp = (
  targetUrl: string,
  staged: StagedBundle,
  options: {
    relayOrigin: string | null
    onProgress: (bytesSent: number) => void
  }
): Promise<UploadResult> =>
  new Promise<UploadResult>((resolve, reject) => {
    const parsed = new URL(
      options.relayOrigin
        ? `${options.relayOrigin}${ApiPath.hostsRelay}`
        : targetUrl
    )
    const headers: http.OutgoingHttpHeaders = {
      "content-type": "application/octet-stream",
      "content-length": String(staged.size),
    }
    if (options.relayOrigin) {
      headers[PROXY_RELAY_TARGET_HEADER] = targetUrl
    } else {
      headers[PROXY_HOP_HEADER] = "1"
    }

    let settled = false
    const req = http.request(
      {
        hostname: parsed.hostname,
        port: Number(parsed.port),
        path: `${parsed.pathname}${parsed.search}`,
        method: "POST",
        headers,
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on("data", (chunk) => chunks.push(Buffer.from(chunk)))
        res.on("end", () => {
          if (settled) return
          settled = true
          const text = Buffer.concat(chunks).toString("utf8")
          const status = res.statusCode ?? 500
          const isRelayErr = res.headers[PROXY_RELAY_ERROR_HEADER] === "1"
          const isOldRelay =
            Boolean(options.relayOrigin) &&
            status === 404 &&
            !res.headers[PROXY_UPSTREAM_HEADER]
          if (isRelayErr || isOldRelay) {
            const err = new Error(
              `中转节点 ${options.relayOrigin} 无法投递目标（HTTP ${status}）`
            ) as Error & { isRelayFailure?: boolean }
            err.isRelayFailure = true
            reject(err)
            return
          }
          if (status >= 400) {
            let message = `目标拒绝更新（HTTP ${status}）`
            try {
              const json = JSON.parse(text) as { message?: string }
              if (json.message) message = json.message
            } catch {
              if (text.trim()) message = `${message}：${text.trim()}`
            }
            reject(new Error(message))
            return
          }
          try {
            const json = JSON.parse(text) as {
              message?: string
              restarting?: boolean
            }
            resolve({
              message: json.message ?? "已替换 hostdeck.mjs",
              restarting: Boolean(json.restarting),
            })
          } catch {
            resolve({ message: "已替换 hostdeck.mjs", restarting: false })
          }
        })
      }
    )

    req.setTimeout(UPLOAD_TIMEOUT_MS, () => {
      if (settled) return
      settled = true
      req.destroy(new Error("上传超时，目标状态未知，请刷新核实"))
    })

    req.on("error", (error) => {
      if (settled) return
      settled = true
      reject(error)
    })

    const fileStream = fs.createReadStream(staged.filePath)
    let sent = 0
    fileStream.on("data", (chunk: string | Buffer) => {
      sent +=
        typeof chunk === "string" ? Buffer.byteLength(chunk) : chunk.byteLength
      options.onProgress(sent)
    })
    fileStream.on("error", (err) => {
      req.destroy(err)
    })
    fileStream.pipe(req)
  })

const uploadBundleToRemote = async (
  hostStore: HostStore,
  remote: { host: string; port: number },
  staged: StagedBundle,
  restart: boolean,
  onProgress: (bytesSent: number) => void,
  kind: SelfDeployTargetKind = "single"
): Promise<UploadResult> => {
  const isAndroid = kind === "android"
  const params = isAndroid
    ? new URLSearchParams({ sha256: staged.sha256, self: "1" })
    : new URLSearchParams({
        sha256: staged.sha256,
        restart: restart ? "1" : "0",
      })
  const endpoint = isAndroid
    ? ApiPath.androidAgentInstallApk
    : ApiPath.selfDeployBundle
  const targetUrl = buildProxyTargetUrl(
    remote.host,
    remote.port,
    `${endpoint}?${params.toString()}`
  )
  const targetOrigin = new URL(targetUrl).origin
  const candidates = listRelayCandidates(hostStore, targetOrigin)
  const cachedRelay = getCachedRelayOrigin(targetOrigin)

  if (cachedRelay && candidates.includes(cachedRelay)) {
    try {
      return await sendBundleHttp(targetUrl, staged, {
        relayOrigin: cachedRelay,
        onProgress,
      })
    } catch (error) {
      const relayErr = error as { isRelayFailure?: boolean }
      if (!relayErr.isRelayFailure && !isConnectFailure(error)) {
        throw error
      }
      clearRelayCache(targetOrigin)
    }
  }

  try {
    return await sendBundleHttp(targetUrl, staged, {
      relayOrigin: null,
      onProgress,
    })
  } catch (directError) {
    // 仅在尚未建立连接时尝试 1 跳中转，防止已发出的请求被重复提交。
    if (!isConnectFailure(directError) || candidates.length === 0) {
      throw directError
    }
    for (const relayOrigin of candidates) {
      onProgress(0)
      try {
        return await sendBundleHttp(targetUrl, staged, {
          relayOrigin,
          onProgress,
        })
      } catch (relayError) {
        const err = relayError as { isRelayFailure?: boolean }
        if (!err.isRelayFailure && !isConnectFailure(relayError)) {
          throw relayError
        }
      }
    }
    throw directError
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const verifyRemoteRestarted = async (
  hostStore: HostStore,
  remote: { host: string; port: number },
  expectedVersion: string | null,
  expectedBuiltAt: number | null,
  kind: SelfDeployTargetKind = "single"
): Promise<
  | { ok: true; version: string | null; builtAt: number | null }
  | { ok: false; message: string }
> => {
  await wait(VERIFY_INITIAL_DELAY_MS)
  const deadline = Date.now() + VERIFY_TIMEOUT_MS
  let lastSeenVersion: string | null = null

  while (Date.now() < deadline) {
    const health = await probeRemoteHealth(hostStore, remote)
    if (health.reachable && health.version) {
      lastSeenVersion = health.version
      const versionMatches =
        !expectedVersion ||
        health.version === expectedVersion ||
        (kind === "android" &&
          (health.version.startsWith(`${expectedVersion}-`) ||
            health.version.startsWith(`${expectedVersion}+`)))
      const builtAtMatches =
        expectedBuiltAt === null ||
        health.builtAt === null ||
        health.builtAt === expectedBuiltAt
      if (versionMatches && builtAtMatches) {
        return {
          ok: true,
          version: health.version,
          builtAt: health.builtAt,
        }
      }
    }
    await wait(VERIFY_POLL_INTERVAL_MS)
  }

  return {
    ok: false,
    message: lastSeenVersion
      ? `已替换并触发重启，但超时后仍返回 ${lastSeenVersion}（期望 ${expectedVersion ?? "新版本"}），请刷新核实`
      : "已替换并触发重启，但未在 45 秒内确认服务恢复，请刷新核实",
  }
}

type ResolvedEndpoint =
  | { id: string; name: string; isLocal: true }
  | { id: string; name: string; isLocal: false; host: string; port: number }

const resolveEndpoint = (
  hostStore: HostStore,
  hostId: string
): ResolvedEndpoint | null => {
  if (hostId === LOCAL_HOST_ID) {
    const local = hostStore.getLocalSettings()
    return { id: LOCAL_HOST_ID, name: local.displayName, isLocal: true }
  }
  const remote = hostStore.getRemoteHostById(hostId)
  if (!remote?.enabled) return null
  return {
    id: remote.id,
    name: remote.name,
    isLocal: false,
    host: remote.host,
    port: remote.port,
  }
}

const deployToSingleTarget = async (
  hostStore: HostStore,
  job: SelfDeployJob,
  target: ResolvedEndpoint,
  staged: StagedBundle,
  kind: SelfDeployTargetKind,
  options?: { isLocalSourceRestart?: boolean }
): Promise<void> => {
  const isAndroid = kind === "android"
  const isLocalSourceRestart = Boolean(options?.isLocalSourceRestart)
  const startedAt = Date.now()
  updateTarget(job, target.id, {
    kind,
    status: isLocalSourceRestart ? "restarting" : "uploading",
    totalBytes: staged.size,
    bytesSent: isLocalSourceRestart ? staged.size : 0,
    startedAt,
    message: isLocalSourceRestart
      ? "正在触发本机重启以加载新版单文件…"
      : isAndroid
        ? "正在上传 Android APK…"
        : target.isLocal
          ? "正在替换本机单文件…"
          : "正在传输 hostdeck.mjs…",
    error: null,
  })

  try {
    if (target.isLocal && isLocalSourceRestart) {
      if (!job.restart) {
        updateTarget(job, target.id, {
          bytesSent: staged.size,
          status: "succeeded",
          message: "本机单文件包已就绪（未重启）",
          verifiedVersion: staged.version,
          verifiedBuiltAt: staged.builtAt,
          finishedAt: Date.now(),
        })
        return
      }
      const { restartMethod } = await detectRestartCapability()
      if (restartMethod === "none") {
        updateTarget(job, target.id, {
          status: "failed",
          message: null,
          error: "当前本机未检测到 launchd 或进程守护，无法自动重启",
          finishedAt: Date.now(),
        })
        return
      }
      updateTarget(job, target.id, {
        bytesSent: staged.size,
        status: "restarting",
        message: "已触发本机重启以加载新版单文件，等待页面重连",
        verifiedVersion: staged.version,
        verifiedBuiltAt: staged.builtAt,
        finishedAt: Date.now(),
      })
      scheduleSelfRestart(restartMethod)
      return
    }

    if (target.isLocal) {
      const applied = await applyLocalBundleFromFile(staged.filePath, {
        expectedSha256: staged.sha256,
        restart: job.restart,
      })
      updateTarget(job, target.id, {
        bytesSent: staged.size,
        status: applied.restarting ? "restarting" : "succeeded",
        message: applied.restarting
          ? "已替换本机文件并触发重启，等待页面重连"
          : "已替换本机文件（未重启）",
        verifiedVersion: applied.restarting ? null : staged.version,
        verifiedBuiltAt: applied.restarting ? null : staged.builtAt,
        finishedAt: Date.now(),
      })
      return
    }

    const uploaded = await uploadBundleToRemote(
      hostStore,
      target,
      staged,
      isAndroid ? true : job.restart,
      (bytesSent) => {
        updateTarget(job, target.id, { bytesSent })
      },
      kind
    )

    if ((!isAndroid && !job.restart) || !uploaded.restarting) {
      updateTarget(job, target.id, {
        bytesSent: staged.size,
        status: "succeeded",
        message: uploaded.message,
        finishedAt: Date.now(),
      })
      return
    }

    updateTarget(job, target.id, {
      bytesSent: staged.size,
      status: "verifying",
      message: isAndroid
        ? "已触发静默更新，正在确认上线版本…"
        : "已替换并触发重启，正在确认上线版本…",
    })

    const verified = await verifyRemoteRestarted(
      hostStore,
      target,
      staged.version,
      staged.builtAt,
      kind
    )
    if (verified.ok) {
      updateTarget(job, target.id, {
        status: "succeeded",
        message: `重启完成，当前运行 ${verified.version ?? "新版本"}`,
        verifiedVersion: verified.version,
        verifiedBuiltAt: verified.builtAt,
        finishedAt: Date.now(),
      })
    } else {
      updateTarget(job, target.id, {
        status: "unknown",
        message: verified.message,
        finishedAt: Date.now(),
      })
    }
  } catch (error) {
    const msg = describeError(error)
    const isUnknown = msg.includes("未知") || msg.includes("超时")
    updateTarget(job, target.id, {
      status: isUnknown ? "unknown" : "failed",
      message: null,
      error: msg,
      finishedAt: Date.now(),
    })
  }
}

type RemoteEndpoint = Extract<ResolvedEndpoint, { isLocal: false }>

const remoteOriginOf = (target: RemoteEndpoint): string =>
  new URL(buildProxyTargetUrl(target.host, target.port, "/")).origin

/**
 * 按 1 跳中转依赖将远程目标拆成两批：
 * - 第一批：非中转节点（含依赖中转的远端节点与普通直连节点）；
 * - 第二批：正为第一批中至少一个节点担任 relayOrigin 的中转节点。
 * 这样可避免中转节点先完成并重启，掐断正在经它传输的其它目标连接。
 */
export const partitionRemoteTargetsByRelay = (
  remoteTargets: readonly RemoteEndpoint[],
  relayOriginByTargetId: ReadonlyMap<string, string | null>
): { regularTargets: RemoteEndpoint[]; relayTargets: RemoteEndpoint[] } => {
  const activeRelayOrigins = new Set<string>()
  for (const target of remoteTargets) {
    const relayOrigin = relayOriginByTargetId.get(target.id)
    if (relayOrigin && relayOrigin !== remoteOriginOf(target)) {
      activeRelayOrigins.add(relayOrigin)
    }
  }
  const regularTargets: RemoteEndpoint[] = []
  const relayTargets: RemoteEndpoint[] = []
  for (const target of remoteTargets) {
    if (activeRelayOrigins.has(remoteOriginOf(target))) {
      relayTargets.push(target)
    } else {
      regularTargets.push(target)
    }
  }
  // 极端情况下若所有目标互为中转（regularTargets 为空），全部放回第一批并发执行避免死锁语义混淆。
  if (regularTargets.length === 0 && relayTargets.length > 0) {
    return { regularTargets: relayTargets, relayTargets: [] }
  }
  return { regularTargets, relayTargets }
}

const resolveRelayOriginsForTargets = async (
  hostStore: HostStore,
  remoteTargets: readonly RemoteEndpoint[]
): Promise<Map<string, string | null>> => {
  const map = new Map<string, string | null>()
  if (remoteTargets.length <= 1) return map

  await Promise.allSettled(
    remoteTargets.map(async (target) => {
      const origin = remoteOriginOf(target)
      const cached = getCachedRelayOrigin(origin)
      if (cached) {
        map.set(target.id, cached)
        return
      }
      const health = await probeRemoteHealth(hostStore, target)
      map.set(target.id, health.relayOrigin)
    })
  )
  return map
}

export const startSelfDeploySyncJob = (
  hostStore: HostStore,
  body: GlobalSelfDeploySyncBody
): SelfDeployJob => {
  if (hasRunningJob()) {
    throw new PublicOperationError(
      409,
      "已有程序同步任务正在执行中，请等待完成"
    )
  }
  const source = resolveEndpoint(hostStore, body.sourceHostId)
  if (!source) {
    throw new PublicOperationError(404, "源主机不存在或未启用")
  }
  const allowLocalSourceSelfTarget = source.isLocal && hasSourceCheckout()
  const uniqueTargetIds = [...new Set(body.targetHostIds)].filter(
    (id) => id !== source.id || allowLocalSourceSelfTarget
  )
  if (uniqueTargetIds.length === 0) {
    throw new PublicOperationError(400, "请至少选择一台不同于源主机的目标主机")
  }

  const targets: ResolvedEndpoint[] = []
  for (const id of uniqueTargetIds) {
    const endpoint = resolveEndpoint(hostStore, id)
    if (!endpoint) {
      throw new PublicOperationError(404, `目标主机不存在或未启用：${id}`)
    }
    targets.push(endpoint)
  }

  const now = Date.now()
  const job: SelfDeployJob = {
    jobId: randomUUID().slice(0, 12),
    status: "running",
    phase: "staging",
    sourceHostId: source.id,
    sourceHostName: source.name,
    sourceVersion: null,
    sourceBuiltAt: null,
    bundleSha256: null,
    bundleSize: null,
    restart: body.restart ?? true,
    createdAt: now,
    updatedAt: now,
    finishedAt: null,
    error: null,
    targets: targets.map((t) => ({
      hostId: t.id,
      hostName: t.name,
      isLocal: t.isLocal,
      kind: "single",
      status: "pending",
      bytesSent: 0,
      totalBytes: null,
      message: null,
      error: null,
      verifiedVersion: null,
      verifiedBuiltAt: null,
      startedAt: null,
      finishedAt: null,
    })),
  }
  saveJob(job)

  void (async () => {
    let singleStaged: StagedBundle | null = null
    let androidStaged: StagedBundle | null = null
    try {
      const targetKindMap = new Map<string, SelfDeployTargetKind>()
      await Promise.allSettled(
        targets.map(async (target) => {
          if (target.isLocal) {
            targetKindMap.set(target.id, "single")
            return
          }
          const probed = await probeRemoteSelfDeploy(hostStore, {
            id: target.id,
            name: target.name,
            host: target.host,
            port: target.port,
            icon: null,
            iconColor: null,
          })
          const kind: SelfDeployTargetKind =
            probed.info?.platform === "android" ? "android" : "single"
          targetKindMap.set(target.id, kind)
          updateTarget(job, target.id, { kind })
        })
      )

      const needsSingle = targets.some(
        (t) => (targetKindMap.get(t.id) ?? "single") === "single"
      )
      const needsAndroid = targets.some(
        (t) => targetKindMap.get(t.id) === "android"
      )

      if (needsSingle) {
        singleStaged = await stageSourceBundle(hostStore, source, "single")
        job.sourceVersion = singleStaged.version
        job.sourceBuiltAt = singleStaged.builtAt
        job.bundleSha256 = singleStaged.sha256
        job.bundleSize = singleStaged.size
      }
      if (needsAndroid) {
        androidStaged = await stageSourceBundle(hostStore, source, "android")
        if (!singleStaged) {
          job.sourceVersion = androidStaged.version
          job.sourceBuiltAt = androidStaged.builtAt
          job.bundleSha256 = androidStaged.sha256
          job.bundleSize = androidStaged.size
        }
      }
      job.phase = "deploying"
      job.updatedAt = Date.now()

      const deployOne = (target: ResolvedEndpoint) => {
        const kind = targetKindMap.get(target.id) ?? "single"
        const staged = kind === "android" ? androidStaged : singleStaged
        if (!staged) {
          updateTarget(job, target.id, {
            status: "failed",
            error: `缺少可用的 ${kind === "android" ? "Android APK" : "hostdeck.mjs"} 产物`,
            finishedAt: Date.now(),
          })
          return Promise.resolve()
        }
        return deployToSingleTarget(hostStore, job, target, staged, kind, {
          isLocalSourceRestart:
            allowLocalSourceSelfTarget &&
            target.isLocal &&
            target.id === source.id,
        })
      }

      const remoteTargets = targets.filter(
        (t): t is RemoteEndpoint => !t.isLocal
      )
      const localTarget = targets.find((t) => t.isLocal) ?? null

      // 部署顺序：1) 被中转节点与普通远程节点 2) 担任中转的远程节点 3) 本机。
      // 避免中转节点或本机提前重启切断正在投递的其它主机连接。
      if (localTarget && remoteTargets.length > 0 && job.restart) {
        updateTarget(job, localTarget.id, {
          message:
            allowLocalSourceSelfTarget && localTarget.id === source.id
              ? "等待远程主机完成后再重启本机…"
              : "等待远程主机完成后再更新重启本机…",
        })
      }
      if (remoteTargets.length > 0) {
        const relayOriginMap = await resolveRelayOriginsForTargets(
          hostStore,
          remoteTargets
        )
        const { regularTargets, relayTargets } = partitionRemoteTargetsByRelay(
          remoteTargets,
          relayOriginMap
        )

        if (relayTargets.length > 0 && regularTargets.length > 0) {
          for (const relay of relayTargets) {
            updateTarget(job, relay.id, {
              message: "等待经本机中转的目标节点完成后再更新重启…",
            })
          }
        }

        if (regularTargets.length > 0) {
          await Promise.allSettled(regularTargets.map(deployOne))
        }

        if (relayTargets.length > 0) {
          await Promise.allSettled(relayTargets.map(deployOne))
        }
      }
      if (localTarget) {
        await deployOne(localTarget)
      }

      const statuses = job.targets.map((t) => t.status)
      const okCount = statuses.filter(
        (s) => s === "succeeded" || s === "restarting"
      ).length
      const failCount = statuses.filter(
        (s) => s === "failed" || s === "unknown"
      ).length
      job.status =
        failCount === 0 ? "succeeded" : okCount === 0 ? "failed" : "partial"
      job.phase = "done"
      job.finishedAt = Date.now()
      job.updatedAt = job.finishedAt
    } catch (error) {
      const msg = describeError(error)
      job.status = "failed"
      job.phase = "done"
      job.error = msg
      job.finishedAt = Date.now()
      job.updatedAt = job.finishedAt
      for (const target of job.targets) {
        if (target.status === "pending") {
          target.status = "failed"
          target.error = msg
          target.finishedAt = job.finishedAt
        }
      }
    } finally {
      if (singleStaged?.shouldDelete) {
        await fsp.unlink(singleStaged.filePath).catch(() => undefined)
      }
      if (androidStaged?.shouldDelete) {
        await fsp.unlink(androidStaged.filePath).catch(() => undefined)
      }
    }
  })()

  return cloneJob(job)
}
