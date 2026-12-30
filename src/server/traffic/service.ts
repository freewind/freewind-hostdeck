import { logduck } from "@server/common/logduck/client"
import { requestControllerRead } from "@server/flclash/controller"
import type {
  TrafficApp,
  TrafficAppTarget,
  TrafficLiveResponse,
  TrafficTarget,
  TrafficTargetSource,
} from "@shared/api-contract"
import { processName as baseProcessName, processLabel } from "./identity"
import { type ProcessDetails, snapshotProcesses } from "./inspector"
import { type NettopSocket, snapshotSockets } from "./nettop"

/** 建议前端轮询间隔（毫秒）。 */
export const LIVE_REFRESH_INTERVAL_MS = 2_000
/** 两次采样最小缓存窗口，避免多标签页同时刷新重复跑 nettop。 */
const MIN_SAMPLE_INTERVAL_MS = 800
/** 超过此间隔没有采样时重新建立基线，避免把很久以前的累计差算成瞬时速率。 */
const MAX_RATE_ELAPSED_MS = 15_000

const PROXY_PROCESS_NAMES = new Set([
  "flclash",
  "flclashcore",
  "verge-mihomo",
  "clash-verge",
  "clash",
  "mihomo",
])

export type ProxyConnection = {
  id: string
  network: "tcp" | "udp"
  sourcePort: number | null
  host: string
  destinationIP: string
  destinationPort: string
  process: string
  processPath: string
  uploadBytes: number
  downloadBytes: number
}

export type SampleTotals = {
  atMs: number
  sockets: Map<string, { downloadBytes: number; uploadBytes: number }>
}

const isLoopbackHost = (host: string): boolean => {
  const lower = host.toLowerCase()
  return (
    lower === "127.0.0.1" ||
    lower === "localhost" ||
    lower === "::1" ||
    lower === "0:0:0:0:0:0:0:1"
  )
}

const isWildcardHost = (host: string): boolean =>
  host === "*" || host === "0.0.0.0" || host === "::"

const isProxyProcess = (name: string): boolean =>
  PROXY_PROCESS_NAMES.has(name.trim().toLowerCase())

/**
 * 从路径或命令行里提取更易读的应用名：
 * - `/Applications/Google Chrome.app/...` → `Google Chrome`
 * - 解释器进程（node/python3 等）→ `node · vite.js`
 * - 其余优先取 ps 的可执行文件名（避免 nettop 15 字符截断）
 */
export const resolveAppName = (options: {
  processPath?: string
  command?: string
  fallbackName: string
}): string => {
  const pathCandidate = options.processPath || options.command || ""
  const appMatch = /\/([^/]+)\.app(?:\/|\s|$)/.exec(pathCandidate)
  if (appMatch?.[1]) {
    return appMatch[1]
  }
  if (options.command) {
    const bin = baseProcessName(options.command)
    if (bin) return processLabel(bin, options.command)
  }
  if (options.processPath) {
    const bin = baseProcessName(options.processPath)
    if (bin) return bin
  }
  return options.fallbackName
}

const proxyTargetLabel = (conn: ProxyConnection): string => {
  if (conn.host) return conn.host
  if (conn.destinationIP && conn.destinationPort) {
    return `${conn.destinationIP}:${conn.destinationPort}`
  }
  return conn.destinationIP || "未知目标"
}

const socketTargetLabel = (socket: NettopSocket): string => {
  if (!isWildcardHost(socket.remoteHost)) {
    return socket.remotePort !== null
      ? `${socket.remoteHost}:${socket.remotePort}`
      : socket.remoteHost
  }
  if (socket.localPort !== null) {
    return `${socket.network.toUpperCase()} *:${socket.localPort}`
  }
  return `${socket.network.toUpperCase()} *:*`
}

const toNonNegativeInt = (value: unknown): number => {
  const num = Number(value)
  return Number.isFinite(num) && num > 0 ? Math.trunc(num) : 0
}

const parseProxyConnections = (payload: unknown): ProxyConnection[] => {
  if (typeof payload !== "object" || payload === null) return []
  const list = (payload as { connections?: unknown }).connections
  if (!Array.isArray(list)) return []

  const result: ProxyConnection[] = []
  for (const item of list) {
    if (typeof item !== "object" || item === null) continue
    const record = item as {
      id?: unknown
      upload?: unknown
      download?: unknown
      metadata?: Record<string, unknown>
    }
    const metadata = record.metadata ?? {}
    const sourcePortRaw = Number(metadata.sourcePort)
    const network = metadata.network === "udp" ? "udp" : "tcp"
    result.push({
      id: typeof record.id === "string" ? record.id : "",
      network,
      sourcePort:
        Number.isInteger(sourcePortRaw) && sourcePortRaw > 0
          ? sourcePortRaw
          : null,
      host: typeof metadata.host === "string" ? metadata.host.trim() : "",
      destinationIP:
        typeof metadata.destinationIP === "string"
          ? metadata.destinationIP.trim()
          : "",
      destinationPort:
        typeof metadata.destinationPort === "string"
          ? metadata.destinationPort.trim()
          : "",
      process:
        typeof metadata.process === "string" ? metadata.process.trim() : "",
      processPath:
        typeof metadata.processPath === "string"
          ? metadata.processPath.trim()
          : "",
      uploadBytes: toNonNegativeInt(record.upload),
      downloadBytes: toNonNegativeInt(record.download),
    })
  }
  return result
}

