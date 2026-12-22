import { execFile } from "node:child_process"
import { findCliBin } from "@server/common/cli"
import { resolveOsLabel } from "@server/server-config/service"
import type {
  InstallToolResult,
  ToolPackageManager,
  ToolStatusItem,
  ToolsOverview,
} from "@shared/api-contract"
import {
  findToolDefinition,
  TOOL_CATALOG,
  type ToolDefinition,
} from "./catalog"

const VERSION_TIMEOUT_MS = 2_500
const INSTALL_TIMEOUT_MS = 300_000
const OVERVIEW_CACHE_TTL_MS = 15_000
const PROBE_CONCURRENCY = 8

type InstallCommandSpec = {
  command: string
  args: string[]
  displayCommand: string
}

type CachedOverview = {
  value: ToolsOverview
  expiresAt: number
}

let cachedOverview: CachedOverview | null = null
const installingIds = new Set<string>()

export class ToolsServiceError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409 | 500
  ) {
    super(message)
    this.name = "ToolsServiceError"
  }
}

export const detectPackageManager = (
  platform: NodeJS.Platform = process.platform,
  finder: (cmd: string) => string | null = findCliBin
): ToolPackageManager => {
  if (platform === "darwin") {
    return finder("brew") ? "brew" : "none"
  }
  if (platform === "linux") {
    if (finder("apt-get")) return "apt"
    if (finder("dnf")) return "dnf"
    if (finder("pacman")) return "pacman"
    if (finder("apk")) return "apk"
  }
  return "none"
}

export const isRootUser = (): boolean =>
  typeof process.getuid === "function" && process.getuid() === 0

const checkPasswordlessSudo = async (): Promise<boolean> => {
  if (isRootUser()) return true
  const sudoBin = findCliBin("sudo")
  if (!sudoBin) return false
  return new Promise((resolve) => {
    execFile(sudoBin, ["-n", "true"], { timeout: 2_000 }, (error) =>
      resolve(!error)
    )
  })
}

export const buildInstallSpec = (
  tool: ToolDefinition,
  manager: ToolPackageManager,
  options?: { isRoot?: boolean; hasSudo?: boolean }
): InstallCommandSpec | null => {
  if (manager === "none") return null
  const pkg = tool.packages?.[manager]
  if (!pkg) return null

  if (manager === "brew") {
    const args = ["install", pkg]
    return {
      command: findCliBin("brew") ?? "brew",
      args,
      displayCommand: `brew ${args.join(" ")}`,
    }
  }

  const needsSudo = !(options?.isRoot ?? isRootUser())
  const base =
    manager === "apt"
      ? { bin: "apt-get", args: ["install", "-y", pkg] }
      : manager === "dnf"
        ? { bin: "dnf", args: ["install", "-y", pkg] }
        : manager === "pacman"
          ? { bin: "pacman", args: ["-S", "--noconfirm", pkg] }
          : { bin: "apk", args: ["add", pkg] }

  const resolvedBin = findCliBin(base.bin) ?? base.bin
  if (needsSudo) {
    const sudoBin = findCliBin("sudo") ?? "sudo"
    return {
      command: sudoBin,
      args: ["-n", resolvedBin, ...base.args],
      displayCommand: `sudo ${base.bin} ${base.args.join(" ")}`,
    }
  }
  return {
    command: resolvedBin,
    args: base.args,
    displayCommand: `${base.bin} ${base.args.join(" ")}`,
  }
}

export const extractVersionLine = (
  stdout: string,
  stderr: string
): string | null => {
  const combined = `${stdout}\n${stderr}`
  const lines = combined
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("Copyright"))
  const first = lines[0]
  if (!first) return null
  // lsof -v 第一行是标题，真正版本在后续 revision: 行
  if (/version information:?$/i.test(first)) {
    const revLine = lines.find((line) => /revision:/i.test(line))
    const revMatch = revLine ? /revision:\s*(\S+)/i.exec(revLine) : null
    if (revMatch?.[1]) return revMatch[1].slice(0, 48)
  }
  // 扫描前几行以兼容 eza 等第一行是简介、第二行才是版本号的工具
  for (const line of lines.slice(0, 6)) {
    // ffmpeg nightly 版本形如 N-122320-g38e89fe502-https://...
    const nightlyMatch = /version\s+(N-\d+-g[0-9a-f]+)/i.exec(line)
    if (nightlyMatch?.[1]) return nightlyMatch[1].slice(0, 48)
    // 截取常见版本号片段（支持 tmux 3.7a 等带字母后缀的版本）
    const verMatch =
      /\b(?:v|version\s+|ver\.?\s+)?(\d+\.\d+(?:\.\d+)?[a-z]?(?:[-+][\w.]+)?)\b/i.exec(
        line
      )
    if (verMatch?.[1]) {
      return verMatch[1].slice(0, 48)
    }
  }
  return first.slice(0, 48)
}

