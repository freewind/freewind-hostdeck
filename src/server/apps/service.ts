import { lstatSync, readdirSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  moveToTrashWithDest,
  revealInFinder,
} from "@server/common/file-actions"
import { logduck } from "@server/common/logduck/client"
import {
  commandExists,
  runPrivileged,
  tryExecText,
} from "@server/common/system-exec"
import type {
  AppEntry,
  AppsOverview,
  RevealAppBody,
  UninstallAppBody,
} from "@shared/api-contract"

let cachedOverview: { at: number; overview: AppsOverview } | null = null
const CACHE_TTL_MS = 30_000

const invalidateAppsCache = (): void => {
  cachedOverview = null
}

const parseJsonObject = (text: string | null): Record<string, unknown> => {
  if (!text) return {}
  try {
    const parsed = JSON.parse(text) as unknown
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("JSON 根节点不是对象")
    }
    return parsed as Record<string, unknown>
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(`解析应用 Info.plist JSON 失败：${detail}`, { tag: "apps" })
    throw new Error(`解析应用 Info.plist JSON 失败：${detail}`, {
      cause: error,
    })
  }
}

const stringValue = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null

type MacScanRoot = {
  dir: string
  source: "applications" | "user" | "system"
  deletable: boolean
}

const macScanRoots = (): MacScanRoot[] => [
  { dir: "/Applications", source: "applications", deletable: true },
  {
    dir: path.join(os.homedir(), "Applications"),
    source: "user",
    deletable: true,
  },
  { dir: "/System/Applications", source: "system", deletable: false },
]

const readEntries = (dir: string) => {
  try {
    return readdirSync(dir, { withFileTypes: true, encoding: "utf8" })
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code
    if (code === "ENOENT") return null
    if (code === "EACCES" || code === "EPERM") {
      logduck.warn(`无权限读取应用目录（${dir}）：${code}`, { tag: "apps" })
      return null
    }
    throw error
  }
}

const findAppBundles = (root: string): string[] => {
  const found: string[] = []
  const visit = (dir: string, depth: number): void => {
    const entries = readEntries(dir)
    if (!entries) return
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue
      if (entry.isSymbolicLink()) continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory() && entry.name.endsWith(".app")) {
        found.push(full)
        continue
      }
      if (entry.isDirectory() && depth < 2) visit(full, depth + 1)
    }
  }
  visit(root, 0)
  return found
}

const readMacAppInfo = async (
  appPath: string
): Promise<{
  bundleId: string | null
  version: string | null
  displayName: string | null
}> => {
  const plistPath = path.join(appPath, "Contents", "Info.plist")
  const json = await tryExecText(
    "plutil",
    ["-convert", "json", "-o", "-", plistPath],
    { timeoutMs: 10_000 }
  )
  const info = parseJsonObject(json)
  return {
    bundleId: stringValue(info.CFBundleIdentifier),
    version:
      stringValue(info.CFBundleShortVersionString) ??
      stringValue(info.CFBundleVersion),
    displayName:
      stringValue(info.CFBundleDisplayName) ?? stringValue(info.CFBundleName),
  }
}

const collectMacApps = async (): Promise<AppsOverview> => {
  const entries: AppEntry[] = []
  const seen = new Set<string>()
  for (const root of macScanRoots()) {
    for (const bundlePath of findAppBundles(root.dir)) {
      if (seen.has(bundlePath)) continue
      seen.add(bundlePath)
      const info = await readMacAppInfo(bundlePath)
      const fallbackName = path.basename(bundlePath).replace(/\.app$/i, "")
      entries.push({
        id: bundlePath,
        name: info.displayName ?? fallbackName,
        path: bundlePath,
        bundleId: info.bundleId,
        version: info.version,
        description: null,
        sizeBytes: null,
        source: root.source,
        kind: "macos-app",
        deletable: root.deletable,
      })
    }
  }
  entries.sort((left, right) => left.name.localeCompare(right.name, "zh-CN"))
  return {
    platform: "darwin",
    sampledAt: Date.now(),
    backend: "applications",
    entries,
    note: null,
  }
}

