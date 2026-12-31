import fs from "node:fs"
import { isIP } from "node:net"
import os from "node:os"
import { logduck } from "@server/common/logduck/client"
import { PublicOperationError } from "@server/common/public-error"
import {
  CommandError,
  commandExists,
  execText,
  tryExecText,
} from "@server/common/system-exec"
import type {
  ActionResponse,
  Fail2banStatus,
  Hysteria2Status,
  JournaldSummary,
  NetworkTuning,
  NftablesSummary,
  SshHardening,
  WireguardInterface,
  WireguardOverview,
  WireguardPingResult,
  XrayStatus,
} from "@shared/api-contract"
import {
  parseFail2banJailList,
  parseFail2banJailStatus,
  parseHysteria2ConfigSummary,
  parseJournaldConfig,
  parseJournaldUsage,
  parsePingSummary,
  parseSshdEffective,
  parseTcpSnmpStats,
  parseTcpTimeouts,
  parseWgConfigText,
  parseWgDump,
  parseXrayConfigSummary,
  parseXrayLogSummary,
} from "./parsers"

const IFACE_PATTERN = /^wg[0-9]{1,2}$/
const JAIL_PATTERN = /^[A-Za-z0-9_-]{1,32}$/

/** 只读场景仅使用免密 sudo -n，绝不触发交互弹窗。 */
const tryReadPrivileged = async (
  command: string,
  args: string[]
): Promise<string | null> => {
  if (process.platform !== "linux") return null
  if (typeof process.getuid === "function" && process.getuid() === 0) {
    return tryExecText(command, args, { timeoutMs: 6_000 })
  }
  return tryExecText("sudo", ["-n", command, ...args], { timeoutMs: 6_000 })
}

const runRootAction = async (
  command: string,
  args: string[]
): Promise<string> => {
  if (process.platform !== "linux") {
    throw new PublicOperationError(400, "此操作仅支持 Linux 主机")
  }
  try {
    if (typeof process.getuid === "function" && process.getuid() === 0) {
      return await execText(command, args, { timeoutMs: 20_000 })
    }
    return await execText("sudo", ["-n", command, ...args], {
      timeoutMs: 20_000,
    })
  } catch (error) {
    if (
      error instanceof CommandError &&
      /password|terminal/i.test(error.stderr)
    ) {
      throw new PublicOperationError(
        403,
        "当前主机运行用户未配置免密 sudo，无法执行该管理操作"
      )
    }
    throw error
  }
}

const getSystemdState = async (unit: string): Promise<string> => {
  if (process.platform !== "linux" || !commandExists("systemctl")) {
    return "unknown"
  }
  try {
    const out = await execText("systemctl", ["is-active", unit], {
      timeoutMs: 4_000,
    })
    return out.trim() || "unknown"
  } catch (error) {
    if (error instanceof CommandError && error.stdout.trim()) {
      return error.stdout.trim()
    }
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(`读取 systemd 服务状态失败（${unit}）：${detail}`, {
      tag: "wireguard",
    })
    return "unknown"
  }
}

const readIpForward = (): boolean | null => {
  if (process.platform !== "linux") return null
  try {
    const val = fs.readFileSync("/proc/sys/net/ipv4/ip_forward", "utf8").trim()
    return val === "1"
  } catch {
    return null
  }
}