const probeVersion = (
  binPath: string,
  args: readonly string[] | null
): Promise<string | null> => {
  if (!args) return Promise.resolve(null)
  return new Promise((resolve) => {
    execFile(
      binPath,
      [...args],
      {
        timeout: VERSION_TIMEOUT_MS,
        maxBuffer: 256 * 1024,
        env: { ...process.env, LANG: "C.UTF-8", LC_ALL: "C.UTF-8" },
      },
      (error, stdout, stderr) => {
        const parsed = extractVersionLine(stdout ?? "", stderr ?? "")
        if (parsed) {
          resolve(parsed)
          return
        }
        resolve(error ? null : null)
      }
    )
  })
}

const findToolPath = (
  tool: ToolDefinition,
  finder: (cmd: string) => string | null = findCliBin
): string | null => {
  const direct = finder(tool.bin)
  if (direct) return direct
  for (const alt of tool.altBins ?? []) {
    const found = finder(alt)
    if (found) return found
  }
  return null
}

const mapWithConcurrency = async <T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> => {
  const results = new Array<R>(items.length)
  let nextIndex = 0
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (nextIndex < items.length) {
        const index = nextIndex
        nextIndex += 1
        const item = items[index]
        if (item !== undefined) {
          results[index] = await fn(item)
        }
      }
    }
  )
  await Promise.all(workers)
  return results
}

const probeOneTool = async (
  tool: ToolDefinition,
  platform: NodeJS.Platform,
  manager: ToolPackageManager,
  hasSudo: boolean
): Promise<ToolStatusItem> => {
  const applicable =
    !tool.platforms || tool.platforms.includes(platform as "darwin" | "linux")
  const spec = applicable
    ? buildInstallSpec(tool, manager, {
        isRoot: isRootUser(),
        hasSudo,
      })
    : null
  const binPath = applicable ? findToolPath(tool) : null
  const version = binPath ? await probeVersion(binPath, tool.versionArgs) : null

  const needsSudoForInstall = manager !== "brew" && manager !== "none"
  const canAutoInstall =
    applicable && !binPath && spec !== null && (!needsSudoForInstall || hasSudo)

  let installNote: string | null = tool.installNote ?? null
  if (applicable && !binPath && !canAutoInstall) {
    if (manager === "none") {
      installNote = installNote ?? "未检测到可用包管理器，请手动安装"
    } else if (spec && needsSudoForInstall && !hasSudo) {
      installNote = `需要免密 sudo 权限执行：${spec.displayCommand}`
    } else if (!spec && !installNote) {
      installNote = `当前包管理器（${manager}）暂无对应包名，请手动安装`
    }
  }

  return {
    id: tool.id,
    name: tool.name,
    bin: tool.bin,
    category: tool.category,
    description: tool.description,
    usedByProject: tool.usedByProject,
    usedBy: [...tool.usedBy],
    platforms: tool.platforms ? [...tool.platforms] : null,
    applicable,
    installed: binPath !== null,
    path: binPath,
    version,
    installable: canAutoInstall,
    installManager: spec ? manager : "none",
    installCommand: spec?.displayCommand ?? null,
    installNote,
  }
}

export const clearToolsCache = (): void => {
  cachedOverview = null
}

export const collectToolsOverview = async (options?: {
  refresh?: boolean
}): Promise<ToolsOverview> => {
  if (
    !options?.refresh &&
    cachedOverview &&
    Date.now() < cachedOverview.expiresAt
  ) {
    return cachedOverview.value
  }

  const platform = process.platform
  const manager = detectPackageManager(platform)
  const hasSudo =
    manager === "brew" || manager === "none"
      ? true
      : await checkPasswordlessSudo()

  const tools = await mapWithConcurrency(
    TOOL_CATALOG,
    PROBE_CONCURRENCY,
    (tool) => probeOneTool(tool, platform, manager, hasSudo)
  )

  let installed = 0
  let missing = 0
  let notApplicable = 0
  let projectTotal = 0
  let projectInstalled = 0
  let projectMissing = 0

  for (const item of tools) {
    if (!item.applicable) {
      notApplicable += 1
      continue
    }
    if (item.installed) {
      installed += 1
    } else {
      missing += 1
    }
    if (item.usedByProject) {
      projectTotal += 1
      if (item.installed) {
        projectInstalled += 1
      } else {
        projectMissing += 1
      }
    }
  }

  const overview: ToolsOverview = {
    platform,
    osLabel: resolveOsLabel(platform),
    sampledAt: Date.now(),
    packageManager: manager,
    hasSudo: manager === "brew" || manager === "none" ? false : hasSudo,
    summary: {
      total: tools.length - notApplicable,
      installed,
      missing,
      notApplicable,
      projectTotal,
      projectInstalled,
      projectMissing,
    },
    tools,
  }

  cachedOverview = {
    value: overview,
    expiresAt: Date.now() + OVERVIEW_CACHE_TTL_MS,
  }
  return overview
}