type NormalizedEntry = {
  key: string
  appName: string
  pid: number
  target: string
  source: TrafficTargetSource
  downloadBytes: number
  uploadBytes: number
  downloadRate: number
  uploadRate: number
}

type AggregatedBucket = {
  downloadRate: number
  uploadRate: number
  downloadBytes: number
  uploadBytes: number
  connections: number
}

const addToBucket = (
  bucket: AggregatedBucket,
  entry: NormalizedEntry
): void => {
  bucket.downloadRate += entry.downloadRate
  bucket.uploadRate += entry.uploadRate
  bucket.downloadBytes += entry.downloadBytes
  bucket.uploadBytes += entry.uploadBytes
  bucket.connections += 1
}

const sortByActivity = <
  T extends {
    downloadRate: number
    uploadRate: number
    downloadBytes: number
    uploadBytes: number
  },
>(
  items: T[]
): T[] =>
  items.sort((left, right) => {
    const rateDiff =
      right.downloadRate +
      right.uploadRate -
      (left.downloadRate + left.uploadRate)
    if (rateDiff !== 0) return rateDiff
    return (
      right.downloadBytes +
      right.uploadBytes -
      (left.downloadBytes + left.uploadBytes)
    )
  })

/**
 * 纯函数：把系统连接 + 代理连接 + 进程表 + 上一帧内存快照合成为实时流量视图。
 * 无数据库、无历史落库、无比较快照。
 */
