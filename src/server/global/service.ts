import { collectMachineOverview } from "@server/common/collect"
import { APP_BUILT_AT, APP_VERSION } from "@server/env"
import { fetchRemoteJsonWithRelay } from "@server/hosts/relay"
import type { HostStore } from "@server/hosts/store"
import { collectWireguardOverview } from "@server/wireguard/service"
import type {
  GlobalAlert,
  GlobalHostDisk,
  GlobalHostSecuritySummary,
  GlobalHostSnapshot,
  GlobalOverview,
  MachineOverview,
  WireguardOverview,
} from "@shared/api-contract"
import {
  GLOBAL_DISK_CRITICAL_PERCENT,
  GLOBAL_DISK_WARN_PERCENT,
} from "@shared/api-contract/schemas/global"
import { ApiPath } from "@shared/api-path"
import {
  buildProxyTargetUrl,
  computeExpiryCountdown,
  LOCAL_HOST_ID,
} from "@shared/hosts"

const REMOTE_PROBE_TIMEOUT_MS = 8_000

export type GlobalHostProbeInput = {
  id: string
  name: string
  isLocal: boolean
  hostAddress: string | null
  reachable: boolean
  latencyMs: number | null
  error: string | null
  platform: string | null
  machine: MachineOverview | null
  wireguard: WireguardOverview | null
  /** true 支持 /api/wireguard/overview，false 明确 404，null 未知/超时。 */
  wireguardSupported: boolean | null
  /** 来自 /api/health 的版本号；null 表示旧版未上报。 */
  version: string | null
  /** 来自 /api/health 的构建时间戳（毫秒）；null 表示旧版未上报。 */
  builtAt: number | null
  /** 主机到期时间戳（毫秒）；null 表示无到期。 */
  expiresAt: number | null
  icon?: string | null
  iconColor?: string | null
  warnings: string[]
}

const formatBuildTime = (ms: number): string =>
  new Date(ms).toLocaleString("zh-CN", {
    hour12: false,
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  })

/** 比较远端与控制端版本：相同 commit 视为 match；不同 commit 再按 builtAt 区分较旧/较新。 */
export const compareHostVersion = (
  remoteVersion: string | null,
  remoteBuiltAt: number | null,
  localVersion: string,
  localBuiltAt: number | null
): "match" | "outdated" | "newer" | "mismatch" => {
  if (!remoteVersion) return "outdated"
  if (remoteVersion === localVersion) return "match"
  if (remoteBuiltAt !== null && localBuiltAt !== null) {
    if (remoteBuiltAt < localBuiltAt) return "outdated"
    if (remoteBuiltAt > localBuiltAt) return "newer"
  }
  return "mismatch"
}

const calcPercent = (used: number, total: number): number => {
  if (!Number.isFinite(total) || total <= 0) return 0
  const pct = (Math.max(0, used) / total) * 100
  return Math.min(100, Math.round(pct * 10) / 10)
}

const diskLevel = (percent: number): "ok" | "warn" | "critical" => {
  if (percent >= GLOBAL_DISK_CRITICAL_PERCENT) return "critical"
  if (percent >= GLOBAL_DISK_WARN_PERCENT) return "warn"
  return "ok"
}