const collectWireguardInterfaces = async (
  warnings: string[]
): Promise<{
  installed: boolean
  sudoReadAvailable: boolean
  interfaces: WireguardInterface[]
}> => {
  const installed = process.platform === "linux" && commandExists("wg")
  if (!installed) {
    return { installed: false, sudoReadAvailable: false, interfaces: [] }
  }

  const dumpRaw = await tryReadPrivileged("wg", ["show", "all", "dump"])
  if (dumpRaw === null) {
    warnings.push(
      "未能读取 WireGuard 实时状态（当前用户可能未配置免密 sudo，仍展示 systemd 服务状态）"
    )
    const fallbackInterfaces: WireguardInterface[] = []
    for (const candidate of ["wg0", "wg1"]) {
      const state = await getSystemdState(`wg-quick@${candidate}.service`)
      if (state === "active" || state === "failed") {
        fallbackInterfaces.push({
          name: candidate,
          serviceState: state,
          address: null,
          listenPort: null,
          publicKey: null,
          peers: [],
        })
      }
    }
    return {
      installed: true,
      sudoReadAvailable: false,
      interfaces: fallbackInterfaces,
    }
  }

  const parsedDump = parseWgDump(dumpRaw)
  const interfaces: WireguardInterface[] = []

  for (const item of parsedDump) {
    if (!IFACE_PATTERN.test(item.name)) continue
    const [serviceState, confRaw] = await Promise.all([
      getSystemdState(`wg-quick@${item.name}.service`),
      tryReadPrivileged("cat", [`/etc/wireguard/${item.name}.conf`]),
    ])
    const parsedConf = confRaw ? parseWgConfigText(confRaw) : null
    interfaces.push({
      name: item.name,
      serviceState,
      address: parsedConf?.address ?? null,
      listenPort: item.listenPort ?? parsedConf?.listenPort ?? null,
      publicKey: item.publicKey,
      peers: item.peers.map((peer) => ({
        ...peer,
        label: parsedConf?.peerLabels[peer.publicKey] ?? null,
        allowedIps:
          peer.allowedIps.length > 0
            ? peer.allowedIps
            : (parsedConf?.peerAllowedIps[peer.publicKey] ?? []),
      })),
    })
  }

  return { installed: true, sudoReadAvailable: true, interfaces }
}

const collectXray = async (warnings: string[]): Promise<XrayStatus> => {
  if (process.platform !== "linux") {
    return {
      installed: false,
      serviceState: "not_installed",
      version: null,
      inbounds: [],
    }
  }
  const hasBinary = fs.existsSync("/usr/local/bin/xray")
  if (!hasBinary && !commandExists("xray")) {
    return {
      installed: false,
      serviceState: "not_installed",
      version: null,
      inbounds: [],
    }
  }
  const xrayBin = hasBinary ? "/usr/local/bin/xray" : "xray"
  const [serviceState, versionOut, configRaw] = await Promise.all([
    getSystemdState("xray.service"),
    tryExecText(xrayBin, ["version"], { timeoutMs: 4_000 }),
    tryReadPrivileged("cat", ["/usr/local/etc/xray/config.json"]),
  ])
  const versionLine = versionOut?.split(/\r?\n/)[0]?.trim() ?? null
  let logSummary: { accessLog: string | null; logLevel: string | null } = {
    accessLog: null,
    logLevel: null,
  }
  let inbounds: XrayStatus["inbounds"] = []
  if (configRaw) {
    try {
      logSummary = parseXrayLogSummary(configRaw)
      inbounds = parseXrayConfigSummary(configRaw)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      warnings.push(`解析 Xray 配置失败：${detail}`)
      logduck.warn(`解析 Xray 配置失败：${detail}`, { tag: "wireguard" })
    }
  }
  return {
    installed: true,
    serviceState,
    version: versionLine,
    inbounds,
    accessLog: logSummary.accessLog,
    logLevel: logSummary.logLevel,
  }
}

const emptyHysteria2 = (): Hysteria2Status => ({
  installed: false,
  serviceState: "not_installed",
  version: null,
  listen: null,
  tlsCertPath: null,
  tlsFingerprint: null,
  bandwidthUp: null,
  bandwidthDown: null,
  ignoreClientBandwidth: null,
  masqueradeUrl: null,
  quicInitStreamReceiveWindow: null,
  quicMaxStreamReceiveWindow: null,
  quicInitConnReceiveWindow: null,
  quicMaxConnReceiveWindow: null,
})

