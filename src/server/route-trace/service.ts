import { execFile } from "node:child_process"
import { randomUUID } from "node:crypto"
import net from "node:net"
import os from "node:os"
import { promisify } from "node:util"
import { findCliBin } from "@server/common/cli"
import { logduck } from "@server/common/logduck/client"
import { PublicOperationError } from "@server/common/public-error"
import { getHostStore, type HostStore } from "@server/hosts/store"
import { collectNetwork } from "@server/network/service"
import type {
  RouteTraceEngine,
  RouteTraceEngineInfo,
  RouteTraceExitInfo,
  RouteTraceOverview,
  RouteTraceQuickTarget,
  RouteTraceResult,
  RouteTraceRunBody,
} from "@shared/api-contract"
import {
  classifySpecialIp,
  detectLineTagFromHop,
} from "@shared/route-trace-knowledge"
import {
  finalizeRouteTrace,
  type ParsedTraceOutput,
  parseMtrJson,
  parseNextTraceOutput,
  parseTracerouteText,
  validateTraceTarget,
} from "./parsers"
import { getRouteTraceStore, type RouteTraceStore } from "./store"

const execFileAsync = promisify(execFile)

const TRACE_TIMEOUT_MS = 35_000
const TRACE_MAX_BUFFER = 2 * 1024 * 1024
const GEO_TIMEOUT_MS = 5_000

const ENGINE_META: Record<
  RouteTraceEngine,
  Omit<RouteTraceEngineInfo, "available" | "path">
> = {
  nexttrace: {
    id: "nexttrace",
    label: "NextTrace",
    supportsMtr: true,
    supportsTcpUdp: true,
    supportsBuiltInGeo: true,
    installHint:
      process.platform === "darwin"
        ? "brew install nexttrace"
        : "curl -sL nxtrace.org/nt | bash",
  },
  mtr: {
    id: "mtr",
    label: "MTR",
    supportsMtr: true,
    supportsTcpUdp: true,
    supportsBuiltInGeo: false,
    installHint:
      process.platform === "darwin"
        ? "brew install mtr"
        : "sudo apt install -y mtr-tiny",
  },
  traceroute: {
    id: "traceroute",
    label: "traceroute",
    supportsMtr: false,
    supportsTcpUdp: true,
    supportsBuiltInGeo: false,
    installHint:
      process.platform === "darwin"
        ? "系统自带 /usr/sbin/traceroute"
        : "sudo apt install -y traceroute",
  },
  traceroute6: {
    id: "traceroute6",
    label: "traceroute6",
    supportsMtr: false,
    supportsTcpUdp: false,
    supportsBuiltInGeo: false,
    installHint: "系统自带 IPv6 路由追踪工具",
  },
}

export const detectTraceEngines = (): {
  engines: RouteTraceEngineInfo[]
  primaryEngine: RouteTraceEngine | null
} => {
  const bins: Record<RouteTraceEngine, string | null> = {
    nexttrace: findCliBin("nexttrace", {
      candidates: [
        "/opt/homebrew/bin/nexttrace",
        "/usr/local/bin/nexttrace",
        "/usr/bin/nexttrace",
      ],
    }),
    mtr: findCliBin("mtr", {
      candidates: [
        "/opt/homebrew/sbin/mtr",
        "/usr/local/sbin/mtr",
        "/usr/bin/mtr",
        "/usr/sbin/mtr",
      ],
    }),
    traceroute: findCliBin("traceroute", {
      candidates: [
        "/usr/sbin/traceroute",
        "/usr/bin/traceroute",
        "/bin/traceroute",
      ],
    }),
    traceroute6: findCliBin("traceroute6", {
      candidates: ["/usr/sbin/traceroute6", "/usr/bin/traceroute6"],
    }),
  }

  const order: RouteTraceEngine[] = [
    "nexttrace",
    "mtr",
    "traceroute",
    "traceroute6",
  ]
  const engines: RouteTraceEngineInfo[] = order.map((id) => ({
    ...ENGINE_META[id],
    available: bins[id] !== null,
    path: bins[id],
  }))
  const primary =
    bins.nexttrace !== null
      ? "nexttrace"
      : bins.mtr !== null
        ? "mtr"
        : bins.traceroute !== null
          ? "traceroute"
          : bins.traceroute6 !== null
            ? "traceroute6"
            : null
  return { engines, primaryEngine: primary }
}

