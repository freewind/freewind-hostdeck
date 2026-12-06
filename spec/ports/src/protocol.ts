/**
 * 端口管理页（Ports）前后端协议 DTO、错误码与同构纯规则（SSOT）。
 *
 * 与真实实现保持严格一致：
 * - `src/shared/api-contract/schemas/ports.ts`
 * - `src/shared/api-contract/routes/ports.ts`
 * - `src/server/ports/scanner.ts` / `process-actions.ts` / `handlers.ts`
 * - `src/web/features/ports/domain.ts` / `store.ts` / `queries.ts` / `usePorts.ts`
 * - `src/web/features/ports/PortsPage/PortFilterBar.tsx` / `PortTable.tsx`
 */

export const PORTS_API_PATHS = {
  bindings: "/api/ports/bindings",
  processesKill: "/api/ports/processes/kill",
} as const

export const PORTS_LIMITS = {
  /** 自动刷新间隔（秒），对应 `REFRESH_INTERVAL_SECONDS = 5`。 */
  refreshIntervalSeconds: 5,
  /** 采集子进程（lsof / ps）单次超时（毫秒）。 */
  commandTimeoutMs: 10_000,
  /** 默认展开端口列表。 */
  defaultExpandedPorts: [5173] as readonly number[],
  /** 结束进程单次允许的 PID 数量上限与 PID 数值上限。 */
  maxKillPids: 64,
  maxPid: 999_999,
} as const

export type PortsErrorCode = "BAD_REQUEST" | "UNAUTHORIZED" | "INTERNAL_ERROR"

export type PortsApiError = {
  readonly message: string
}

export type PortProtocol = "TCP" | "UDP"
export type PortFamily = "IPv4" | "IPv6"
export type PortState = "LISTEN" | "ESTABLISHED" | "UDP"

export type PortBinding = {
  readonly key: string
  readonly port: number
  readonly protocol: PortProtocol
  readonly family: PortFamily
  readonly address: string
  readonly peer: string | null
  readonly state: PortState
  readonly pid: number
  readonly processName: string
  readonly user: string
  readonly startedBy: string
  readonly command: string
  readonly cwd: string
  readonly startedAt: number
}

export type PortBindingsResponse = {
  readonly bindings: readonly PortBinding[]
}

export type KillPortProcessesBody = {
  readonly port: number
  readonly pids: readonly number[]
}

export type KillPortProcessResult = {
  readonly pid: number
  readonly succeeded: boolean
  readonly message: string
}

export type KillPortProcessesResponse = {
  readonly results: readonly KillPortProcessResult[]
}

export type PortCategory = "dev" | "database" | "proxy" | "system" | "app"

export type PortService = {
  readonly label: string
  readonly category: PortCategory
}

export type PortGroup = {
  readonly port: number
  readonly service: PortService
  readonly category: PortCategory
  readonly exposed: boolean
  readonly protocols: readonly PortProtocol[]
  readonly addresses: readonly string[]
  readonly processNames: readonly string[]
  readonly pids: readonly number[]
  readonly starters: readonly string[]
  readonly state: PortState
  readonly bindings: readonly PortBinding[]
}

export type PortView =
  | "all"
  | "listening"
  | "connected"
  | "exposed"
  | PortCategory

export const PORT_VIEWS: readonly {
  readonly key: PortView
  readonly label: string
}[] = [
  { key: "all", label: "全部端口" },
  { key: "listening", label: "监听中" },
  { key: "connected", label: "已建立连接" },
  { key: "exposed", label: "对外暴露" },
  { key: "dev", label: "开发服务" },
  { key: "database", label: "数据库" },
  { key: "proxy", label: "代理 / 网关" },
  { key: "system", label: "系统进程" },
  { key: "app", label: "其他应用" },
] as const

export type PortProtocolFilter = "all" | PortProtocol
export type PortScopeFilter = "all" | "listening" | "connected"
export type PortExposureFilter = "all" | "local" | "exposed"
export type PortSortKey = "port" | "service" | "processCount"

export type PortTotals = {
  readonly listening: number
  readonly connected: number
  readonly exposed: number
  readonly processCount: number
  readonly bindings: number
}