const collectHysteria2 = async (
  warnings: string[]
): Promise<Hysteria2Status> => {
  if (process.platform !== "linux") return emptyHysteria2()
  const hasBinary = fs.existsSync("/usr/local/bin/hysteria")
  if (!hasBinary && !commandExists("hysteria")) return emptyHysteria2()
  const bin = hasBinary ? "/usr/local/bin/hysteria" : "hysteria"
  const [serviceState, versionOut, configRaw] = await Promise.all([
    getSystemdState("hysteria-server.service"),
    tryExecText(bin, ["version"], { timeoutMs: 4_000 }),
    tryReadPrivileged("cat", ["/etc/hysteria/config.yaml"]),
  ])
  const versionMatch = versionOut?.match(/Version:\s*(\S+)/i)
  const version = versionMatch?.[1] ?? null
  let parsed: ReturnType<typeof parseHysteria2ConfigSummary> | null = null
  if (configRaw) {
    try {
      parsed = parseHysteria2ConfigSummary(configRaw)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      warnings.push(`解析 Hysteria2 配置失败：${detail}`)
      logduck.warn(`解析 Hysteria2 配置失败：${detail}`, { tag: "wireguard" })
    }
  }
  let tlsFingerprint: string | null = null
  const certPath = parsed?.tlsCertPath ?? null
  if (certPath && fs.existsSync(certPath) && commandExists("openssl")) {
    const fpOut = await tryExecText(
      "openssl",
      ["x509", "-noout", "-fingerprint", "-sha256", "-in", certPath],
      { timeoutMs: 4_000 }
    )
    const fpMatch = fpOut?.match(/Fingerprint=([0-9A-Fa-f:]+)/)
    tlsFingerprint = fpMatch?.[1]?.toUpperCase() ?? null
  }
  return {
    installed: true,
    serviceState,
    version,
    listen: parsed?.listen ?? null,
    tlsCertPath: parsed?.tlsCertPath ?? null,
    tlsFingerprint,
    bandwidthUp: parsed?.bandwidthUp ?? null,
    bandwidthDown: parsed?.bandwidthDown ?? null,
    ignoreClientBandwidth: parsed?.ignoreClientBandwidth ?? null,
    masqueradeUrl: parsed?.masqueradeUrl ?? null,
    quicInitStreamReceiveWindow: parsed?.quicInitStreamReceiveWindow ?? null,
    quicMaxStreamReceiveWindow: parsed?.quicMaxStreamReceiveWindow ?? null,
    quicInitConnReceiveWindow: parsed?.quicInitConnReceiveWindow ?? null,
    quicMaxConnReceiveWindow: parsed?.quicMaxConnReceiveWindow ?? null,
  }
}

const readProcFile = (filePath: string): string | null => {
  try {
    return fs.readFileSync(filePath, "utf8").trim()
  } catch {
    return null
  }
}

const readProcInt = (filePath: string): number | null => {
  const raw = readProcFile(filePath)
  if (!raw) return null
  const n = Number.parseInt(raw, 10)
  return Number.isFinite(n) && n >= 0 ? n : null
}

const readProcLastInt = (filePath: string): number | null => {
  const raw = readProcFile(filePath)
  if (!raw) return null
  const parts = raw.split(/\s+/)
  const last = parts[parts.length - 1]
  if (!last) return null
  const n = Number.parseInt(last, 10)
  return Number.isFinite(n) && n >= 0 ? n : null
}

const collectNetworkTuning = (): NetworkTuning | undefined => {
  if (process.platform !== "linux") return undefined
  const slowStartRaw = readProcInt(
    "/proc/sys/net/ipv4/tcp_slow_start_after_idle"
  )
  const snmpRaw = readProcFile("/proc/net/snmp")
  const netstatRaw = readProcFile("/proc/net/netstat")
  const snmp = snmpRaw
    ? parseTcpSnmpStats(snmpRaw)
    : { tcpOutSegs: null, tcpRetransSegs: null, tcpRetransPercent: null }
  return {
    congestionControl: readProcFile(
      "/proc/sys/net/ipv4/tcp_congestion_control"
    ),
    defaultQdisc: readProcFile("/proc/sys/net/core/default_qdisc"),
    rmemMax: readProcInt("/proc/sys/net/core/rmem_max"),
    wmemMax: readProcInt("/proc/sys/net/core/wmem_max"),
    tcpRmemMax: readProcLastInt("/proc/sys/net/ipv4/tcp_rmem"),
    tcpWmemMax: readProcLastInt("/proc/sys/net/ipv4/tcp_wmem"),
    tcpSlowStartAfterIdle: slowStartRaw === null ? null : slowStartRaw === 1,
    tcpMtuProbing: readProcInt("/proc/sys/net/ipv4/tcp_mtu_probing"),
    tcpFastopen: readProcInt("/proc/sys/net/ipv4/tcp_fastopen"),
    netdevMaxBacklog: readProcInt("/proc/sys/net/core/netdev_max_backlog"),
    tcpOutSegs: snmp.tcpOutSegs,
    tcpRetransSegs: snmp.tcpRetransSegs,
    tcpRetransPercent: snmp.tcpRetransPercent,
    tcpTimeouts: netstatRaw ? parseTcpTimeouts(netstatRaw) : null,
  }
}