const PRESET_PUBLIC_TARGETS: readonly RouteTraceQuickTarget[] = [
  {
    id: "cn-ct",
    label: "电信 · 114/上海",
    target: "114.114.114.114",
    group: "domestic",
    description: "国内通用 DNS，观察电信骨干方向",
    hostId: null,
  },
  {
    id: "cn-ali",
    label: "阿里云 DNS",
    target: "223.5.5.5",
    group: "domestic",
    description: "国内 BGP 任播节点",
    hostId: null,
  },
  {
    id: "cn-cu",
    label: "联通 · 北京",
    target: "202.106.0.20",
    group: "domestic",
    description: "中国联通北京骨干代表节点",
    hostId: null,
  },
  {
    id: "cn-cm",
    label: "移动 · 广东",
    target: "211.136.192.6",
    group: "domestic",
    description: "中国移动广东骨干代表节点",
    hostId: null,
  },
  {
    id: "gl-cf",
    label: "Cloudflare (1.1.1.1)",
    target: "1.1.1.1",
    group: "global",
    description: "全球任播，观察本机最近的海外出口落点",
    hostId: null,
  },
  {
    id: "gl-google",
    label: "Google (8.8.8.8)",
    target: "8.8.8.8",
    group: "global",
    description: "观察何时进入 Google AS15169 私有骨干",
    hostId: null,
  },
  {
    id: "gl-jp",
    label: "日本 · IIJ/NTT",
    target: "210.130.0.1",
    group: "global",
    description: "日本方向代表节点（看直连还是绕美）",
    hostId: null,
  },
  {
    id: "gl-sg",
    label: "新加坡 · 方向",
    target: "103.21.244.1",
    group: "global",
    description: "东南亚/新加坡方向参考节点",
    hostId: null,
  },
  {
    id: "gl-us",
    label: "美西 · 方向",
    target: "4.2.2.1",
    group: "global",
    description: "北美 Lumen/Level 3 方向参考节点",
    hostId: null,
  },
  {
    id: "gl-eu",
    label: "欧洲 · Quad9",
    target: "9.9.9.9",
    group: "global",
    description: "全球/欧洲参考节点（观察是否经过 Arelion/DE-CIX）",
    hostId: null,
  },
]

const buildHostLabelMap = (hostStore: HostStore): Map<string, string> => {
  const map = new Map<string, string>()
  const hosts = hostStore.listRemoteHosts()
  for (const host of hosts) {
    const ip = host.host.trim()
    if (ip) map.set(ip, host.name)
  }
  return map
}

const buildQuickTargets = (
  gateways: readonly string[],
  hostStore: HostStore
): RouteTraceQuickTarget[] => {
  const targets: RouteTraceQuickTarget[] = []
  const seen = new Set<string>()
  const push = (item: RouteTraceQuickTarget) => {
    const key = `${item.group}:${item.target}`
    if (seen.has(key)) return
    seen.add(key)
    targets.push(item)
  }

  for (const gw of gateways) {
    if (!gw || !net.isIP(gw)) continue
    push({
      id: `gw-${gw}`,
      label: `默认网关 (${gw})`,
      target: gw,
      group: "internal",
      description: "局域网第一跳路由器",
      hostId: null,
      isGateway: true,
    })
  }

  const hosts = hostStore.listRemoteHosts().filter((h) => h.enabled)
  for (const host of hosts) {
    const addr = host.host.trim()
    if (!addr) continue
    const isPublic =
      net.isIP(addr) !== 0 && classifySpecialIp(addr).scope === "public"
    push({
      id: `host-${host.id}`,
      label: host.name,
      target: addr,
      group: isPublic ? "global" : "internal",
      description: `HostDeck 主机（${addr}）· 支持双向互测`,
      hostId: host.id,
    })
  }

  for (const preset of PRESET_PUBLIC_TARGETS) {
    push(preset)
  }
  return targets
}