export type PortKillOutcome = {
  readonly port: number
  readonly killed: number
  readonly skipped: number
  readonly severity: "success" | "warning"
  readonly summaryText: string
}

const KNOWN_SERVICES: Readonly<Record<number, PortService>> = {
  22: { label: "SSH 远程登录", category: "system" },
  443: { label: "HTTPS 出站连接", category: "system" },
  3000: { label: "Next.js 开发服务", category: "dev" },
  5173: { label: "Vite 开发服务", category: "dev" },
  5353: { label: "mDNSResponder 服务发现", category: "system" },
  5432: { label: "PostgreSQL", category: "database" },
  6006: { label: "Storybook", category: "dev" },
  6379: { label: "Redis", category: "database" },
  7265: { label: "Raycast 本地接口", category: "app" },
  7878: { label: "Freewind Remote Shell", category: "app" },
  7880: { label: "Freewind Lan Chat", category: "app" },
  7890: { label: "FlClash 混合代理", category: "proxy" },
  7897: { label: "Clash 混合代理", category: "proxy" },
  8443: { label: "Caddy HTTPS", category: "proxy" },
  8765: { label: "Freewind Server", category: "app" },
  9090: { label: "FlClash 控制接口", category: "proxy" },
  9097: { label: "Clash 控制接口", category: "proxy" },
  18789: { label: "Paseo Daemon", category: "app" },
  33333: { label: "Node 临时服务", category: "dev" },
  39393: { label: "Freewind Lan Chat 传输", category: "app" },
  56574: { label: "LANDrop 传输", category: "app" },
  63040: { label: "Clash 内核内部端口", category: "proxy" },
}

/** 自动刷新间隔（毫秒），关闭自动刷新时返回 null。 */
export const portsPollMs = (autoRefresh: boolean): number | null =>
  autoRefresh ? PORTS_LIMITS.refreshIntervalSeconds * 1000 : null

/** 常见端口用途识别（不断言实测服务，只作为提示）。 */
export const describePort = (port: number): PortService => {
  const known = KNOWN_SERVICES[port]
  if (known) {
    return { ...known, label: `通常为 ${known.label}` }
  }
  if (port < 1024) return { label: "系统保留端口", category: "system" }
  return { label: "未识别服务", category: "app" }
}

/** 监听地址是通配符即为「对外暴露」，回环地址为「仅本机」。 */
export const isExposedAddress = (address: string): boolean =>
  address === "*" ||
  address.startsWith("0.0.0.0") ||
  address.startsWith("[::]") ||
  address.startsWith("::")

/** 1. 套接字层前置过滤（在聚合分组之前执行，与 `usePorts.ts` 一致）。 */
export const filterBindingsByScopeAndProtocol = (
  bindings: readonly PortBinding[],
  scope: PortScopeFilter,
  protocol: PortProtocolFilter
): readonly PortBinding[] =>
  bindings.filter((item) => {
    if (scope === "listening" && item.state !== "LISTEN") return false
    if (scope === "connected" && item.state !== "ESTABLISHED") return false
    if (protocol !== "all" && item.protocol !== protocol) return false
    return true
  })

/** 2. 按端口聚合多条套接字绑定为 PortGroup。 */
export const buildPortGroups = (
  bindings: readonly PortBinding[]
): readonly PortGroup[] => {
  const byPort = new Map<number, PortBinding[]>()
  for (const item of bindings) {
    const list = byPort.get(item.port)
    if (list) {
      list.push(item)
    } else {
      byPort.set(item.port, [item])
    }
  }

  return [...byPort.entries()].map(([port, items]) => {
    const service = describePort(port)
    const fallbackState = items[0]?.state ?? "LISTEN"
    return {
      port,
      service,
      category: service.category,
      exposed: items.some(
        (item) => item.state === "LISTEN" && isExposedAddress(item.address)
      ),
      protocols: [...new Set(items.map((item) => item.protocol))],
      addresses: [...new Set(items.map((item) => item.address))],
      processNames: [...new Set(items.map((item) => item.processName))],
      pids: [...new Set(items.map((item) => item.pid))],
      starters: [...new Set(items.map((item) => item.startedBy))],
      state: items.some((item) => item.state === "LISTEN")
        ? "LISTEN"
        : fallbackState,
      bindings: items,
    }
  })
}