const collectJournald = async (
  warnings: string[]
): Promise<JournaldSummary | undefined> => {
  if (process.platform !== "linux" || !commandExists("journalctl")) {
    return undefined
  }
  // 普通用户只能统计到自己的 user journal，需优先用免密 sudo 读取系统级占用
  const usageOut =
    (await tryReadPrivileged("journalctl", ["--disk-usage"])) ??
    (await tryExecText("journalctl", ["--disk-usage"], { timeoutMs: 4_000 }))
  const usage = usageOut
    ? parseJournaldUsage(usageOut)
    : { diskUsageText: null, diskUsageBytes: null }

  const confTexts: string[] = []
  const mainConf = readProcFile("/etc/systemd/journald.conf")
  if (mainConf) confTexts.push(mainConf)
  try {
    const dropDir = "/etc/systemd/journald.conf.d"
    if (fs.existsSync(dropDir)) {
      const files = fs
        .readdirSync(dropDir)
        .filter((name) => name.endsWith(".conf"))
        .sort()
      for (const name of files) {
        const text = readProcFile(`${dropDir}/${name}`)
        if (text) confTexts.push(text)
      }
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    warnings.push(`读取 journald 扩展配置目录失败：${detail}`)
    logduck.warn(`读取 journald 扩展配置目录失败：${detail}`, {
      tag: "wireguard",
    })
  }
  const limits = parseJournaldConfig(confTexts)
  return {
    available: true,
    diskUsageText: usage.diskUsageText,
    diskUsageBytes: usage.diskUsageBytes,
    systemMaxUse: limits.systemMaxUse,
    runtimeMaxUse: limits.runtimeMaxUse,
    maxRetentionSec: limits.maxRetentionSec,
  }
}

const collectFail2ban = async (
  sudoReadAvailable: boolean
): Promise<Fail2banStatus> => {
  if (process.platform !== "linux" || !commandExists("fail2ban-client")) {
    return { installed: false, serviceState: "not_installed", jails: [] }
  }
  const serviceState = await getSystemdState("fail2ban.service")
  if (serviceState !== "active" || !sudoReadAvailable) {
    return { installed: true, serviceState, jails: [] }
  }
  const statusRaw = await tryReadPrivileged("fail2ban-client", ["status"])
  if (!statusRaw) return { installed: true, serviceState, jails: [] }
  const jailNames = parseFail2banJailList(statusRaw)
  const jails = await Promise.all(
    jailNames.map(async (name) => {
      const detail = await tryReadPrivileged("fail2ban-client", [
        "status",
        name,
      ])
      return detail
        ? parseFail2banJailStatus(name, detail)
        : {
            name,
            currentlyFailed: 0,
            totalFailed: 0,
            currentlyBanned: 0,
            totalBanned: 0,
            bannedIps: [],
          }
    })
  )
  return { installed: true, serviceState, jails }
}

const collectSshHardening = async (): Promise<SshHardening> => {
  if (process.platform !== "linux" || !commandExists("sshd")) {
    return {
      available: false,
      addressFamily: null,
      permitRootLogin: null,
      passwordAuthentication: null,
      kbdInteractiveAuthentication: null,
      x11Forwarding: null,
      maxAuthTries: null,
      loginGraceTime: null,
      allowTcpForwarding: null,
    }
  }
  const raw = await tryReadPrivileged("sshd", ["-T"])
  return raw
    ? parseSshdEffective(raw)
    : {
        available: false,
        addressFamily: null,
        permitRootLogin: null,
        passwordAuthentication: null,
        kbdInteractiveAuthentication: null,
        x11Forwarding: null,
        maxAuthTries: null,
        loginGraceTime: null,
        allowTcpForwarding: null,
      }
}

const collectNftables = async (): Promise<NftablesSummary> => {
  if (process.platform !== "linux" || !commandExists("nft")) {
    return { installed: false, serviceState: "not_installed", ruleset: null }
  }
  const [serviceState, ruleset] = await Promise.all([
    getSystemdState("nftables.service"),
    tryReadPrivileged("nft", ["list", "table", "inet", "filter"]),
  ])
  return { installed: true, serviceState, ruleset }
}

/** 纯函数：解析 Linux `ip -4 -j neigh show` JSON 输出（过滤 FAILED / INCOMPLETE 与非私网地址）。 */
const isPrivateLanIpv4 = (ip: string): boolean =>
  /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip) &&
  !ip.endsWith(".255")