export const getRouteTraceOverview = async (
  hostStore: HostStore = getHostStore(),
  store: RouteTraceStore = getRouteTraceStore()
): Promise<RouteTraceOverview> => {
  const { engines, primaryEngine } = detectTraceEngines()
  let hostname = os.hostname()
  let defaultGateways: string[] = []
  let dnsServers: string[] = []
  let tunnelInterfaces: string[] = []
  let localIps: string[] = []

  let networkNote: string | null = null
  try {
    const netOverview = await collectNetwork()
    hostname = netOverview.hostname || hostname
    dnsServers = netOverview.dnsServers
    defaultGateways = [
      ...new Set(
        netOverview.routes
          .filter(
            (r) =>
              (r.destination === "default" || r.destination === "0.0.0.0/0") &&
              r.gateway &&
              net.isIP(r.gateway)
          )
          .map((r) => r.gateway as string)
      ),
    ]
    tunnelInterfaces = netOverview.interfaces
      .filter(
        (i) =>
          /^(utun|tun|wg|tap|tailscale)/i.test(i.name) && i.addresses.length > 0
      )
      .map((i) => i.name)
    localIps = [
      ...new Set(
        netOverview.interfaces
          .filter((i) => !i.isLoopback)
          .flatMap((i) => i.addresses.map((a) => a.address))
          .filter((ip) => ip && !ip.startsWith("fe80:"))
      ),
    ].slice(0, 12)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    networkNote = `读取本机网卡与默认路由失败：${detail}`
    logduck.warn(networkNote, { tag: "route-trace" })
  }

  const note =
    networkNote ??
    (primaryEngine === null
      ? "当前主机未检测到 nexttrace / mtr / traceroute，无法执行真实路径追踪。"
      : primaryEngine === "traceroute"
        ? "当前使用系统自带 traceroute（已自动补全公网 AS/归属地）。如需 TCP/UDP 深度探测、MTR 连续丢包统计与官方轨迹地图，可安装 NextTrace。"
        : null)

  return {
    hostname,
    platform: process.platform,
    primaryEngine,
    engines,
    defaultGateways,
    dnsServers,
    tunnelInterfaces,
    localIps,
    quickTargets: buildQuickTargets(defaultGateways, hostStore),
    cachedExit: store.getCachedExit(),
    note,
  }
}

type IpApiBatchItem = {
  status?: string
  query?: string
  country?: string
  countryCode?: string
  regionName?: string
  city?: string
  isp?: string
  org?: string
  as?: string
}

const parseAsnPrefix = (rawAs: string | undefined): string | null => {
  if (!rawAs) return null
  const match = /^(AS\d+)/i.exec(rawAs.trim())
  return match?.[1] ? match[1].toUpperCase() : null
}

/**
 * 仅对公网 IP 补全归属地 / ASN / 运营商信息；内网/隧道/回环地址绝不外发。
 */
const enrichPublicIps = async (
  ips: readonly string[],
  store: RouteTraceStore
): Promise<
  Map<string, Omit<IpApiBatchItem, "status" | "query"> & { asn: string | null }>