/** 3. 关键词搜索（端口、常见用途、进程名、命令或工作目录）。 */
export const searchPortGroups = (
  groups: readonly PortGroup[],
  search: string
): readonly PortGroup[] => {
  const keyword = search.trim().toLowerCase()
  if (!keyword) return groups
  return groups.filter(
    (group) =>
      String(group.port).includes(keyword) ||
      group.service.label.toLowerCase().includes(keyword) ||
      group.processNames.some((name) => name.toLowerCase().includes(keyword)) ||
      group.bindings.some(
        (item) =>
          item.command.toLowerCase().includes(keyword) ||
          item.cwd.toLowerCase().includes(keyword)
      )
  )
}

export const matchesPortView = (group: PortGroup, view: PortView): boolean => {
  switch (view) {
    case "all":
      return true
    case "listening":
      return group.state === "LISTEN"
    case "connected":
      return group.state === "ESTABLISHED"
    case "exposed":
      return group.exposed
    default:
      return group.category === view
  }
}

export const matchesPortExposure = (
  group: PortGroup,
  exposure: PortExposureFilter
): boolean => {
  if (exposure === "exposed") return group.exposed
  if (exposure === "local") return !group.exposed
  return true
}

/** 4. 结合快捷视图与暴露范围筛选分组。 */
export const filterPortGroups = (
  searchedGroups: readonly PortGroup[],
  view: PortView,
  exposure: PortExposureFilter
): readonly PortGroup[] =>
  searchedGroups.filter(
    (group) =>
      matchesPortView(group, view) && matchesPortExposure(group, exposure)
  )

/** 计算快捷视图实时计数（跟随当前搜索词与暴露范围筛选）。 */
export const computePortViewCounts = (
  searchedGroups: readonly PortGroup[],
  exposure: PortExposureFilter
): Readonly<Record<PortView, number>> => {
  const counts: Record<PortView, number> = {
    all: 0,
    listening: 0,
    connected: 0,
    exposed: 0,
    dev: 0,
    database: 0,
    proxy: 0,
    system: 0,
    app: 0,
  }
  for (const item of PORT_VIEWS) {
    counts[item.key] = searchedGroups.filter(
      (group) =>
        matchesPortView(group, item.key) && matchesPortExposure(group, exposure)
    ).length
  }
  return counts
}

/** 汇总页头与页脚统计指标。 */
export const computePortTotals = (
  groups: readonly PortGroup[]
): PortTotals => ({
  listening: groups.filter((group) => group.state === "LISTEN").length,
  connected: groups.filter((group) => group.state === "ESTABLISHED").length,
  exposed: groups.filter((group) => group.exposed).length,
  processCount: new Set(groups.flatMap((group) => group.pids)).size,
  bindings: groups.reduce((sum, group) => sum + group.bindings.length, 0),
})

/** 切换新排序列时的默认降序标志：端口默认升序（false），其余默认降序（true）。 */
export const defaultDescendingForPortSortKey = (key: PortSortKey): boolean =>
  key !== "port"

/** 表格分组排序（与 `PortTable.tsx` 一致）。 */
export const sortPortGroups = (
  groups: readonly PortGroup[],
  sortKey: PortSortKey,
  descending: boolean
): readonly PortGroup[] => {
  const factor = descending ? -1 : 1
  return [...groups].sort((left, right) => {
    if (sortKey === "port") return (left.port - right.port) * factor
    if (sortKey === "processCount") {
      return (left.pids.length - right.pids.length) * factor
    }
    return left.service.label.localeCompare(right.service.label) * factor
  })
}

