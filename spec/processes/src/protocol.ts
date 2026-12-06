/**
 * 进程管理页（Processes）前后端协议 DTO、错误码与同构纯规则（SSOT）。
 *
 * 与真实实现保持严格一致：
 * - `src/shared/api-contract/schemas/processes.ts`
 * - `src/shared/api-contract/schemas/common.ts`
 * - `src/shared/api-contract/routes/processes.ts`
 * - `src/server/processes/collect.ts` / `handlers.ts`
 * - `src/server/common/kill.ts`
 * - `src/web/features/processes/store.ts` / `display.ts` / `useProcesses.ts` / `ProcessTable.tsx`
 */

export const PROCESSES_API_PATHS = {
  list: "/api/processes",
  kill: "/api/processes/kill",
} as const

export const PROCESSES_LIMITS = {
  /** 前端自动刷新间隔（秒）。 */
  refreshIntervalSeconds: 2,
  /** 前端自动刷新间隔（毫秒）。 */
  refreshIntervalMs: 2_000,
  /** 后端全量进程列表内存缓存 TTL（毫秒）。 */
  processCacheTtlMs: 1_500,
  /** 后端线程数统计（`ps -axM`）内存缓存 TTL（毫秒）。 */
  threadCacheTtlMs: 5_000,
  /** 后端监听端口反查（复用 `lsof`）内存缓存 TTL（毫秒）。 */
  portCacheTtlMs: 5_000,
  /** 单次结束进程最少目标数。 */
  killMinPids: 1,
  /** 单次结束进程最多目标数。 */
  killMaxPids: 64,
  /** 单次结束进程允许的最大 PID。 */
  killMaxPid: 999_999,
  /** CPU 占用高亮告警阈值（单核百分比）。 */
  hotCpuThreshold: 20,
  /** 内存概览卡高占比告警阈值（0..1）。 */
  memoryWarningRatio: 0.85,
  /** 网络概览卡进度条满量程（4 MiB/s）。 */
  networkFullScaleBytesPerSec: 4 * 1024 ** 2,
} as const

export type ProcessErrorCode = "BAD_REQUEST" | "UNAUTHORIZED" | "INTERNAL_ERROR"

export type ProcessApiError = {
  readonly message: string
}

/** 进程状态，取自 `ps` 的 STAT 首字母。 */
export type ProcessState =
  | "running"
  | "sleeping"
  | "idle"
  | "stopped"
  | "zombie"

/** 进程归属，由可执行文件路径与父进程推导，仅用于图标与文案。 */
export type ProcessKind = "kernel" | "daemon" | "app" | "helper" | "service"

/** 进程范围筛选。 */
export type ProcessScope = "all" | "mine" | "system" | "ports"

/** 表格列排序键。 */
export type ProcessSortKey =
  | "name"
  | "pid"
  | "cpu"
  | "memory"
  | "threads"
  | "started"

export type ProcessBadgeVariant =
  | "default"
  | "secondary"
  | "outline"
  | "destructive"

export const PROCESS_SCOPES: readonly {
  readonly key: ProcessScope
  readonly label: string
}[] = [
  { key: "all", label: "全部" },
  { key: "mine", label: "我的进程" },
  { key: "system", label: "系统进程" },
  { key: "ports", label: "占用端口" },
]

export const PROCESS_STATE_LABEL: Readonly<Record<ProcessState, string>> = {
  running: "运行中",
  sleeping: "休眠",
  idle: "空闲",
  stopped: "已停止",
  zombie: "僵尸",
}

export const PROCESS_STATE_VARIANT: Readonly<
  Record<ProcessState, ProcessBadgeVariant>
> = {
  running: "default",
  sleeping: "secondary",
  idle: "outline",
  stopped: "destructive",
  zombie: "destructive",
}