const parseDpkgPackages = (output: string): AppEntry[] => {
  const entries: AppEntry[] = []
  for (const line of output.split("\n")) {
    if (!line.trim()) continue
    const [rawName, version, installedSize, ...summaryParts] = line.split("\t")
    const name = rawName?.trim()
    if (!name) continue
    const sizeKb = Number(installedSize)
    entries.push({
      id: `pkg:${name}`,
      name,
      path: name,
      bundleId: null,
      version: version?.trim() || null,
      description: summaryParts.join("\t").trim() || null,
      sizeBytes: Number.isFinite(sizeKb) && sizeKb > 0 ? sizeKb * 1024 : null,
      source: "package",
      kind: "linux-package",
      deletable: true,
    })
  }
  return entries
}

const collectLinuxPackages = async (): Promise<AppsOverview> => {
  const base = {
    platform: "linux",
    sampledAt: Date.now(),
  }
  if (commandExists("dpkg-query")) {
    const openBrace = String.fromCharCode(123)
    const closeBrace = String.fromCharCode(125)
    const dpkgField = (name: string): string =>
      `$${openBrace}${name}${closeBrace}`
    const format =
      "-f=" +
      dpkgField("binary:Package") +
      "\t" +
      dpkgField("Version") +
      "\t" +
      dpkgField("Installed-Size") +
      "\t" +
      dpkgField("binary:Summary") +
      "\n"
    const output = await tryExecText("dpkg-query", ["-W", format])
    const entries = parseDpkgPackages(output ?? "")
    return {
      ...base,
      backend: "dpkg",
      entries,
      note: entries.length === 0 ? "未读取到已安装的软件包。" : null,
    }
  }
  if (commandExists("rpm")) {
    const output = await tryExecText("rpm", [
      "-qa",
      "--qf",
      "%{NAME}\t%{VERSION}-%{RELEASE}\t%{SIZE}\t%{SUMMARY}\n",
    ])
    const entries: AppEntry[] = []
    for (const line of (output ?? "").split("\n")) {
      if (!line.trim()) continue
      const [rawName, version, sizeText, ...summary] = line.split("\t")
      const name = rawName?.trim()
      if (!name) continue
      const size = Number(sizeText)
      entries.push({
        id: `pkg:${name}`,
        name,
        path: name,
        bundleId: null,
        version: version?.trim() || null,
        description: summary.join("\t").trim() || null,
        sizeBytes: Number.isFinite(size) && size > 0 ? size : null,
        source: "package",
        kind: "linux-package",
        deletable: true,
      })
    }
    entries.sort((left, right) => left.name.localeCompare(right.name))
    return { ...base, backend: "rpm", entries, note: null }
  }
  if (commandExists("pacman")) {
    const output = await tryExecText("pacman", ["-Q"])
    const entries: AppEntry[] = []
    for (const line of (output ?? "").split("\n")) {
      const [name, version] = line.trim().split(/\s+/)
      if (!name) continue
      entries.push({
        id: `pkg:${name}`,
        name,
        path: name,
        bundleId: null,
        version: version ?? null,
        description: null,
        sizeBytes: null,
        source: "package",
        kind: "linux-package",
        deletable: true,
      })
    }
    entries.sort((left, right) => left.name.localeCompare(right.name))
    return { ...base, backend: "pacman", entries, note: null }
  }
  if (commandExists("apk")) {
    const output = await tryExecText("apk", ["info", "-v"])
    const entries: AppEntry[] = []
    for (const line of (output ?? "").split("\n")) {
      const match = /^(.+)-([^-]+)$/.exec(line.trim())
      if (!match?.[1]) continue
      entries.push({
        id: `pkg:${match[1]}`,
        name: match[1],
        path: match[1],
        bundleId: null,
        version: match[2] ?? null,
        description: null,
        sizeBytes: null,
        source: "package",
        kind: "linux-package",
        deletable: true,
      })
    }
    entries.sort((left, right) => left.name.localeCompare(right.name))
    return { ...base, backend: "apk", entries, note: null }
  }
  return {
    ...base,
    backend: "none",
    entries: [],
    note: "未检测到 dpkg / rpm / pacman / apk，当前系统暂不支持应用包管理。",
  }
}