const summarizeSecurity = (
  wg: WireguardOverview
): GlobalHostSecuritySummary => {
  const wgActive = wg.interfaces.filter(
    (item) => item.serviceState === "active"
  ).length
  let peersOnline = 0
  let peersTotal = 0
  for (const iface of wg.interfaces) {
    peersTotal += iface.peers.length
    peersOnline += iface.peers.filter((peer) => peer.online).length
  }

  const bannedIps: { jail: string; ip: string }[] = []
  for (const jail of wg.fail2ban.jails) {
    for (const ip of jail.bannedIps) {
      bannedIps.push({ jail: jail.name, ip })
    }
  }

  return {
    wireguardInterfaces: wg.interfaces.length,
    wireguardActive: wgActive,
    wireguardPeersOnline: peersOnline,
    wireguardPeersTotal: peersTotal,
    xrayServiceState: wg.xray.installed ? wg.xray.serviceState : null,
    hysteria2ServiceState: wg.hysteria2?.installed
      ? wg.hysteria2.serviceState
      : null,
    congestionControl: wg.networkTuning?.congestionControl ?? null,
    defaultQdisc: wg.networkTuning?.defaultQdisc ?? null,
    rmemMaxBytes: wg.networkTuning?.rmemMax ?? null,
    wmemMaxBytes: wg.networkTuning?.wmemMax ?? null,
    tcpRetransPercent: wg.networkTuning?.tcpRetransPercent ?? null,
    journaldUsageText: wg.journald?.diskUsageText ?? null,
    journaldMaxUse: wg.journald?.systemMaxUse ?? null,
    fail2banServiceState: wg.fail2ban.installed
      ? wg.fail2ban.serviceState
      : null,
    fail2banBannedCount: bannedIps.length,
    fail2banBannedIps: bannedIps,
    sshPasswordAuth: wg.ssh.available ? wg.ssh.passwordAuthentication : null,
    sshPermitRootLogin: wg.ssh.available ? wg.ssh.permitRootLogin : null,
    nftablesServiceState: wg.nftables.installed
      ? wg.nftables.serviceState
      : null,
    ipForwardEnabled: wg.ipForwardEnabled,
  }
}

const severityRank: Record<GlobalAlert["severity"], number> = {
  critical: 0,
  warning: 1,
  info: 2,
}