export const PROCESS_KIND_LABEL: Readonly<Record<ProcessKind, string>> = {
  kernel: "内核",
  daemon: "系统服务",
  app: "应用",
  helper: "辅助进程",
  service: "后台服务",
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

/** 整机概览（`sampledAt` 为毫秒时间戳）。 */
export type MachineOverview = {
  readonly sampledAt: number
  readonly system: SystemInfo
  readonly cpu: CpuInfo
  readonly memory: MemoryInfo
  readonly disk: readonly DiskVolume[]
  readonly network: NetworkInfo
}

/** 单行进程采样，数值语义与 `ps -axo pid,ppid,user,pcpu,rss,state,etime,args` 对齐。 */
export type ProcessEntry = {
  readonly pid: number
  readonly ppid: number
  readonly name: string
  readonly command: string
  /** 可执行文件路径。 */
  readonly path: string
  readonly user: string
  readonly state: ProcessState
  readonly kind: ProcessKind
  /** 占单个核心的百分比，多线程进程可超过 100。 */
  readonly cpu: number
  readonly memoryBytes: number
  /** 线程数；`ps -axM` 取不到时为 null。 */
  readonly threads: number | null
  /** 正在监听的端口（升序）。 */
  readonly ports: readonly number[]
  /** 启动时刻（epoch 秒）。 */
  readonly startedAt: number
}

/** `GET /api/processes` 200 响应。 */
export type ProcessListResponse = {
  readonly processes: readonly ProcessEntry[]
  readonly overview: MachineOverview
  readonly currentUser: string
}

/** `POST /api/processes/kill` 请求体。 */
export type KillProcessesBody = {
  readonly pids: readonly number[]
  readonly force?: boolean
}

export type KillResult = {
  readonly pid: number
  readonly succeeded: boolean
  readonly message: string
}

/** `POST /api/processes/kill` 200 响应。 */
export type KillProcessesResponse = {
  readonly results: readonly KillResult[]
}

export type KillValidationResult =
  | {
      readonly ok: true
      readonly pids: readonly number[]
      readonly force: boolean
    }
  | { readonly ok: false; readonly message: string }

const STATE_BY_LETTER: Readonly<Record<string, ProcessState>> = {
  R: "running",
  I: "idle",
  T: "stopped",
  Z: "zombie",
}

/** `ps` 的 STAT 首字母映射：R 运行、I 空闲、T 停止、Z 僵尸，其余按休眠处理。 */
export const parseProcessState = (stat: string): ProcessState =>
  STATE_BY_LETTER[stat.slice(0, 1).toUpperCase()] ?? "sleeping"

/** 由可执行文件路径、进程名与父进程 ID 推导进程归属（与 `collect.ts#kindOf` 同构）。 */
export const classifyProcessKind = (
  executable: string,
  name: string,
  ppid: number
): ProcessKind => {
  if (
    name === "kernel_task" ||
    executable.startsWith("/System/Library/Kernels/")
  ) {
    return "kernel"
  }
  if (/Helper/.test(name)) return "helper"
  if (
    executable.startsWith("/Applications/") ||
    executable.startsWith("/System/Applications/")
  ) {
    return "app"
  }
  if (
    executable.startsWith("/opt/homebrew/") ||
    executable.startsWith("/usr/local/")
  ) {
    return "service"
  }
  return ppid === 1 ? "daemon" : "service"
}

/**
 * 解析 `ps` 的 `etime` 文本为秒数：
 * 支持 `DD-HH:MM:SS`（天-时:分:秒）、`HH:MM:SS` 与 `MM:SS`。
 */
export const parseElapsedSeconds = (text: string): number => {
  const [dayText, ...rest] = text.split("-")
  const timeText = rest.length > 0 ? rest.join("-") : dayText
  const parts = timeText.split(":").map((item) => Number(item))
  if (parts.length < 2 || parts.some((item) => !Number.isFinite(item))) {
    return 0
  }
  const seconds = parts.reduce((total, item) => total * 60 + item, 0)
  const days = rest.length > 0 ? Number(dayText) : 0
  return (Number.isFinite(days) ? days : 0) * 86400 + seconds
}

/** 校验 `POST /api/processes/kill` 请求体，对齐 `KillProcessesBodySchema`。 */
export const validateKillProcessesBody = (
  body: KillProcessesBody
): KillValidationResult => {
  if (
    body.pids.length < PROCESSES_LIMITS.killMinPids ||
    body.pids.length > PROCESSES_LIMITS.killMaxPids
  ) {
    return {
      ok: false,
      message: `pids 数量必须在 ${PROCESSES_LIMITS.killMinPids}..${PROCESSES_LIMITS.killMaxPids} 之间`,
    }
  }
  for (const pid of body.pids) {
    if (
      !Number.isInteger(pid) ||
      pid <= 0 ||
      pid > PROCESSES_LIMITS.killMaxPid
    ) {
      return {
        ok: false,
        message: `PID ${String(pid)} 非法：必须为 1..${PROCESSES_LIMITS.killMaxPid} 的整数`,
      }
    }
  }
  return { ok: true, pids: [...body.pids], force: body.force ?? false }
}

/** 服务自身与 `pid <= 1` 属于受保护进程，服务端直接拒绝发送信号。 */
export const isProtectedPid = (pid: number, selfPid: number): boolean =>
  pid <= 1 || pid === selfPid

export const PROTECTED_PID_MESSAGE = "该进程受保护，不能结束" as const
export const KILL_SENT_MESSAGE = "已发送结束信号" as const

const matchesProcessScope = (
  item: ProcessEntry,
  scope: ProcessScope,
  currentUser: string
): boolean => {
  switch (scope) {
    case "all":
      return true
    case "mine":
      return item.user === currentUser
    case "system":
      return item.user !== currentUser
    case "ports":
      return item.ports.length > 0
  }
}

/** 按范围与关键词过滤进程列表（与 `useProcesses.ts` 同构）。 */
export const filterProcesses = (
  processes: readonly ProcessEntry[],
  scope: ProcessScope,
  search: string,
  currentUser: string
): readonly ProcessEntry[] => {
  const keyword = search.trim().toLowerCase()
  return processes.filter((item) => {
    if (!matchesProcessScope(item, scope, currentUser)) return false
    if (keyword === "") return true
    return (
      item.name.toLowerCase().includes(keyword) ||
      item.user.toLowerCase().includes(keyword) ||
      item.command.toLowerCase().includes(keyword) ||
      String(item.pid).includes(keyword) ||
      item.ports.some((port) => String(port).includes(keyword))
    )
  })
}

const compareProcessEntries = (
  left: ProcessEntry,
  right: ProcessEntry,
  sortKey: ProcessSortKey
): number => {
  switch (sortKey) {
    case "name":
      return left.name.localeCompare(right.name)
    case "memory":
      return left.memoryBytes - right.memoryBytes
    case "threads":
      return (left.threads ?? 0) - (right.threads ?? 0)
    case "pid":
      return left.pid - right.pid
    case "started":
      return left.startedAt - right.startedAt
    case "cpu":
      return left.cpu - right.cpu
  }
}

/** 表格切换到新列时的默认排序方向：进程名升序，其余数值列降序。 */
export const defaultDescendingForSortKey = (key: ProcessSortKey): boolean =>
  key !== "name"

/** 按指定列与升降序排序进程（与 `ProcessTable.tsx` 同构）。 */
export const sortProcesses = (
  processes: readonly ProcessEntry[],
  sortKey: ProcessSortKey,
  descending: boolean
): readonly ProcessEntry[] => {
  const sorted = [...processes].sort((left, right) =>
    compareProcessEntries(left, right, sortKey)
  )
  return descending ? sorted.reverse() : sorted
}

/** 单进程内存上限，至少为 1 防止除零。 */
export const computePeakMemoryBytes = (
  processes: readonly ProcessEntry[]
): number => processes.reduce((max, item) => Math.max(max, item.memoryBytes), 1)

/** 整机 CPU 占用：各核占用的算术平均值。 */
export const averageCoreUsage = (coreUsage: readonly number[]): number => {
  if (coreUsage.length === 0) return 0
  return coreUsage.reduce((sum, value) => sum + value, 0) / coreUsage.length
}

/** 把 0..1 比例换算为 0..100 百分数并夹取。 */
export const toPercent = (ratio: number): number =>
  Math.min(100, Math.max(0, ratio * 100))

/** 把秒数写成中文时长：26 秒 / 12 分钟 / 3 小时 5 分 / 6 天 3 小时。 */
export const formatProcessDuration = (seconds: number): string => {
  if (seconds < 60) return `${Math.max(0, Math.floor(seconds))} 秒`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} 分钟`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时 ${minutes % 60} 分`
  return `${Math.floor(hours / 24)} 天 ${hours % 24} 小时`
}

export type KillSummaryFeedback = {
  readonly succeededPids: readonly number[]
  readonly failedPids: readonly number[]
  readonly successMessage: string | null
  readonly errorMessage: string | null
}

/** 汇总批量/单进程结束结果，区分成功与失败原因（与 `useProcesses.ts#terminate` 同构）。 */
export const summarizeKillResults = (
  results: readonly KillResult[],
  namesByPid: Readonly<Record<number, string>>,
  force: boolean
): KillSummaryFeedback => {
  const label = force ? "强制结束" : "结束"
  const done = results.filter((item) => item.succeeded)
  const failed = results.filter((item) => !item.succeeded)

  const successMessage =
    done.length > 0
      ? `已${label} ${done
          .map((item) => `${namesByPid[item.pid] ?? "进程"}（${item.pid}）`)
          .join("、")}`
      : null

  const errorMessage =
    failed.length > 0
      ? failed
          .map(
            (item) =>
              `${namesByPid[item.pid] ?? "进程"}（${item.pid}）：${item.message}`
          )
          .join("；")
      : null

  return {
    succeededPids: done.map((item) => item.pid),
    failedPids: failed.map((item) => item.pid),
    successMessage,
    errorMessage,
  }
}