const collectAppsFresh = async (): Promise<AppsOverview> => {
  if (process.platform === "darwin") return collectMacApps()
  if (process.platform === "linux") return collectLinuxPackages()
  return {
    platform: process.platform,
    sampledAt: Date.now(),
    backend: "none",
    entries: [],
    note: `当前平台暂不支持应用管理：${process.platform}`,
  }
}

export const collectApps = async (): Promise<AppsOverview> => {
  if (cachedOverview && Date.now() - cachedOverview.at < CACHE_TTL_MS) {
    return cachedOverview.overview
  }
  const overview = await collectAppsFresh()
  cachedOverview = { at: Date.now(), overview }
  return overview
}

const allowedMacRoots = (): string[] => [
  path.resolve("/Applications"),
  path.resolve(os.homedir(), "Applications"),
]

const assertMacAppPath = (appPath: string): string => {
  if (!path.isAbsolute(appPath) || !appPath.endsWith(".app")) {
    throw new Error("应用路径不合法")
  }
  const resolved = path.resolve(appPath)
  if (resolved.includes("\0")) throw new Error("应用路径不合法")
  const inAllowedRoot = allowedMacRoots().some((root) =>
    resolved.startsWith(`${root}${path.sep}`)
  )
  if (!inAllowedRoot) {
    throw new Error("仅允许操作 /Applications 或 ~/Applications 下的应用")
  }
  let info: ReturnType<typeof lstatSync>
  try {
    info = lstatSync(resolved)
  } catch {
    throw new Error("应用不存在或已被移除")
  }
  if (info.isSymbolicLink()) {
    throw new Error("拒绝删除符号链接应用，请先确认其真实位置")
  }
  if (!info.isDirectory()) throw new Error("目标不是应用包目录")
  return resolved
}

const findEntry = async (id: string): Promise<AppEntry> => {
  const overview = await collectAppsFresh()
  const entry = overview.entries.find((item) => item.id === id)
  if (!entry) throw new Error("应用不存在或已变更，请刷新后重试")
  return entry
}

export const uninstallApp = async (
  input: UninstallAppBody
): Promise<{ message: string }> => {
  const entry = await findEntry(input.id)
  if (!entry.deletable) {
    throw new Error("系统自带应用不允许卸载")
  }
  if (entry.kind === "macos-app") {
    const target = assertMacAppPath(entry.path)
    const result = await moveToTrashWithDest(target)
    invalidateAppsCache()
    return { message: `${entry.name} 已移到废纸篓（${result.dest}）` }
  }
  if (!/^[a-zA-Z0-9.+_:-]+$/.test(entry.path)) {
    throw new Error("软件包名称不合法")
  }
  const overview = await collectAppsFresh()
  if (overview.backend === "dpkg") {
    await runPrivileged("apt-get", ["remove", "-y", "--", entry.path], {
      timeoutMs: 180_000,
    })
  } else if (overview.backend === "rpm") {
    if (commandExists("dnf")) {
      await runPrivileged("dnf", ["remove", "-y", "--", entry.path], {
        timeoutMs: 180_000,
      })
    } else {
      await runPrivileged("rpm", ["-e", "--", entry.path], {
        timeoutMs: 120_000,
      })
    }
  } else if (overview.backend === "pacman") {
    await runPrivileged("pacman", ["-Rns", "--noconfirm", "--", entry.path], {
      timeoutMs: 180_000,
    })
  } else if (overview.backend === "apk") {
    await runPrivileged("apk", ["del", entry.path], { timeoutMs: 120_000 })
  } else {
    throw new Error("当前系统不支持卸载软件包")
  }
  invalidateAppsCache()
  return { message: `已卸载软件包 ${entry.name}` }
}

export const revealApp = async (
  input: RevealAppBody
): Promise<{ message: string }> => {
  const entry = await findEntry(input.id)
  if (entry.kind !== "macos-app") {
    throw new Error("仅 macOS 应用支持在访达中显示")
  }
  const target = assertMacAppPath(entry.path)
  const message = await revealInFinder(target)
  return { message }
}

export const _testExports = {
  parseDpkgPackages,
  assertMacAppPath,
}