> => {
  const result = new Map<
    string,
    Omit<IpApiBatchItem, "status" | "query"> & { asn: string | null }
  >()
  const publicIps = [
    ...new Set(
      ips.filter(
        (ip) => net.isIP(ip) !== 0 && classifySpecialIp(ip).scope === "public"
      )
    ),
  ]
  if (publicIps.length === 0) return result

  const cached = store.getCachedIps(publicIps)
  const missing: string[] = []
  for (const ip of publicIps) {
    const hit = cached.get(ip)
    if (hit) {
      result.set(ip, {
        country: hit.country ?? undefined,
        countryCode: hit.countryCode ?? undefined,
        city: hit.city ?? undefined,
        isp: hit.isp ?? undefined,
        org: hit.org ?? undefined,
        asn: hit.asn,
      })
    } else {
      missing.push(ip)
    }
  }
  if (missing.length === 0) return result

  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), GEO_TIMEOUT_MS)
    try {
      const resp = await fetch(
        "http://ip-api.com/batch?fields=status,query,country,countryCode,regionName,city,isp,org,as",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(missing.slice(0, 100)),
          signal: controller.signal,
        }
      )
      if (!resp.ok) {
        logduck.warn(`IP 归属地批量查询返回 ${resp.status}`, {
          tag: "route-trace",
        })
        return result
      }
      const items = (await resp.json()) as IpApiBatchItem[]
      const toCache: Omit<import("./store").CachedIpMeta, "updatedAt">[] = []
      for (const item of items) {
        if (item.status !== "success" || !item.query) continue
        const asn = parseAsnPrefix(item.as)
        const org = item.org || item.isp || item.as || null
        result.set(item.query, {
          country: item.country,
          countryCode: item.countryCode,
          regionName: item.regionName,
          city: item.city,
          isp: item.isp,
          org: org ?? undefined,
          asn,
        })
        toCache.push({
          ip: item.query,
          country: item.country ?? null,
          countryCode: item.countryCode ?? null,
          city: item.city ?? item.regionName ?? null,
          asn,
          org,
          isp: item.isp ?? null,
        })
      }
      if (toCache.length > 0) {
        store.saveCachedIps(toCache)
      }
    } finally {
      clearTimeout(timer)
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    logduck.warn(`IP 归属地查询失败：${detail}`, { tag: "route-trace" })
  }
  return result
}

const execTraceCommand = async (
  bin: string,
  args: string[]
): Promise<{ stdout: string; stderr: string }> => {
  try {
    const res = await execFileAsync(bin, args, {
      timeout: TRACE_TIMEOUT_MS,
      maxBuffer: TRACE_MAX_BUFFER,
      windowsHide: true,
    })
    return { stdout: res.stdout, stderr: res.stderr }
  } catch (error) {
    // traceroute / nexttrace 在未抵达终点或部分权限警告时也可能返回非 0 但已有 stdout
    const err = error as {
      stdout?: string
      stderr?: string
      killed?: boolean
      message?: string
    }
    if (err.stdout && err.stdout.trim().length > 0) {
      return { stdout: err.stdout, stderr: err.stderr ?? "" }
    }
    if (err.killed) {
      throw new PublicOperationError(
        500,
        `路径探测超时（>${TRACE_TIMEOUT_MS / 1000}s），请减少最大跳数或改用单次 Trace`
      )
    }
    throw new PublicOperationError(
      500,
      `执行探测失败：${(err.stderr || err.message || "未知错误").trim().slice(0, 240)}`
    )
  }
}