/** 纯函数：基于各主机实时探测结果汇总资源、磁盘与安全告警，不含任何硬编码主机名或 IP。 */
export const buildGlobalOverview = (
  probes: GlobalHostProbeInput[],
  sampledAt = Date.now(),
  localVersionInfo: { version: string; builtAt: number | null } = {
    version: APP_VERSION,
    builtAt: APP_BUILT_AT,
  }
): GlobalOverview => {
  const hosts: GlobalHostSnapshot[] = []
  const disks: GlobalHostDisk[] = []
  const alerts: GlobalAlert[] = []

  let onlineHosts = 0
  let offlineHosts = 0
  let outdatedHosts = 0
  let expiringSoonHosts = 0
  let totalDiskBytes = 0
  let usedDiskBytes = 0
  let freeDiskBytes = 0
  let totalBannedIps = 0

  for (const probe of probes) {
    const versionStatus =
      probe.reachable && !probe.isLocal
        ? compareHostVersion(
            probe.version,
            probe.builtAt,
            localVersionInfo.version,
            localVersionInfo.builtAt
          )
        : probe.reachable
          ? "match"
          : null

    if (probe.reachable) {
      onlineHosts += 1
      if (versionStatus === "outdated") {
        outdatedHosts += 1
      }
    } else {
      offlineHosts += 1
    }

    const hostDisks: GlobalHostDisk[] = (probe.machine?.disk ?? []).map(
      (vol) => {
        const usedPercent = calcPercent(vol.used, vol.total)
        const entry: GlobalHostDisk = {
          hostId: probe.id,
          hostName: probe.name,
          name: vol.name,
          mount: vol.mount,
          totalBytes: vol.total,
          usedBytes: vol.used,
          freeBytes: vol.free,
          usedPercent,
          level: diskLevel(usedPercent),
        }
        return entry
      }
    )

    for (const entry of hostDisks) {
      disks.push(entry)
      totalDiskBytes += entry.totalBytes
      usedDiskBytes += entry.usedBytes
      freeDiskBytes += entry.freeBytes
      if (entry.level === "critical") {
        alerts.push({
          id: `${probe.id}:disk:${entry.mount}`,
          hostId: probe.id,
          hostName: probe.name,
          severity: "critical",
          category: "disk",
          title: `磁盘空间严重不足（${entry.mount}）`,
          detail: `已用 ${entry.usedPercent}%（超过 ${GLOBAL_DISK_CRITICAL_PERCENT}% 阈值）`,
          targetFeature: "cleanup",
          action: null,
        })
      } else if (entry.level === "warn") {
        alerts.push({
          id: `${probe.id}:disk:${entry.mount}`,
          hostId: probe.id,
          hostName: probe.name,
          severity: "warning",
          category: "disk",
          title: `磁盘空间偏紧（${entry.mount}）`,
          detail: `已用 ${entry.usedPercent}%（超过 ${GLOBAL_DISK_WARN_PERCENT}% 阈值）`,
          targetFeature: "cleanup",
          action: null,
        })
      }
    }

    const maxDiskUsedPercent =
      hostDisks.length > 0
        ? Math.max(...hostDisks.map((entry) => entry.usedPercent))
        : null

    const security = probe.wireguard ? summarizeSecurity(probe.wireguard) : null

    if (security) {
      totalBannedIps += security.fail2banBannedCount
    }

    const expiry = computeExpiryCountdown(probe.expiresAt, sampledAt)
    if (expiry && expiry.daysRemaining <= 30) {
      expiringSoonHosts += 1
      alerts.push({
        id: `${probe.id}:expiry`,
        hostId: probe.id,
        hostName: probe.name,
        severity: expiry.daysRemaining <= 7 ? "critical" : "warning",
        category: "expiry",
        title: `主机${expiry.label}`,
        detail: `到期日期 ${expiry.dateText}，请及时续费或处理。`,
        targetFeature: "hosts",
        action: null,
      })
    }

    if (!probe.reachable) {
      alerts.push({
        id: `${probe.id}:offline`,
        hostId: probe.id,
        hostName: probe.name,
        severity: "critical",
        category: "offline",
        title: "主机不可达",
        detail: probe.error ?? "连接失败或超时",
        targetFeature: "hosts",
        action: null,
      })
    } else if (versionStatus === "outdated") {
      const detail = !probe.version
        ? `未上报版本号（控制端为 ${localVersionInfo.version}），资源与磁盘数据仍正常展示。`
        : `远端 ${probe.version}${probe.builtAt ? `（${formatBuildTime(probe.builtAt)}）` : ""} 早于控制端 ${localVersionInfo.version}${localVersionInfo.builtAt ? `（${formatBuildTime(localVersionInfo.builtAt)}）` : ""}。`
      alerts.push({
        id: `${probe.id}:outdated`,
        hostId: probe.id,
        hostName: probe.name,
        severity: "info",
        category: "version",
        title: "HostDeck 版本较旧",
        detail,
        targetFeature: "hosts",
        action: null,
      })
    } else if (versionStatus === "newer") {
      alerts.push({
        id: `${probe.id}:newer`,
        hostId: probe.id,
        hostName: probe.name,
        severity: "info",
        category: "version",
        title: "HostDeck 版本新于控制端",
        detail: `远端 ${probe.version ?? "未知"}${probe.builtAt ? `（${formatBuildTime(probe.builtAt)}）` : ""} 新于控制端 ${localVersionInfo.version}${localVersionInfo.builtAt ? `（${formatBuildTime(localVersionInfo.builtAt)}）` : ""}。`,
        targetFeature: "hosts",
        action: null,
      })
    } else if (versionStatus === "mismatch") {
      alerts.push({
        id: `${probe.id}:mismatch`,
        hostId: probe.id,
        hostName: probe.name,
        severity: "info",
        category: "version",
        title: "HostDeck 版本不一致",
        detail: `远端 ${probe.version ?? "未知"}，控制端 ${localVersionInfo.version}（缺少构建时间，无法判定先后）。`,
        targetFeature: "hosts",
        action: null,
      })
    }

    if (probe.wireguard) {
      for (const iface of probe.wireguard.interfaces) {
        if (iface.serviceState === "failed") {
          alerts.push({
            id: `${probe.id}:wg:${iface.name}`,
            hostId: probe.id,
            hostName: probe.name,
            severity: "critical",
            category: "service",
            title: `WireGuard 接口异常（${iface.name}）`,
            detail: `服务状态为 ${iface.serviceState}`,
            targetFeature: "wireguard",
            action: { kind: "restart_wireguard", name: iface.name },
          })
        }
      }

      if (
        probe.wireguard.xray.installed &&
        probe.wireguard.xray.serviceState === "failed"
      ) {
        alerts.push({
          id: `${probe.id}:xray:failed`,
          hostId: probe.id,
          hostName: probe.name,
          severity: "critical",
          category: "service",
          title: "Xray 服务异常",
          detail: `服务状态为 ${probe.wireguard.xray.serviceState}`,
          targetFeature: "xray",
          action: { kind: "restart_xray" },
        })
      }

      if (
        probe.wireguard.hysteria2?.installed &&
        probe.wireguard.hysteria2.serviceState === "failed"
      ) {
        alerts.push({
          id: `${probe.id}:hysteria2:failed`,
          hostId: probe.id,
          hostName: probe.name,
          severity: "critical",
          category: "service",
          title: "Hysteria2 服务异常",
          detail: `服务状态为 ${probe.wireguard.hysteria2.serviceState}`,
          targetFeature: "hysteria2",
          action: null,
        })
      }

      if (
        probe.wireguard.fail2ban.installed &&
        probe.wireguard.fail2ban.serviceState === "failed"
      ) {
        alerts.push({
          id: `${probe.id}:fail2ban:failed`,
          hostId: probe.id,
          hostName: probe.name,
          severity: "critical",
          category: "service",
          title: "fail2ban 服务异常",
          detail: `服务状态为 ${probe.wireguard.fail2ban.serviceState}`,
          targetFeature: "ssh-security",
          action: null,
        })
      }

      if (
        probe.wireguard.nftables.installed &&
        probe.wireguard.nftables.serviceState === "failed"
      ) {
        alerts.push({
          id: `${probe.id}:nftables:failed`,
          hostId: probe.id,
          hostName: probe.name,
          severity: "critical",
          category: "service",
          title: "nftables 防火墙服务异常",
          detail: `服务状态为 ${probe.wireguard.nftables.serviceState}`,
          targetFeature: "firewall",
          action: null,
        })
      }

      for (const jail of probe.wireguard.fail2ban.jails) {
        for (const ip of jail.bannedIps) {
          alerts.push({
            id: `${probe.id}:ban:${jail.name}:${ip}`,
            hostId: probe.id,
            hostName: probe.name,
            severity: "warning",
            category: "fail2ban",
            title: `已封禁 IP：${ip}`,
            detail: `jail：${jail.name}（累计封禁 ${jail.totalBanned} 次）`,
            targetFeature: "ssh-security",
            action: { kind: "unban_fail2ban", jail: jail.name, ip },
          })
        }
      }

      if (
        probe.wireguard.ssh.available &&
        probe.wireguard.ssh.passwordAuthentication === "yes"
      ) {
        alerts.push({
          id: `${probe.id}:ssh:password`,
          hostId: probe.id,
          hostName: probe.name,
          severity: "warning",
          category: "ssh",
          title: "SSH 允许密码登录",
          detail: "建议改为仅公钥认证并禁用 PasswordAuthentication。",
          targetFeature: "ssh-security",
          action: null,
        })
      }

      if (
        probe.wireguard.ssh.available &&
        probe.wireguard.ssh.permitRootLogin === "yes"
      ) {
        alerts.push({
          id: `${probe.id}:ssh:root`,
          hostId: probe.id,
          hostName: probe.name,
          severity: "warning",
          category: "ssh",
          title: "SSH 允许 root 直接登录",
          detail: "建议改为普通用户加 sudo，并设置 PermitRootLogin no。",
          targetFeature: "ssh-security",
          action: null,
        })
      }
    }

    const mem = probe.machine?.memory
    const memoryUsedPercent = mem ? calcPercent(mem.used, mem.total) : null

    hosts.push({
      id: probe.id,
      name: probe.name,
      isLocal: probe.isLocal,
      hostAddress: probe.hostAddress,
      reachable: probe.reachable,
      latencyMs: probe.latencyMs,
      error: probe.error,
      platform: probe.platform ?? probe.wireguard?.platform ?? null,
      osVersion: probe.machine?.system.osVersion ?? null,
      model: probe.machine?.system.model ?? null,
      uptimeSeconds: probe.machine?.system.uptimeSeconds ?? null,
      cpuLoad1: probe.machine?.cpu.loadAverage[0] ?? null,
      cpuCoreCount: probe.machine?.cpu.coreCount ?? null,
      memoryTotalBytes: mem?.total ?? null,
      memoryUsedBytes: mem?.used ?? null,
      memoryUsedPercent,
      memoryPressureLevel: mem?.pressureLevel ?? null,
      networkDownloadRate: probe.machine?.network.downloadRate ?? null,
      networkUploadRate: probe.machine?.network.uploadRate ?? null,
      disks: hostDisks,
      maxDiskUsedPercent,
      wireguardSupported: probe.wireguardSupported,
      version: probe.version,
      builtAt: probe.builtAt,
      versionStatus,
      security,
      warnings: probe.warnings,
      expiresAt: probe.expiresAt,
      icon: probe.icon ?? null,
      iconColor: probe.iconColor ?? null,
    })
  }

  disks.sort((a, b) => {
    if (b.usedPercent !== a.usedPercent) return b.usedPercent - a.usedPercent
    return a.hostName.localeCompare(b.hostName)
  })

  alerts.sort((a, b) => {
    const diff = severityRank[a.severity] - severityRank[b.severity]
    if (diff !== 0) return diff
    return a.hostName.localeCompare(b.hostName)
  })

  const maxDiskUsedPercent =
    disks.length > 0
      ? Math.max(...disks.map((entry) => entry.usedPercent))
      : null

  return {
    sampledAt,
    diskWarnPercent: GLOBAL_DISK_WARN_PERCENT,
    diskCriticalPercent: GLOBAL_DISK_CRITICAL_PERCENT,
    summary: {
      totalHosts: hosts.length,
      onlineHosts,
      offlineHosts,
      outdatedHosts,
      expiringSoonHosts,
      totalDiskBytes,
      usedDiskBytes,
      freeDiskBytes,
      maxDiskUsedPercent,
      totalBannedIps,
      criticalAlerts: alerts.filter((a) => a.severity === "critical").length,
      warningAlerts: alerts.filter((a) => a.severity === "warning").length,
      infoAlerts: alerts.filter((a) => a.severity === "info").length,
    },
    hosts,
    disks,
    alerts,
  }
}

