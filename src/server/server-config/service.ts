import { spawnSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { findCliBin } from "@server/common/cli"
import { logduck } from "@server/common/logduck/client"
import {
  CADDY_ADMIN_URL,
  CADDY_BINARY,
  CADDY_CONFIG_FILE,
  CADDY_LAUNCHD_LABEL,
  env,
  FILE_ROOT,
  PI_AGENT_DIR,
} from "@server/env"
import type {
  FeatureCapability,
  ServerConfigResponse,
  ServerConfigSettings,
} from "@shared/api-contract"
import {
  ALWAYS_ENABLED_FEATURES,
  FEATURE_KEYS,
  FEATURE_LABELS,
  type FeatureKey,
} from "@shared/features"
import { getServerConfigStore, type ServerConfigStore } from "./store"

/** 在常见固定目录与 PATH 中查找可执行文件，找不到返回 null。 */
export const findExecutable = (
  candidates: readonly string[],
  commandName?: string
): string | null => findCliBin(commandName ?? "", { candidates })

export const resolveOsLabel = (
  platform: NodeJS.Platform = process.platform
): string => {
  if (platform === "linux") {
    try {
      const content = readFileSync("/etc/os-release", "utf8")
      const pretty = /^PRETTY_NAME=(?:"([^"]+)"|(\S+))/m.exec(content)
      if (pretty) return pretty[1] ?? pretty[2] ?? "Linux"
    } catch {
      // 读不到 os-release 时回退通用名称
      logduck.warn("读取 /etc/os-release 失败，回退通用系统名称", {
        tag: "fallback",
      })
    }
    return `Linux (${os.release()})`
  }
  if (platform === "darwin") return "macOS"
  return platform
}

/** 从 mihomo/clash 命令行参数中解析 -d（数据目录）或 -f（配置文件所在目录）。 */
export const parseMihomoArgsForDir = (args: readonly string[]): string => {
  for (let i = 0; i < args.length; i += 1) {
    const arg = (args[i] ?? "").trim()
    if (arg === "-d" && i + 1 < args.length) {
      return (args[i + 1] ?? "").trim()
    }
    if (arg.startsWith("-d=")) return arg.slice(3).trim()
    if (arg.startsWith("-d") && arg.length > 2) return arg.slice(2).trim()
    if (arg === "-f" && i + 1 < args.length) {
      return path.dirname((args[i + 1] ?? "").trim())
    }
    if (arg.startsWith("-f=")) {
      return path.dirname(arg.slice(3).trim())
    }
    if (arg.startsWith("-f") && arg.length > 2) {
      return path.dirname(arg.slice(2).trim())
    }
  }
  return ""
}

const MIHOMO_BIN_NAMES = new Set(["mihomo", "clash", "clash-meta"])

/**
 * Linux 下探测正在运行的 mihomo/clash 进程实际使用的数据目录。
 * 先扫 /proc/<pid>/cmdline（不依赖外部命令），再回退 pgrep -fa。
 */
export const detectRunningMihomoDir = (
  platform: NodeJS.Platform = process.platform
): string => {
  if (platform !== "linux") return ""
  try {
    for (const entry of readdirSync("/proc")) {
      if (!/^\d+$/.test(entry)) continue
      let raw = ""
      try {
        raw = readFileSync(`/proc/${entry}/cmdline`, "utf8")
      } catch {
        continue
      }
      if (raw === "") continue
      const parts = raw.split("\u0000")
      if (parts.length === 0) continue
      const binName = path.basename((parts[0] ?? "").trim())
      if (!MIHOMO_BIN_NAMES.has(binName)) continue
      const dir = parseMihomoArgsForDir(parts.slice(1))
      if (dir !== "") return path.resolve(dir)
    }
  } catch {
    // /proc 不可读时继续尝试 pgrep
  }
  const result = spawnSync("pgrep", ["-fa", "mihomo"], {
    encoding: "utf8",
    timeout: 3000,
  })
  if (result.status === 0 && result.stdout) {
    for (const line of result.stdout.split("\n")) {
      const fields = line.trim().split(/\s+/).filter(Boolean)
      if (fields.length < 2) continue
      const binName = path.basename(fields[1] ?? "")
      if (!MIHOMO_BIN_NAMES.has(binName)) continue
      const dir = parseMihomoArgsForDir(fields.slice(2))
      if (dir !== "") return path.resolve(dir)
    }
  }
  return ""
}