export const runRouteTrace = async (
  body: RouteTraceRunBody,
  hostStore: HostStore = getHostStore(),
  store: RouteTraceStore = getRouteTraceStore()
): Promise<RouteTraceResult> => {
  const validated = validateTraceTarget(body.target)
  if (!validated) {
    throw new PublicOperationError(
      400,
      "目标地址无效：请输入合法的 IPv4、IPv6 或域名"
    )
  }
  const { target, isIpv6 } = validated
  const { engines } = detectTraceEngines()
  const byId = new Map(engines.map((e) => [e.id, e]))

  let chosen = byId.get("nexttrace")?.available
    ? byId.get("nexttrace")
    : undefined
  if (!chosen && body.mode === "mtr" && byId.get("mtr")?.available) {
    chosen = byId.get("mtr")
  }
  if (!chosen && isIpv6 && byId.get("traceroute6")?.available) {
    chosen = byId.get("traceroute6")
  }
  if (!chosen && byId.get("traceroute")?.available) {
    chosen = byId.get("traceroute")
  }
  if (!chosen && byId.get("mtr")?.available) {
    chosen = byId.get("mtr")
  }
  if (!chosen?.path) {
    throw new PublicOperationError(
      400,
      "当前主机未安装 nexttrace / mtr / traceroute，无法执行探测"
    )
  }

  const startedAt = Date.now()
  let warning: string | null = null
  let parsed: ParsedTraceOutput

  const maxHops = Math.max(1, Math.min(40, body.maxHops ?? 24))
  const count = Math.max(1, Math.min(20, body.count ?? 6))
  const probes = body.mode === "mtr" ? Math.min(count, 10) : 2

  if (chosen.id === "nexttrace") {
    const args: string[] = ["--json", "--max-hops", String(maxHops)]
    if (body.protocol === "tcp") {
      args.push("--tcp", "--port", String(body.port ?? 443))
    } else if (body.protocol === "udp") {
      args.push("--udp", "--port", String(body.port ?? 53))
    }
    args.push("-q", String(probes), target)
    const { stdout } = await execTraceCommand(chosen.path, args)
    parsed = parseNextTraceOutput(stdout)
  } else if (chosen.id === "mtr") {
    const args: string[] = [
      "--json",
      "--no-dns",
      "--report-cycles",
      String(count),
      "--max-ttl",
      String(maxHops),
    ]
    if (body.protocol === "tcp") {
      args.push("--tcp", "--port", String(body.port ?? 443))
    } else if (body.protocol === "udp") {
      args.push("--udp", "--port", String(body.port ?? 53))
    }
    args.push(target)
    const { stdout } = await execTraceCommand(chosen.path, args)
    parsed = parseMtrJson(stdout)
  } else if (chosen.id === "traceroute6") {
    const args = [
      "-n",
      "-m",
      String(maxHops),
      "-q",
      String(Math.min(probes, 5)),
      "-w",
      "1",
      target,
    ]
    if (body.mode === "mtr") {
      warning =
        "当前主机未安装 mtr/nexttrace，已自动用 traceroute6 多轮采样替代。"
    }
    const { stdout } = await execTraceCommand(chosen.path, args)
    parsed = parseTracerouteText(stdout)
  } else {
    // macOS / Linux traceroute
    const args: string[] = [
      "-n",
      "-m",
      String(maxHops),
      "-q",
      String(Math.min(probes, 5)),
      "-w",
      "1",
    ]
    if (body.protocol === "icmp") {
      args.push("-I")
    } else if (body.protocol === "tcp") {
      if (process.platform === "darwin") {
        args.push("-P", "tcp", "-p", String(body.port ?? 443))
      } else {
        args.push("-T", "-p", String(body.port ?? 443))
      }
    } else if (body.port) {
      args.push("-p", String(body.port))
    }
    args.push(target)
    if (body.mode === "mtr") {
      warning =
        "当前主机未安装 mtr / nexttrace，已自动用 traceroute（多发包采样）模拟统计；安装 nexttrace 可获得完整 MTR 与 TCP/UDP 支持。"
    }
    try {
      const { stdout } = await execTraceCommand(chosen.path, args)
      parsed = parseTracerouteText(stdout)
    } catch (error) {
      // 无 root 权限时某些系统的 -I（ICMP）或 -T（TCP）会被拒绝，自动退回默认 UDP 并明确提示
      if (body.protocol !== "udp") {
        const fallbackArgs = [
          "-n",
          "-m",
          String(maxHops),
          "-q",
          String(Math.min(probes, 5)),
          "-w",
          "1",
          target,
        ]
        const { stdout } = await execTraceCommand(chosen.path, fallbackArgs)
        parsed = parseTracerouteText(stdout)
        warning = `当前权限无法使用 ${body.protocol.toUpperCase()} 探测，已自动改为默认 UDP 探测。`
      } else {
        throw error
      }
    }
  }

  // 补全缺失的公网 IP 归属与 AS 信息（绝不查询内网 IP）
  const ipsNeedingGeo = parsed.hops.flatMap((h) =>
    h.branches.filter((b) => !b.asn && !b.countryCode).map((b) => b.ip)
  )
  const geoMap = await enrichPublicIps(ipsNeedingGeo, store)
  const enrichedRawHops = parsed.hops.map((h) => ({
    ...h,
    branches: h.branches.map((b) => {
      const geo = geoMap.get(b.ip)
      if (!geo) return b
      return {
        ...b,
        country: b.country ?? geo.country ?? null,
        countryCode: b.countryCode ?? geo.countryCode ?? null,
        city: b.city ?? geo.city ?? geo.regionName ?? null,
        asn: b.asn ?? geo.asn,
        org: b.org ?? geo.org ?? geo.isp ?? null,
      }
    }),
  }))

  const hostLabelByIp = buildHostLabelMap(hostStore)
  const { hops, summary } = finalizeRouteTrace({
    rawHops: enrichedRawHops,
    target,
    resolvedIp: parsed.resolvedIp,
    hostLabelByIp,
  })

  const result: RouteTraceResult = {
    id: randomUUID(),
    sourceHostname: os.hostname(),
    target,
    resolvedIp: parsed.resolvedIp,
    mode: body.mode,
    protocol: body.protocol,
    engine: chosen.id,
    durationMs: Date.now() - startedAt,
    executedAt: Math.floor(Date.now() / 1000),
    mapUrl: parsed.mapUrl,
    hops,
    summary,
    warning,
  }

  store.saveHistory(result)
  return result
}

