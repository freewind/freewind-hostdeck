/**
 * 概览页（Dashboard）前后端协议 DTO、错误码与同构纯规则（SSOT）。
 *
 * 与真实实现保持严格一致：
 * - `src/shared/api-contract/schemas/dashboard.ts`
 * - `src/shared/api-contract/routes/dashboard.ts`
 * - `src/server/dashboard/handlers.ts`
 * - `src/web/features/dashboard/queries.ts` / `useDashboard.ts` / `DashboardPage.tsx`
 */

export const DASHBOARD_API_PATHS = {
  overview: "/api/dashboard/overview",
  processes: "/api/dashboard/processes",
  ports: "/api/dashboard/ports",
} as const

/** 服务端返回的默认自动刷新秒数，也是前端未就绪时的兜底秒数。 */
export const OVERVIEW_REFRESH_INTERVAL_SECONDS = 3 as const
export const FALLBACK_OVERVIEW_REFRESH_SECONDS = 3 as const

/** 概览页各查询的固定配额与轮询间隔。 */
export const DASHBOARD_LIMITS = {
  /** 概览页进程表请求的默认条数。 */
  defaultProcessLimit: 6,
  /** `GET /api/dashboard/processes?limit=` 允许的最小值。 */
  minProcessLimit: 1,
  /** `GET /api/dashboard/processes?limit=` 允许的最大值。 */
  maxProcessLimit: 50,
  /** 端口摘要卡最多展示的条目数（完整列表跳转端口管理页）。 */
  portSummaryLimit: 6,
  /** Top 进程查询轮询间隔（毫秒）。 */
  processesPollMs: 3_000,
  /** 监听端口查询轮询间隔（毫秒）。 */
  portsPollMs: 5_000,
  /** 服务端磁盘卷内存缓存 TTL（毫秒）。 */
  diskCacheTtlMs: 10_000,
  /** 服务端监听端口内存缓存 TTL（毫秒）。 */
  portsCacheTtlMs: 5_000,
  /** 服务端每核 CPU 占用率两次采样的最小间隔（毫秒）。 */
  cpuSampleMinGapMs: 800,
  /** 服务端首次 CPU 采样等待间隔（毫秒）。 */
  cpuInitialSampleDelayMs: 200,
} as const

export type DashboardErrorCode =
  | "BAD_REQUEST"
  | "UNAUTHORIZED"
  | "INTERNAL_ERROR"

export type DashboardApiError = {
  readonly message: string
}

export type SystemInfo = {
  readonly hostname: string
  readonly model: string
  readonly chip: string
  readonly osVersion: string
  readonly uptimeSeconds: number
  readonly userCount: number
}

export type CpuInfo = {
  readonly loadAverage: readonly number[]
  readonly coreCount: number
  readonly coreUsage: readonly number[]
}

export type MemoryInfo = {
  readonly total: number
  readonly used: number
  readonly wired: number
  readonly compressed: number
  readonly free: number
  readonly swapTotal: number
  readonly swapUsed: number
}

export type DiskVolume = {
  readonly name: string
  readonly mount: string
  readonly total: number
  readonly used: number
  readonly free: number
}

export type NetworkInfo = {
  readonly interfaceName: string
  readonly address: string
  readonly downloadRate: number
  readonly uploadRate: number
  readonly totalDown: number
  readonly totalUp: number
}

/** 整机快照（sampledAt 为毫秒时间戳）。 */
export type MachineOverview = {
  readonly sampledAt: number
  readonly system: SystemInfo
  readonly cpu: CpuInfo
  readonly memory: MemoryInfo
  readonly disk: readonly DiskVolume[]
  readonly network: NetworkInfo
}

/** `GET /api/dashboard/overview` 200 响应。 */
export type DashboardOverview = MachineOverview & {
  readonly refreshIntervalSeconds: number
}

export type ProcessInfo = {
  readonly pid: number
  readonly name: string
  readonly user: string
  readonly cpu: number
  readonly memory: number
  readonly command: string
}

export type PortInfo = {
  readonly port: number
  readonly process: string
  readonly pid: number
  readonly address: string
}

/** `GET /api/dashboard/processes` 入参。 */
export type ProcessesQuery = {
  readonly limit: number
}

/** `GET /api/dashboard/processes` 200 响应。 */
export type ProcessesResponse = {
  readonly processes: readonly ProcessInfo[]
}

/** `GET /api/dashboard/ports` 200 响应。 */
export type PortsResponse = {
  readonly ports: readonly PortInfo[]
}