export const detectDefaultFlClashDataDir = (
  platform: NodeJS.Platform = process.platform,
  home: string = os.homedir()
): string => {
  if (process.env.FLCLASH_DATA_DIR?.trim()) {
    return path.resolve(process.env.FLCLASH_DATA_DIR.trim())
  }
  if (platform === "darwin") {
    const macDir = path.join(
      home,
      "Library",
      "Application Support",
      "com.follow.clash"
    )
    return existsSync(macDir) ? macDir : ""
  }
  const runningDir = detectRunningMihomoDir(platform)
  if (runningDir !== "") return runningDir
  const candidates = [
    path.join(home, ".config", "mihomo"),
    "/etc/mihomo",
    path.join(home, ".config", "flclash"),
    path.join(home, ".config", "clash"),
  ]
  for (const dir of candidates) {
    if (existsSync(path.join(dir, "config.yaml"))) return dir
  }
  for (const dir of candidates) {
    if (existsSync(dir)) return dir
  }
  return ""
}

export const resolveEffectiveFlClashSettings = (
  config: ServerConfigSettings = getServerConfigStore().getConfig()
) => {
  const dataDir = config.flclash.dataDir.trim()
    ? path.resolve(config.flclash.dataDir.trim())
    : detectDefaultFlClashDataDir()
  return {
    dataDir,
    controllerUrl:
      config.flclash.controllerUrl.trim() ||
      (env.FLCLASH_CONTROLLER_URL ?? "").trim(),
    secret: config.flclash.secret.trim() || (env.FLCLASH_SECRET ?? "").trim(),
  }
}

export const resolveEffectiveCaddySettings = (
  config: ServerConfigSettings = getServerConfigStore().getConfig()
) => {
  const home = os.homedir()
  const detectedBin = findExecutable(
    [
      "/usr/bin/caddy",
      "/usr/local/bin/caddy",
      "/opt/homebrew/bin/caddy",
      path.join(home, "bin", "caddy"),
    ],
    "caddy"
  )
  const detectedConfig = existsSync(CADDY_CONFIG_FILE)
    ? CADDY_CONFIG_FILE
    : existsSync("/etc/caddy/Caddyfile")
      ? "/etc/caddy/Caddyfile"
      : CADDY_CONFIG_FILE
  return {
    configFile: config.caddy.configFile.trim()
      ? path.resolve(config.caddy.configFile.trim())
      : detectedConfig,
    binaryPath: config.caddy.binaryPath.trim()
      ? path.resolve(config.caddy.binaryPath.trim())
      : (detectedBin ?? CADDY_BINARY),
    adminUrl: config.caddy.adminUrl.trim() || CADDY_ADMIN_URL,
    serviceName:
      config.caddy.serviceName.trim() ||
      (process.platform === "darwin" ? CADDY_LAUNCHD_LABEL : "caddy"),
  }
}

export const resolveEffectiveFrpSettings = (
  config: ServerConfigSettings = getServerConfigStore().getConfig()
) => {
  const detectedBin = findExecutable(
    ["/opt/homebrew/bin/frpc", "/usr/local/bin/frpc", "/usr/bin/frpc"],
    "frpc"
  )
  const detectedConfig = existsSync("/etc/frp/frpc.toml")
    ? "/etc/frp/frpc.toml"
    : existsSync(path.join(os.homedir(), ".config/frp/frpc.toml"))
      ? path.join(os.homedir(), ".config/frp/frpc.toml")
      : ""
  return {
    serviceName:
      config.frp.serviceName.trim() ||
      (process.platform === "darwin" ? "" : "frpc"),
    binaryPath: config.frp.binaryPath.trim() || detectedBin || "",
    configPath: config.frp.configPath.trim() || detectedConfig,
  }
}