const probeSingleExit = async (
  url: string,
  store: RouteTraceStore
): Promise<RouteTraceExitInfo | null> => {
  const checkedAt = Math.floor(Date.now() / 1000)
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), GEO_TIMEOUT_MS)
    try {
      const resp = await fetch(url, { signal: controller.signal })
      if (!resp.ok) {
        logduck.warn(`出口探测请求失败（${url}）：HTTP ${resp.status}`, {
          tag: "route-trace",
        })
        return null
      }
      const data = (await resp.json()) as { ip?: string }
      const ip = data.ip?.trim() ?? ""
      if (!ip || !net.isIP(ip)) return null
      const geoMap = await enrichPublicIps([ip], store)
      const geo = geoMap.get(ip)
      const tag = detectLineTagFromHop({
        ip,
        asn: geo?.asn ?? null,
        org: geo?.org ?? geo?.isp ?? null,
      })
      return {
        ip,
        country: geo?.country ?? null,
        countryCode: geo?.countryCode ?? null,
        region: geo?.regionName ?? null,
        city: geo?.city ?? null,
        asn: geo?.asn ?? null,
        org: geo?.org ?? null,
        isp: geo?.isp ?? null,
        lineTag: tag,
        checkedAt,
        error: null,
      }
    } finally {
      clearTimeout(timer)
    }
  } catch (error) {
    return {
      ip: null,
      country: null,
      countryCode: null,
      region: null,
      city: null,
      asn: null,
      org: null,
      isp: null,
      lineTag: null,
      checkedAt,
      error: error instanceof Error ? error.message : "查询失败",
    }
  }
}

export const probeRouteTraceExit = async (
  store: RouteTraceStore = getRouteTraceStore()
): Promise<{
  ipv4: RouteTraceExitInfo | null
  ipv6: RouteTraceExitInfo | null
}> => {
  const [ipv4, ipv6] = await Promise.all([
    probeSingleExit("https://api.ipify.org?format=json", store),
    probeSingleExit("https://api6.ipify.org?format=json", store),
  ])
  if (ipv4?.ip) {
    store.saveCachedExit(ipv4)
  }
  return { ipv4, ipv6 }
}