export const parseLinuxIpNeigh = (text: string) => {
  const result: {
    ip: string
    mac: string | null
    interfaceName: string | null
    state: string | null
  }[] = []
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return result
  }
  if (!Array.isArray(parsed)) return result

  const seen = new Set<string>()
  for (const raw of parsed) {
    if (!raw || typeof raw !== "object") continue
    const item = raw as {
      dst?: unknown
      dev?: unknown
      lladdr?: unknown
      state?: unknown
    }
    const states = Array.isArray(item.state)
      ? item.state.filter((s): s is string => typeof s === "string")
      : typeof item.state === "string"
        ? [item.state]
        : []
    if (
      states.some((s) => {
        const upper = s.toUpperCase()
        return upper === "FAILED" || upper === "INCOMPLETE"
      })
    ) {
      continue
    }
    const ip = typeof item.dst === "string" ? item.dst.trim() : ""
    if (!ip || !isPrivateLanIpv4(ip) || seen.has(ip)) continue
    seen.add(ip)
    const mac =
      typeof item.lladdr === "string" && item.lladdr.trim()
        ? item.lladdr.trim().toLowerCase()
        : null
    const interfaceName =
      typeof item.dev === "string" && item.dev.trim() ? item.dev.trim() : null
    result.push({
      ip,
      mac,
      interfaceName,
      state: states[0] ?? null,
    })
  }
  return result
}

export const parseDarwinArp = (text: string) => {
  const result: {
    ip: string
    mac: string | null
    interfaceName: string | null
    state: string | null
  }[] = []
  const seen = new Set<string>()
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.includes("(incomplete)")) continue
    const ipMatch = /\((\d{1,3}(?:\.\d{1,3}){3})\)/.exec(line)
    const ip = ipMatch?.[1]
    if (!ip || !isPrivateLanIpv4(ip) || seen.has(ip)) continue
    const macMatch = /\bat\s+([0-9a-f:]{7,17})\b/i.exec(line)
    const devMatch = /\bon\s+(\S+)/.exec(line)
    seen.add(ip)
    result.push({
      ip,
      mac: macMatch?.[1]?.toLowerCase() ?? null,
      interfaceName: devMatch?.[1] ?? null,
      state: "REACHABLE",
    })
  }
  return result
}

const collectLanNeighbors = async (warnings: string[]) => {
  try {
    if (process.platform === "darwin") {
      const out = await execText("/usr/sbin/arp", ["-an"], { timeoutMs: 4_000 })
      return parseDarwinArp(out)
    }
    if (process.platform === "linux") {
      const ipBin = await resolveIpBin()
      const out = await execText(ipBin, ["-4", "-j", "neigh", "show"], {
        timeoutMs: 4_000,
      })
      return parseLinuxIpNeigh(out)
    }
    return []
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    warnings.push(`采集局域网邻居表失败：${detail}`)
    logduck.warn(`采集局域网邻居表失败：${detail}`, { tag: "wireguard" })
    return []
  }
}

const resolveIpBin = async (): Promise<string> => {
  for (const candidate of ["/sbin/ip", "/usr/sbin/ip", "ip"]) {
    if (candidate === "ip" || fs.existsSync(candidate)) return candidate
  }
  return "ip"
}