const isWithinDir = (root: string, candidate: string): boolean => {
  const rel = path.relative(root, candidate)
  return !rel.startsWith("..") && !path.isAbsolute(rel)
}

export const resolveEffectiveFilesSettings = (
  config: ServerConfigSettings = getServerConfigStore().getConfig()
) => {
  const rootPath = config.files.rootPath.trim()
    ? path.resolve(config.files.rootPath.trim())
    : FILE_ROOT
  const configuredDefault = config.files.defaultPath.trim()
    ? path.resolve(config.files.defaultPath.trim())
    : ""
  const homeDir = os.homedir()
  const defaultPath =
    configuredDefault ||
    (homeDir && isWithinDir(rootPath, homeDir) ? homeDir : "")
  return { rootPath, defaultPath }
}

export const resolveEffectivePiAgentDir = (
  config: ServerConfigSettings = getServerConfigStore().getConfig()
): string =>
  config.pi.agentDir.trim()
    ? path.resolve(config.pi.agentDir.trim())
    : PI_AGENT_DIR

type ProbeResult = {
  available: boolean
  reason: string | null
  explicitEnabled?: boolean | null
}

const probeFeature = (
  key: FeatureKey,
  config: ServerConfigSettings,
  platform: NodeJS.Platform
): ProbeResult => {
  switch (key) {
    case "permissions":
      return platform === "darwin"
        ? { available: true, reason: null }
        : {
            available: false,
            reason: "仅支持 macOS（依赖系统 TCC 权限数据库）",
          }
    case "certificates":
      return platform === "darwin"
        ? { available: true, reason: null }
        : {
            available: false,
            reason: "仅支持 macOS（依赖系统钥匙串）",
          }
    case "traffic":
      return platform === "darwin"
        ? { available: true, reason: null }
        : {
            available: false,
            reason: "Linux 暂不支持进程级流量采样（可在概览查看网卡实时速率）",
          }
    case "pi-daemon":
      return platform === "darwin"
        ? { available: true, reason: null }
        : {
            available: false,
            reason: "仅支持 macOS（通过 launchd 管理 pi-daemon 服务）",
          }
    case "docker": {
      const dockerBin = findExecutable(
        [
          "/usr/local/bin/docker",
          "/opt/homebrew/bin/docker",
          "/usr/bin/docker",
        ],
        "docker"
      )
      return dockerBin
        ? { available: true, reason: null }
        : { available: false, reason: "当前主机未检测到 docker 命令" }
    }
    case "android": {
      const adbBin = findExecutable(
        [path.join(os.homedir(), "Library/Android/sdk/platform-tools/adb")],
        "adb"
      )
      const scrcpyBin = findExecutable(
        [path.join(os.homedir(), ".local/bin/scrcpy")],
        "scrcpy"
      )
      const emulatorBin = findExecutable(
        [path.join(os.homedir(), "Library/Android/sdk/emulator/emulator")],
        "emulator"
      )
      const limaBin = findExecutable(
        ["/usr/local/bin/limactl", "/opt/homebrew/bin/limactl"],
        "limactl"
      )
      return adbBin || scrcpyBin || emulatorBin || limaBin
        ? { available: true, reason: null }
        : {
            available: false,
            reason: "当前主机未检测到 adb、scrcpy、Android Emulator 或 Lima",
          }
    }
    case "ios": {
      const sshBin = findExecutable(["/usr/bin/ssh"], "ssh")
      return sshBin
        ? { available: true, reason: null }
        : { available: false, reason: "当前主机未检测到 ssh 命令" }
    }
    case "hackintosh":
      return platform === "darwin"
        ? { available: true, reason: null }
        : { available: false, reason: "仅支持 macOS 主机" }
    case "flclash": {
      const effective = resolveEffectiveFlClashSettings(config)
      const hasConfig = Boolean(
        effective.dataDir &&
          existsSync(path.join(effective.dataDir, "config.yaml"))
      )
      const available = Boolean(effective.controllerUrl || hasConfig)
      return {
        available,
        explicitEnabled: config.flclash.enabled,
        reason: available
          ? null
          : effective.dataDir
            ? `未检测到代理配置文件（${path.join(effective.dataDir, "config.yaml")}）或控制器地址`
            : "未检测到代理配置目录或控制器地址",
      }
    }
    case "frp": {
      const effective = resolveEffectiveFrpSettings(config)
      const macPlist = effective.serviceName
        ? path.join(
            os.homedir(),
            "Library/LaunchAgents",
            `${effective.serviceName}.plist`
          )
        : ""
      const hasMacPlist = Boolean(
        macPlist && platform === "darwin" && existsSync(macPlist)
      )
      const hasConfigFile = Boolean(
        effective.configPath && existsSync(effective.configPath)
      )
      const available = hasMacPlist || hasConfigFile
      return {
        available,
        explicitEnabled: config.frp.enabled,
        reason: available ? null : "未检测到 frpc 服务配置或配置文件",
      }
    }
    case "caddy": {
      const effective = resolveEffectiveCaddySettings(config)
      const available =
        existsSync(effective.configFile) || existsSync(effective.binaryPath)
      return {
        available,
        explicitEnabled: config.caddy.enabled,
        reason: available ? null : "未检测到 Caddy 可执行文件或 Caddyfile",
      }
    }
    case "urlcap": {
      const available =
        platform === "linux" &&
        existsSync(path.join(os.homedir(), "urlcap", "config.json"))
      return {
        available,
        reason: available ? null : "仅在已部署 urlcap 的 Linux 主机上可用",
      }
    }
    case "soda-export":
    case "douyin-export":
    case "ego-lite":
    case "chat-export": {
      const available = platform === "darwin"
      return {
        available,
        reason: available ? null : "仅在 macOS 主机上可用",
      }
    }
    default:
      return { available: true, reason: null }
  }
}