const tailText = (text: string, maxChars = 4_000): string => {
  const trimmed = text.trim()
  if (trimmed.length <= maxChars) return trimmed
  return `…\n${trimmed.slice(trimmed.length - maxChars)}`
}

const runInstallCommand = (
  spec: InstallCommandSpec
): Promise<{ stdout: string; stderr: string }> =>
  new Promise((resolve, reject) => {
    execFile(
      spec.command,
      spec.args,
      {
        timeout: INSTALL_TIMEOUT_MS,
        maxBuffer: 16 * 1024 * 1024,
        env: {
          ...process.env,
          LANG: "C.UTF-8",
          LC_ALL: "C.UTF-8",
          HOMEBREW_NO_AUTO_UPDATE: "1",
          HOMEBREW_NO_INSTALL_CLEANUP: "1",
          DEBIAN_FRONTEND: "noninteractive",
        },
      },
      (error, stdout, stderr) => {
        if (error) {
          const detail = tailText(stderr || stdout || error.message, 800)
          reject(new Error(`执行 ${spec.displayCommand} 失败：${detail}`))
          return
        }
        resolve({ stdout, stderr })
      }
    )
  })

export const installToolById = async (
  id: string
): Promise<InstallToolResult> => {
  const tool = findToolDefinition(id)
  if (!tool) {
    throw new ToolsServiceError(`未知的工具标识：${id}`, 404)
  }

  const platform = process.platform
  if (
    tool.platforms &&
    !tool.platforms.includes(platform as "darwin" | "linux")
  ) {
    throw new ToolsServiceError(
      `${tool.name} 不适用于当前操作系统（${platform}）`,
      400
    )
  }

  const existingPath = findToolPath(tool)
  if (existingPath) {
    const version = await probeVersion(existingPath, tool.versionArgs)
    clearToolsCache()
    return {
      id: tool.id,
      name: tool.name,
      installed: true,
      path: existingPath,
      version,
      command: "",
      output: "",
      message: `${tool.name} 已安装（${existingPath}）`,
    }
  }

  if (installingIds.has(tool.id)) {
    throw new ToolsServiceError(`${tool.name} 正在安装中，请勿重复提交`, 409)
  }

  const manager = detectPackageManager(platform)
  if (manager === "none") {
    throw new ToolsServiceError(
      "当前主机未检测到可用的包管理器（brew / apt / dnf / pacman / apk）",
      400
    )
  }

  const hasSudo = manager === "brew" ? true : await checkPasswordlessSudo()
  const spec = buildInstallSpec(tool, manager, {
    isRoot: isRootUser(),
    hasSudo,
  })
  if (!spec) {
    throw new ToolsServiceError(
      tool.installNote ?? `${tool.name} 暂不支持通过 ${manager} 自动安装`,
      400
    )
  }
  if (manager !== "brew" && !hasSudo) {
    throw new ToolsServiceError(
      `需要免密 sudo 权限才能安装，请在终端手动执行：${spec.displayCommand}`,
      400
    )
  }

  installingIds.add(tool.id)
  try {
    const { stdout, stderr } = await runInstallCommand(spec)
    clearToolsCache()
    const installedPath = findToolPath(tool)
    const version = installedPath
      ? await probeVersion(installedPath, tool.versionArgs)
      : null
    const output = tailText([stdout, stderr].filter(Boolean).join("\n"))
    return {
      id: tool.id,
      name: tool.name,
      installed: installedPath !== null,
      path: installedPath,
      version,
      command: spec.displayCommand,
      output,
      message: installedPath
        ? `已安装 ${tool.name}${version ? `（${version}）` : ""}`
        : `安装命令已执行，但未检测到 ${tool.bin} 可执行文件`,
    }
  } catch (error) {
    throw new ToolsServiceError(
      error instanceof Error ? error.message : String(error),
      500
    )
  } finally {
    installingIds.delete(tool.id)
  }
}