export const collectWireguardOverview =
  async (): Promise<WireguardOverview> => {
    const warnings: string[] = []
    const lanNeighbors = await collectLanNeighbors(warnings)
    if (process.platform !== "linux") {
      return {
        sampledAt: Math.floor(Date.now() / 1000),
        hostname: os.hostname(),
        platform: process.platform,
        wireguardInstalled: false,
        sudoReadAvailable: false,
        ipForwardEnabled: null,
        unattendedUpgradesState: "unknown",
        interfaces: [],
        xray: {
          installed: false,
          serviceState: "not_installed",
          version: null,
          inbounds: [],
        },
        fail2ban: {
          installed: false,
          serviceState: "not_installed",
          jails: [],
        },
        ssh: {
          available: false,
          addressFamily: null,
          permitRootLogin: null,
          passwordAuthentication: null,
          kbdInteractiveAuthentication: null,
          x11Forwarding: null,
          maxAuthTries: null,
          loginGraceTime: null,
          allowTcpForwarding: null,
        },
        nftables: {
          installed: false,
          serviceState: "not_installed",
          ruleset: null,
        },
        lanNeighbors,
        warnings: ["当前主机不是 Linux，此功能仅支持 Linux 主机。"],
      }
    }

    const wg = await collectWireguardInterfaces(warnings)
    const canReadRoot =
      wg.sudoReadAvailable ||
      (typeof process.getuid === "function" && process.getuid() === 0)

    const [
      xray,
      hysteria2,
      journald,
      fail2ban,
      ssh,
      nftables,
      unattendedUpgradesState,
    ] = await Promise.all([
      collectXray(warnings),
      collectHysteria2(warnings),
      collectJournald(warnings),
      collectFail2ban(canReadRoot),
      collectSshHardening(),
      collectNftables(),
      getSystemdState("unattended-upgrades.service"),
    ])

    return {
      sampledAt: Math.floor(Date.now() / 1000),
      hostname: os.hostname(),
      platform: process.platform,
      wireguardInstalled: wg.installed,
      sudoReadAvailable: canReadRoot,
      ipForwardEnabled: readIpForward(),
      unattendedUpgradesState,
      interfaces: wg.interfaces,
      xray,
      hysteria2,
      networkTuning: collectNetworkTuning(),
      journald,
      fail2ban,
      ssh,
      nftables,
      lanNeighbors,
      warnings,
    }
  }

export const pingWireguardTarget = async (
  rawTarget: string
): Promise<WireguardPingResult> => {
  const target = rawTarget.trim()
  const family = isIP(target)
  if (family === 0) {
    throw new PublicOperationError(400, "请输入合法的 IPv4 或 IPv6 地址")
  }
  const args =
    process.platform === "darwin"
      ? ["-c", "3", "-t", "2", target]
      : family === 6
        ? ["-6", "-c", "3", "-W", "2", target]
        : ["-c", "3", "-W", "2", target]
  const bin = process.platform === "darwin" && family === 6 ? "ping6" : "ping"

  try {
    const out = await execText(bin, args, { timeoutMs: 12_000 })
    return parsePingSummary(out, target)
  } catch (error) {
    if (error instanceof CommandError && error.stdout) {
      return parsePingSummary(error.stdout, target)
    }
    return {
      target,
      reachable: false,
      transmitted: 3,
      received: 0,
      packetLossPercent: 100,
      avgMs: null,
      rawSummary: error instanceof Error ? error.message : "无法执行 ping 命令",
    }
  }
}

export const restartWireguardIface = async (
  rawName: string
): Promise<ActionResponse> => {
  const name = rawName.trim()
  if (!IFACE_PATTERN.test(name)) {
    throw new PublicOperationError(400, "接口名称仅支持 wg0 ~ wg99")
  }
  await runRootAction("systemctl", ["restart", `wg-quick@${name}.service`])
  return { message: `已重启 WireGuard 接口 ${name}` }
}

export const restartXrayDaemon = async (): Promise<ActionResponse> => {
  await runRootAction("systemctl", ["restart", "xray.service"])
  return { message: "已重启 Xray 节点服务" }
}

export const restartHysteria2Daemon = async (): Promise<ActionResponse> => {
  await runRootAction("systemctl", ["restart", "hysteria-server.service"])
  return { message: "已重启 Hysteria2 节点服务" }
}

export const unbanFail2banAddress = async (
  jailRaw: string,
  ipRaw: string
): Promise<ActionResponse> => {
  const jail = jailRaw.trim()
  const ip = ipRaw.trim()
  if (!JAIL_PATTERN.test(jail)) {
    throw new PublicOperationError(400, "jail 名称不合法")
  }
  if (isIP(ip) === 0) {
    throw new PublicOperationError(400, "IP 地址格式不合法")
  }
  await runRootAction("fail2ban-client", ["set", jail, "unbanip", ip])
  return { message: `已从 fail2ban（${jail}）解封 ${ip}` }
}