export const buildServerCapabilities = (
  config: ServerConfigSettings,
  platform: NodeJS.Platform = process.platform
): FeatureCapability[] => {
  const alwaysEnabled = new Set<FeatureKey>(ALWAYS_ENABLED_FEATURES)
  const disabledSet = new Set<FeatureKey>(config.disabledFeatures)

  return FEATURE_KEYS.map((key) => {
    const probed = probeFeature(key, config, platform)
    if (alwaysEnabled.has(key)) {
      return {
        key,
        label: FEATURE_LABELS[key],
        available: true,
        enabled: true,
        reason: null,
      }
    }
    if (disabledSet.has(key) || probed.explicitEnabled === false) {
      return {
        key,
        label: FEATURE_LABELS[key],
        available: probed.available,
        enabled: false,
        reason: "已在当前主机配置中关闭",
      }
    }
    // 仅当平台本身可支持该能力时，允许用户显式开启可配置服务页以便检查/调整配置
    const platformSupports =
      platform === "darwin" || (key !== "permissions" && key !== "traffic")
    if (probed.explicitEnabled === true && platformSupports) {
      return {
        key,
        label: FEATURE_LABELS[key],
        available: probed.available,
        enabled: true,
        reason: probed.reason,
      }
    }
    return {
      key,
      label: FEATURE_LABELS[key],
      available: probed.available,
      enabled: probed.available,
      reason: probed.reason,
    }
  })
}

export const buildServerConfigResponse = (
  store: ServerConfigStore = getServerConfigStore(),
  platform: NodeJS.Platform = process.platform
): ServerConfigResponse => {
  const config = store.getConfig()
  return {
    platform,
    osLabel: resolveOsLabel(platform),
    hostname: os.hostname(),
    homeDir: os.homedir(),
    features: buildServerCapabilities(config, platform),
    config,
  }
}