export type ProcessSortKey = "name" | "cpu" | "memory"

export type MemoryPressureLevel = "ok" | "warn" | "high"

export type MemoryPressure = {
  readonly label: "正常" | "偏高" | "紧张"
  readonly level: MemoryPressureLevel
}

/**
 * 概览轮询间隔（毫秒）：优先遵循服务端返回的 `refreshIntervalSeconds`，
 * 尚未拿到响应或非正数时退回兜底间隔（3 秒）。
 */
export const overviewPollMs = (
  refreshIntervalSeconds: number | undefined
): number => {
  const seconds =
    typeof refreshIntervalSeconds === "number" &&
    Number.isFinite(refreshIntervalSeconds) &&
    refreshIntervalSeconds > 0
      ? refreshIntervalSeconds
      : FALLBACK_OVERVIEW_REFRESH_SECONDS
  return seconds * 1000
}

/** 校验并规整 `limit` 查询参数（整数 1..50，非法时回落默认值 6）。 */
export const normalizeProcessLimit = (limit: number | undefined): number => {
  if (typeof limit !== "number" || !Number.isFinite(limit)) {
    return DASHBOARD_LIMITS.defaultProcessLimit
  }
  const integer = Math.trunc(limit)
  if (integer < DASHBOARD_LIMITS.minProcessLimit) {
    return DASHBOARD_LIMITS.minProcessLimit
  }
  if (integer > DASHBOARD_LIMITS.maxProcessLimit) {
    return DASHBOARD_LIMITS.maxProcessLimit
  }
  return integer
}

/** 比例换算为 0..100 的百分比，total <= 0 时固定返回 0。 */
export const clampPercentRatio = (value: number, total: number): number =>
  total <= 0 ? 0 : Math.max(0, Math.min(100, (value / total) * 100))

/** Swap 使用率超过 70% 时高亮告警。 */
export const isSwapTight = (used: number, total: number): boolean =>
  total > 0 && used / total > 0.7

/**
 * 内存压力三级判定：
 * - `usage = (used + wired + compressed) / total`（total <= 0 视为 0）
 * - `swap = swapTotal > 0 ? swapUsed / swapTotal : 0`
 * - `usage > 0.85 || swap > 0.85` -> 紧张 (`high`)
 * - `usage > 0.7 || swap > 0.6` -> 偏高 (`warn`)
 * - 其余 -> 正常 (`ok`)
 */
export const describeMemoryPressure = (memory: MemoryInfo): MemoryPressure => {
  const usage =
    memory.total > 0
      ? (memory.used + memory.wired + memory.compressed) / memory.total
      : 0
  const swap = memory.swapTotal > 0 ? memory.swapUsed / memory.swapTotal : 0
  if (usage > 0.85 || swap > 0.85) return { label: "紧张", level: "high" }
  if (usage > 0.7 || swap > 0.6) return { label: "偏高", level: "warn" }
  return { label: "正常", level: "ok" }
}

/** 概览页 Top 进程排序（与 `useDashboard.ts` 同构）。 */
export const sortDashboardProcesses = (
  processes: readonly ProcessInfo[],
  key: ProcessSortKey,
  descending: boolean
): readonly ProcessInfo[] => {
  const factor = descending ? -1 : 1
  return [...processes].sort((left, right) => {
    if (key === "name") {
      return left.name.localeCompare(right.name) * factor
    }
    const leftValue = key === "cpu" ? left.cpu : left.memory
    const rightValue = key === "cpu" ? right.cpu : right.memory
    return (leftValue - rightValue) * factor
  })
}

/** 端口卡仅展示摘要前 N 条（默认 6 条）。 */
export const slicePortSummary = (
  ports: readonly PortInfo[],
  limit: number = DASHBOARD_LIMITS.portSummaryLimit
): readonly PortInfo[] => ports.slice(0, Math.max(0, Math.trunc(limit)))

/** 监听地址展示转换：`*` 显示为「所有网卡」。 */
export const formatPortAddress = (address: string): string =>
  address === "*" ? "所有网卡" : address

/** 开机时长格式：`X 天 Y 小时 Z 分`。 */
export const formatDashboardDuration = (seconds: number): string => {
  const safe = Math.max(0, Math.floor(seconds))
  const days = Math.floor(safe / 86400)
  const hours = Math.floor((safe % 86400) / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  return `${days} 天 ${hours} 小时 ${minutes} 分`
}