/** 手机端筛选条折叠时的摘要文案（与 `PortFilterBar.tsx` 一致）。 */
export const activeFilterSummary = (
  protocol: PortProtocolFilter,
  scope: PortScopeFilter,
  exposure: PortExposureFilter
): string => {
  const active: string[] = []
  if (protocol !== "all") active.push(protocol)
  if (scope === "listening") active.push("仅监听")
  if (scope === "connected") active.push("仅连接")
  if (exposure === "local") active.push("仅本机")
  if (exposure === "exposed") active.push("对外暴露")
  return active.length === 0 ? "未设置筛选条件" : active.join(" · ")
}

/**
 * 结束端口进程结果汇总（与 `usePorts.ts` 一致）：
 * `skipped = requestedPids.length - killed`，存在跳过项时按 `warning` 提示。
 */
export const summarizePortKillResults = (
  port: number,
  requestedPids: readonly number[],
  results: readonly KillPortProcessResult[]
): PortKillOutcome => {
  const killed = results.filter((item) => item.succeeded).length
  const skipped = Math.max(0, requestedPids.length - killed)
  return {
    port,
    killed,
    skipped,
    severity: skipped > 0 ? "warning" : "success",
    summaryText: `端口 ${port}：已结束 ${killed} 个进程，${skipped} 个跳过`,
  }
}

export type ParsedSocketEndpoint = {
  readonly address: string
  readonly port: number
  readonly family: PortFamily
}

/** 解析 `127.0.0.1:8080`、`*:443`、`[::1]:8080`；无数字端口返回 null。 */
export const parseLsofEndpoint = (
  text: string
): ParsedSocketEndpoint | null => {
  const index = text.lastIndexOf(":")
  if (index <= 0) return null
  const portText = text.slice(index + 1)
  if (!/^\d+$/.test(portText)) return null
  const port = Number(portText)
  if (port <= 0) return null
  const address = text.slice(0, index)
  return { address, port, family: address.startsWith("[") ? "IPv6" : "IPv4" }
}

export type ParsedLsofSocketRow = {
  readonly pid: number
  readonly processName: string
  readonly user: string
  readonly fd: string
  readonly family: PortFamily | null
  readonly protocol: PortProtocol
  readonly name: string
  readonly state: string | null
}

/** 解析 `lsof -nP -iTCP -iUDP -FpcLnPTt` 字段流（与 `scanner.ts` 一致）。 */
export const parseLsofFieldStream = (
  output: string
): readonly ParsedLsofSocketRow[] => {
  const rows: ParsedLsofSocketRow[] = []
  let currentProcess: { pid: number; name: string; user: string } | null = null
  let currentSocket: {
    fd: string
    family: PortFamily | null
    protocol: PortProtocol
    name: string
    state: string | null
  } | null = null

  const flush = (): void => {
    if (currentProcess && currentSocket?.name) {
      rows.push({
        pid: currentProcess.pid,
        processName: currentProcess.name,
        user: currentProcess.user,
        fd: currentSocket.fd,
        family: currentSocket.family,
        protocol: currentSocket.protocol,
        name: currentSocket.name,
        state: currentSocket.state,
      })
    }
    currentSocket = null
  }

  for (const line of output.split("\n")) {
    if (line.length === 0) continue
    const tag = line[0]
    const value = line.slice(1)
    if (tag === "p") {
      flush()
      currentProcess = { pid: Number(value), name: "", user: "" }
      continue
    }
    if (tag === "c") {
      if (currentProcess) currentProcess.name = value
      continue
    }
    if (tag === "L") {
      if (currentProcess) currentProcess.user = value
      continue
    }
    if (tag === "f") {
      flush()
      currentSocket = {
        fd: value,
        family: null,
        protocol: "TCP",
        name: "",
        state: null,
      }
      continue
    }
    if (!currentSocket) continue
    if (tag === "P") {
      currentSocket.protocol = value === "UDP" ? "UDP" : "TCP"
    } else if (tag === "t") {
      currentSocket.family = value === "IPv6" ? "IPv6" : "IPv4"
    } else if (tag === "n") {
      currentSocket.name = value
    } else if (tag === "T" && value.startsWith("ST=")) {
      currentSocket.state = value.slice(3)
    }
  }
  flush()

  return rows.filter((row) => Number.isInteger(row.pid) && row.pid > 0)
}
