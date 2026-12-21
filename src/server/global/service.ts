import { collectMachineOverview } from "@server/common/collect"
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
import { buildProxyTargetUrl, LOCAL_HOST_ID } from "@shared/hosts"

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
  /** true 支持 /api/wireguard/overview，false 明确 404（旧版），null 未知/超时。 */
  wireguardSupported: boolean | null
  warnings: string[]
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
  sampledAt = Date.now()
): GlobalOverview => {
  const hosts: GlobalHostSnapshot[] = []
  const disks: GlobalHostDisk[] = []
  const alerts: GlobalAlert[] = []

  let onlineHosts = 0
  let offlineHosts = 0
  let outdatedHosts = 0
  let totalDiskBytes = 0
  let usedDiskBytes = 0
  let freeDiskBytes = 0
  let totalBannedIps = 0

  for (const probe of probes) {
    if (probe.reachable) {
      onlineHosts += 1
      if (probe.wireguardSupported === false) {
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
    } else if (probe.wireguardSupported === false) {
      alerts.push({
        id: `${probe.id}:outdated`,
        hostId: probe.id,
        hostName: probe.name,
        severity: "info",
        category: "version",
        title: "HostDeck 版本较旧",
        detail: "缺少 /api/wireguard/overview 接口，资源与磁盘数据仍正常展示。",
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
          targetFeature: "fail2ban",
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
            targetFeature: "fail2ban",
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
      security,
      warnings: probe.warnings,
    })
  }

  hosts.sort((a, b) => {
    if (a.isLocal !== b.isLocal) return a.isLocal ? -1 : 1
    if (a.reachable !== b.reachable) return a.reachable ? -1 : 1
    return a.name.localeCompare(b.name)
  })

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

const fetchJsonWithTimeout = async <T>(
  url: string
): Promise<{ status: number; data: T | null; latencyMs: number }> => {
  const startedAt = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REMOTE_PROBE_TIMEOUT_MS)
  try {
    const res = await fetch(url, {
      method: "GET",
      signal: controller.signal,
    })
    const latencyMs = Date.now() - startedAt
    if (!res.ok) {
      return { status: res.status, data: null, latencyMs }
    }
    const data = (await res.json()) as T
    return { status: res.status, data, latencyMs }
  } finally {
    clearTimeout(timer)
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

const probeRemoteHostSnapshot = async (host: {
  id: string
  name: string
  host: string
  port: number
}): Promise<GlobalHostProbeInput> => {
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

  const [dashRes, wgRes] = await Promise.allSettled([
    fetchJsonWithTimeout<MachineOverview>(dashboardUrl),
    fetchJsonWithTimeout<WireguardOverview>(wireguardUrl),
  ])

  const warnings: string[] = []
  let reachable = false
  let latencyMs: number | null = null
  let error: string | null = null
  let machine: MachineOverview | null = null

  if (dashRes.status === "fulfilled") {
    latencyMs = dashRes.value.latencyMs
    if (dashRes.value.data) {
      reachable = true
      machine = dashRes.value.data
    } else if (dashRes.value.status === 404) {
      // 老版本若无 dashboard/overview，尝试 /api/health 确认服务是否在线
      try {
        const health = await fetchJsonWithTimeout<unknown>(healthUrl)
        reachable = health.status >= 200 && health.status < 300
        latencyMs = health.latencyMs
        if (!reachable) error = `HTTP ${dashRes.value.status}`
      } catch (healthErr) {
        error = formatProbeError(healthErr)
      }
    } else {
      error = `HTTP ${dashRes.value.status}`
    }
  } else {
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
    warnings,
  }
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
      ...remoteHosts.map((host) => probeRemoteHostSnapshot(host)),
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
        warnings: [],
      })
    }
  }

  return buildGlobalOverview(probes)
}