export const buildLiveTrafficSnapshot = (input: {
  nowMs: number
  sockets: NettopSocket[]
  proxyConnections: ProxyConnection[]
  processes: Map<number, ProcessDetails>
  previous: SampleTotals | null
  domainSourceAvailable: boolean
  domainSourceLabel: string | null
  notice: string | null
}): { response: TrafficLiveResponse; nextSample: SampleTotals } => {
  const elapsedMs = input.previous ? input.nowMs - input.previous.atMs : null
  const rateReady =
    elapsedMs !== null && elapsedMs > 0 && elapsedMs <= MAX_RATE_ELAPSED_MS
  const elapsedSeconds =
    rateReady && elapsedMs !== null ? elapsedMs / 1000 : null

  // 用 `tcp:57872` / `udp:59670` 精确关联代理控制器识别出的真实域名。
  const proxyByPort = new Map<string, ProxyConnection>()
  const unmatchedProxy = new Map<string, ProxyConnection>()
  for (const conn of input.proxyConnections) {
    if (conn.sourcePort !== null) {
      proxyByPort.set(`${conn.network}:${conn.sourcePort}`, conn)
    }
    if (conn.id) {
      unmatchedProxy.set(conn.id, conn)
    }
  }

  const nextSockets = new Map<
    string,
    { downloadBytes: number; uploadBytes: number }
  >()
  const seenKeys = new Set<string>()
  const entries: NormalizedEntry[] = []

  const computeRates = (
    key: string,
    downloadBytes: number,
    uploadBytes: number
  ): { downloadRate: number; uploadRate: number } => {
    nextSockets.set(key, { downloadBytes, uploadBytes })
    if (!rateReady || elapsedSeconds === null || !input.previous) {
      return { downloadRate: 0, uploadRate: 0 }
    }
    const prev = input.previous.sockets.get(key)
    const deltaDown = prev
      ? Math.max(0, downloadBytes - prev.downloadBytes)
      : downloadBytes
    const deltaUp = prev
      ? Math.max(0, uploadBytes - prev.uploadBytes)
      : uploadBytes
    return {
      downloadRate: deltaDown / elapsedSeconds,
      uploadRate: deltaUp / elapsedSeconds,
    }
  }

  for (const socket of input.sockets) {
    if (socket.state === "Listen") continue
    if (isProxyProcess(socket.processName)) continue

    const matchedProxy =
      socket.localPort !== null
        ? proxyByPort.get(`${socket.network}:${socket.localPort}`)
        : undefined
    if (matchedProxy?.id) {
      unmatchedProxy.delete(matchedProxy.id)
    }

    const details = input.processes.get(socket.pid)
    const appName = resolveAppName({
      processPath: matchedProxy?.processPath,
      command: details?.command,
      fallbackName: socket.processName,
    })
    if (isProxyProcess(appName)) continue

    if (!matchedProxy) {
      // 纯本机回环通信（如浏览器内部 IPC、本地 dev server）不计入外部流量。
      if (
        isLoopbackHost(socket.localHost) &&
        isLoopbackHost(socket.remoteHost)
      ) {
        continue
      }
      // 无明确远端的通配套接字（如 mDNS *:5353 组播）会在多网卡/多套接字间重复计数，跳过。
      if (isWildcardHost(socket.remoteHost)) {
        continue
      }
    }

    const key = `sock|${socket.pid}|${socket.network}|${socket.local}|${socket.remote}`
    if (seenKeys.has(key)) continue
    seenKeys.add(key)

    const target = matchedProxy
      ? proxyTargetLabel(matchedProxy)
      : socketTargetLabel(socket)
    const rates = computeRates(key, socket.bytesIn, socket.bytesOut)

    if (socket.bytesIn === 0 && socket.bytesOut === 0) continue

    entries.push({
      key,
      appName,
      pid: socket.pid,
      target,
      source: matchedProxy ? "proxy" : "socket",
      downloadBytes: socket.bytesIn,
      uploadBytes: socket.bytesOut,
      downloadRate: rates.downloadRate,
      uploadRate: rates.uploadRate,
    })
  }

  // 补上未被 nettop 捕获的代理连接（例如短连接或刚结束的连接）。
  for (const conn of unmatchedProxy.values()) {
    const appName = resolveAppName({
      processPath: conn.processPath,
      fallbackName: conn.process || "未知应用",
    })
    if (isProxyProcess(appName)) continue
    if (conn.downloadBytes === 0 && conn.uploadBytes === 0) continue

    const key = `proxy|${conn.id}`
    const rates = computeRates(key, conn.downloadBytes, conn.uploadBytes)

    entries.push({
      key,
      appName,
      pid: 0,
      target: proxyTargetLabel(conn),
      source: "proxy",
      downloadBytes: conn.downloadBytes,
      uploadBytes: conn.uploadBytes,
      downloadRate: rates.downloadRate,
      uploadRate: rates.uploadRate,
    })
  }

  const appMap = new Map<
    string,
    AggregatedBucket & {
      pids: Set<number>
      targets: Map<
        string,
        AggregatedBucket & { target: string; source: TrafficTargetSource }
      >
    }
  >()
  const targetMap = new Map<
    string,
    AggregatedBucket & {
      target: string
      source: TrafficTargetSource
      apps: Map<string, number>
    }
  >()

  let totalDownloadRate = 0
  let totalUploadRate = 0
  let totalDownloadBytes = 0
  let totalUploadBytes = 0

  for (const entry of entries) {
    totalDownloadRate += entry.downloadRate
    totalUploadRate += entry.uploadRate
    totalDownloadBytes += entry.downloadBytes
    totalUploadBytes += entry.uploadBytes

    let app = appMap.get(entry.appName)
    if (!app) {
      app = {
        downloadRate: 0,
        uploadRate: 0,
        downloadBytes: 0,
        uploadBytes: 0,
        connections: 0,
        pids: new Set(),
        targets: new Map(),
      }
      appMap.set(entry.appName, app)
    }
    addToBucket(app, entry)
    if (entry.pid > 0) app.pids.add(entry.pid)

    const appTargetKey = `${entry.source}\u{1}${entry.target}`
    let appTarget = app.targets.get(appTargetKey)
    if (!appTarget) {
      appTarget = {
        target: entry.target,
        source: entry.source,
        downloadRate: 0,
        uploadRate: 0,
        downloadBytes: 0,
        uploadBytes: 0,
        connections: 0,
      }
      app.targets.set(appTargetKey, appTarget)
    }
    addToBucket(appTarget, entry)

    const globalTargetKey = `${entry.source}\u{1}${entry.target}`
    let targetBucket = targetMap.get(globalTargetKey)
    if (!targetBucket) {
      targetBucket = {
        target: entry.target,
        source: entry.source,
        downloadRate: 0,
        uploadRate: 0,
        downloadBytes: 0,
        uploadBytes: 0,
        connections: 0,
        apps: new Map(),
      }
      targetMap.set(globalTargetKey, targetBucket)
    }
    addToBucket(targetBucket, entry)
    const prevAppScore = targetBucket.apps.get(entry.appName) ?? 0
    const entryScore =
      entry.downloadRate +
      entry.uploadRate +
      (entry.downloadBytes + entry.uploadBytes) * 1e-6
    targetBucket.apps.set(entry.appName, prevAppScore + entryScore)
  }

  const apps: TrafficApp[] = sortByActivity(
    [...appMap.entries()].map(([name, bucket]) => {
      const targets: TrafficAppTarget[] = sortByActivity(
        [...bucket.targets.values()].map((item) => ({
          target: item.target,
          source: item.source,
          downloadRate: item.downloadRate,
          uploadRate: item.uploadRate,
          downloadBytes: item.downloadBytes,
          uploadBytes: item.uploadBytes,
          connections: item.connections,
        }))
      )
      return {
        name,
        pids: [...bucket.pids].sort((a, b) => a - b),
        downloadRate: bucket.downloadRate,
        uploadRate: bucket.uploadRate,
        downloadBytes: bucket.downloadBytes,
        uploadBytes: bucket.uploadBytes,
        connections: bucket.connections,
        targets,
      }
    })
  )

  const targets: TrafficTarget[] = sortByActivity(
    [...targetMap.values()].map((bucket) => ({
      target: bucket.target,
      source: bucket.source,
      downloadRate: bucket.downloadRate,
      uploadRate: bucket.uploadRate,
      downloadBytes: bucket.downloadBytes,
      uploadBytes: bucket.uploadBytes,
      connections: bucket.connections,
      apps: [...bucket.apps.entries()]
        .sort((left, right) => right[1] - left[1])
        .map(([name]) => name),
    }))
  )

  return {
    response: {
      supported: true,
      sampledAt: input.nowMs,
      rateReady,
      intervalSeconds: elapsedSeconds,
      domainSourceAvailable: input.domainSourceAvailable,
      domainSourceLabel: input.domainSourceLabel,
      refreshIntervalMs: LIVE_REFRESH_INTERVAL_MS,
      notice: input.notice,
      totals: {
        downloadRate: totalDownloadRate,
        uploadRate: totalUploadRate,
        downloadBytes: totalDownloadBytes,
        uploadBytes: totalUploadBytes,
        appCount: apps.length,
        targetCount: targets.length,
        connectionCount: entries.length,
      },
      apps,
      targets,
    },
    nextSample: {
      atMs: input.nowMs,
      sockets: nextSockets,
    },
  }
}