const probeRemoteHostSnapshot = async (
  hostStore: HostStore,
  host: {
    id: string
    name: string
    host: string
    port: number
    expiresAt: number | null
    icon: string | null
    iconColor: string | null
  }
): Promise<GlobalHostProbeInput> => {
  const hostAddress = `${host.host}:${host.port}`
  const dashboardUrl = buildProxyTargetUrl(
    host.host,
    host.port,
    ApiPath.dashboardOverview
  )
  const wireguardUrl = buildProxyTargetUrl(
    host.host,
    host.port,
    ApiPath.wireguardOverview
  )
  const healthUrl = buildProxyTargetUrl(host.host, host.port, ApiPath.health)

  const [dashRes, wgRes, healthRes] = await Promise.allSettled([
    fetchRemoteJsonWithRelay<MachineOverview>(
      hostStore,
      dashboardUrl,
      REMOTE_PROBE_TIMEOUT_MS
    ),
    fetchRemoteJsonWithRelay<WireguardOverview>(
      hostStore,
      wireguardUrl,
      REMOTE_PROBE_TIMEOUT_MS
    ),
    fetchRemoteJsonWithRelay<{
      ok: boolean
      version?: string
      builtAt?: number | null
    }>(hostStore, healthUrl, REMOTE_PROBE_TIMEOUT_MS),
  ])

  const warnings: string[] = []
  let reachable = false
  let latencyMs: number | null = null
  let error: string | null = null
  let machine: MachineOverview | null = null
  let version: string | null = null
  let builtAt: number | null = null

  if (healthRes.status === "fulfilled" && healthRes.value.data) {
    reachable = true
    latencyMs = healthRes.value.latencyMs
    version =
      typeof healthRes.value.data.version === "string"
        ? healthRes.value.data.version
        : null
    builtAt =
      typeof healthRes.value.data.builtAt === "number"
        ? healthRes.value.data.builtAt
        : null
  }

  if (dashRes.status === "fulfilled") {
    latencyMs = latencyMs ?? dashRes.value.latencyMs
    if (dashRes.value.data) {
      reachable = true
      machine = dashRes.value.data
    } else if (!reachable) {
      error = `HTTP ${dashRes.value.status}`
    }
  } else if (!reachable) {
    error = formatProbeError(dashRes.reason)
  }

  let wireguard: WireguardOverview | null = null
  let wireguardSupported: boolean | null = null

  if (wgRes.status === "fulfilled") {
    if (wgRes.value.data) {
      reachable = true
      latencyMs = latencyMs ?? wgRes.value.latencyMs
      wireguard = wgRes.value.data
      wireguardSupported = true
    } else if (wgRes.value.status === 404) {
      wireguardSupported = false
    } else {
      wireguardSupported = null
      if (reachable) {
        warnings.push(`WireGuard 状态接口返回 HTTP ${wgRes.value.status}`)
      }
    }
  } else if (reachable) {
    wireguardSupported = null
    warnings.push(`WireGuard 状态探测失败：${formatProbeError(wgRes.reason)}`)
  }

  return {
    id: host.id,
    name: host.name,
    isLocal: false,
    hostAddress,
    reachable,
    latencyMs,
    error: reachable ? null : error,
    platform: wireguard?.platform ?? null,
    machine,
    wireguard,
    wireguardSupported,
    version,
    builtAt,
    expiresAt: host.expiresAt,
    icon: host.icon,
    iconColor: host.iconColor,
    warnings,
  }
}