let lastSample: SampleTotals | null = null
let lastResponse: TrafficLiveResponse | null = null
let inFlight: Promise<TrafficLiveResponse> | null = null

const collectLiveTrafficOnce = async (): Promise<TrafficLiveResponse> => {
  const nowMs = Date.now()
  if (process.platform !== "darwin") {
    return {
      supported: false,
      sampledAt: nowMs,
      rateReady: false,
      intervalSeconds: null,
      domainSourceAvailable: false,
      domainSourceLabel: null,
      refreshIntervalMs: LIVE_REFRESH_INTERVAL_MS,
      notice: "当前系统暂不支持进程级实时流量采集（仅 macOS 支持 nettop）。",
      totals: {
        downloadRate: 0,
        uploadRate: 0,
        downloadBytes: 0,
        uploadBytes: 0,
        appCount: 0,
        targetCount: 0,
        connectionCount: 0,
      },
      apps: [],
      targets: [],
    }
  }

  const [sockets, processes, proxyResult] = await Promise.all([
    snapshotSockets(),
    snapshotProcesses().catch((error) => {
      const detail = error instanceof Error ? error.message : String(error)
      logduck.warn(`采集进程详情快照失败：${detail}`, { tag: "traffic" })
      return new Map<number, ProcessDetails>()
    }),
    requestControllerRead("connections")
      .then((res) => ({
        ok: true as const,
        label: res.targetLabel,
        connections: parseProxyConnections(res.value),
      }))
      .catch(() => ({
        ok: false as const,
        label: null,
        connections: [] as ProxyConnection[],
      })),
  ])

  const { response, nextSample } = buildLiveTrafficSnapshot({
    nowMs,
    sockets,
    proxyConnections: proxyResult.connections,
    processes,
    previous: lastSample,
    domainSourceAvailable: proxyResult.ok,
    domainSourceLabel: proxyResult.label,
    notice: proxyResult.ok
      ? null
      : "未检测到本地代理控制器（FlClash），当前仅显示系统连接地址。",
  })
  lastSample = nextSample
  lastResponse = response
  return response
}

/** 按需采集当前实时流量，仅在内存中保留上一帧用于计算速率。 */
export const collectLiveTraffic = async (): Promise<TrafficLiveResponse> => {
  if (
    lastResponse !== null &&
    Date.now() - lastResponse.sampledAt < MIN_SAMPLE_INTERVAL_MS
  ) {
    return lastResponse
  }
  if (inFlight !== null) {
    return inFlight
  }
  inFlight = collectLiveTrafficOnce().finally(() => {
    inFlight = null
  })
  return inFlight
}