const formatProbeError = (error: unknown): string => {
  if (error instanceof Error) {
    if (error.name === "AbortError" || error.name === "TimeoutError") {
      return "连接超时"
    }
    return error.message
  }
  return "无法连接"
}

export const collectGlobalOverview = async (
  hostStore: HostStore
): Promise<GlobalOverview> => {
  const localSettings = hostStore.getLocalSettings()
  const remoteHosts = hostStore.listRemoteHosts().filter((item) => item.enabled)

  const [localMachineRes, localWgRes, ...remoteResults] =
    await Promise.allSettled([
      collectMachineOverview(),
      collectWireguardOverview(),
      ...remoteHosts.map((host) => probeRemoteHostSnapshot(hostStore, host)),
    ])

  const localWarnings: string[] = []
  const localMachine =
    localMachineRes.status === "fulfilled" ? localMachineRes.value : null
  if (localMachineRes.status === "rejected") {
    localWarnings.push(
      `本机资源采样失败：${formatProbeError(localMachineRes.reason)}`
    )
  }
  const localWg = localWgRes.status === "fulfilled" ? localWgRes.value : null
  if (localWgRes.status === "rejected") {
    localWarnings.push(
      `本机 WireGuard 采样失败：${formatProbeError(localWgRes.reason)}`
    )
  }

  const probes: GlobalHostProbeInput[] = [
    {
      id: LOCAL_HOST_ID,
      name: localSettings.displayName,
      isLocal: true,
      hostAddress: null,
      reachable: true,
      latencyMs: 0,
      error: null,
      platform: process.platform,
      machine: localMachine,
      wireguard: localWg,
      wireguardSupported: localWg !== null,
      version: APP_VERSION,
      builtAt: APP_BUILT_AT,
      expiresAt: localSettings.expiresAt,
      icon: localSettings.icon,
      iconColor: localSettings.iconColor,
      warnings: localWarnings,
    },
  ]

  for (const [index, result] of remoteResults.entries()) {
    const host = remoteHosts[index]
    if (!host) continue
    if (result.status === "fulfilled") {
      probes.push(result.value)
    } else {
      probes.push({
        id: host.id,
        name: host.name,
        isLocal: false,
        hostAddress: `${host.host}:${host.port}`,
        reachable: false,
        latencyMs: null,
        error: formatProbeError(result.reason),
        platform: null,
        machine: null,
        wireguard: null,
        wireguardSupported: null,
        version: null,
        builtAt: null,
        expiresAt: host.expiresAt,
        icon: host.icon,
        iconColor: host.iconColor,
        warnings: [],
      })
    }
  }

  return buildGlobalOverview(
    hostStore.sortWithLocal(probes, localSettings, remoteHosts)
  )
}
