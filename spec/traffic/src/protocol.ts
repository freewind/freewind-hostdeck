/**
 * 流量监控页（Traffic）前后端协议 DTO、错误码与同构纯规则（SSOT）。
 *
 * 与真实实现保持严格一致：
 * - `src/shared/api-contract/schemas/traffic.ts`
 * - `src/shared/api-contract/routes/traffic.ts`
 * - `src/shared/api-contract/schemas/common.ts`
 * - `src/server/traffic/identity.ts` / `nettop.ts` / `inspector.ts` / `ports.ts` / `service.ts`
 * - `src/web/features/traffic/queries.ts` / `store.ts` / `useTraffic.ts` / `ProcessTable.tsx`
 */

import type { TrafficSavedBy } from "./storage"

export const TRAFFIC_API_PATHS = {
  status: "/api/traffic/status",
  snapshots: "/api/traffic/snapshots",
  snapshotsMerge: "/api/traffic/snapshots/merge",
  groups: "/api/traffic/groups",
  processesKill: "/api/traffic/processes/kill",
} as const

export const TRAFFIC_TASK_KINDS = {
  save: "traffic_snapshot_save",
  merge: "traffic_snapshot_merge",
  delete: "traffic_snapshot_delete",
} as const

export const TRAFFIC_TASK_TARGET = "traffic:snapshots" as const

export const TRAFFIC_TASK_REQUEST_ID_HEADER = "x-task-request-id" as const

/** 快照列表里的「实时」项 ID。 */
export const REALTIME_SNAPSHOT_ID = "realtime" as const

/** 默认忽略的代理进程名（经代理流量会重复记在代理进程名下）。 */
export const IGNORED_PROXY_NAMES: readonly string[] = [
  "FlClash",
  "FlClashCore",
  "flclash",
  "verge-mihomo",
  "clash-verge",
  "clash",
  "mihomo",
] as const

export const TRAFFIC_LIMITS = {
  /** 后台采样周期（秒）。 */
  sampleIntervalSeconds: 1,
  /** 状态未就绪时的兜底轮询秒数。 */
  fallbackIntervalSeconds: 1,
  /** 实时进程明细轮询间隔（毫秒），含 ps + lsof，严禁跟随时序降到 1 秒。 */
  realtimeDetailsRefreshMs: 5_000,
  /** 进程明细默认展开组。 */
  defaultExpandedNames: ["node"] as readonly string[],
  /** `lsof` 单批最大 PID 数与命令超时。 */
  portBatchSize: 128,
  portCommandTimeoutMs: 5_000,
  /** `processLabel` 细分标识最大长度（超出末尾加 `…`）。 */
  maxLabelDetailLength: 32,
  /** 结束进程单次允许的 PID 数量上限。 */
  maxKillPids: 64,
} as const

export type TrafficErrorCode =
  | "BAD_REQUEST"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "INTERNAL_ERROR"

export type TrafficExecutionStatus = "not_started" | "failed" | "unknown"

export type TrafficApiError = {
  readonly message: string
  readonly executionStatus?: TrafficExecutionStatus
}

export type TrafficChild = {
  readonly label: string
  readonly scriptName: string
  readonly parent: string
  readonly pids: readonly number[]
  readonly ports: readonly number[]
  /** true 运行中，false 已退出，null 表示存活状态未知（进程表采集失败）。 */
  readonly running: boolean | null
  readonly bytesIn: number
  readonly bytesOut: number
  readonly command: string
}

export type TrafficGroup = {
  readonly name: string
  readonly bytesIn: number
  readonly bytesOut: number
  readonly children: readonly TrafficChild[]
}

export type TrafficSnapshot = {
  readonly id: string
  readonly savedAt: number
  readonly fromAt: number
  readonly toAt: number
  readonly rangeText: string
  readonly savedBy: TrafficSavedBy
  readonly bytesIn: number
  readonly bytesOut: number
  readonly groups: readonly TrafficGroup[]
}

export type TrafficStatus = {
  readonly running: boolean
  readonly intervalSeconds: number
  readonly sampledAt: number | null
  readonly downloadRate: number
  readonly uploadRate: number
}

export type TrafficSnapshotsResponse = {
  readonly snapshots: readonly TrafficSnapshot[]
}

export type TrafficGroupsQuery = {
  readonly ids?: readonly string[]
  readonly realtime?: "1"
}

export type TrafficGroupsResponse = {
  readonly scope: string
  readonly groups: readonly TrafficGroup[]
}

export type MergeSnapshotsBody = {
  readonly ids: readonly string[]
}

export type DeleteSnapshotsQuery = {
  readonly ids: readonly string[]
}

export type SnapshotSaveResult = {
  readonly snapshotId: string
  readonly rangeText: string
}

export type SnapshotMutationResult = {
  readonly snapshotIds: readonly string[]
}

export type TrafficTaskAccepted = {
  readonly taskId: string
  readonly kind: string
  readonly status: "running"
  readonly startedAt: number
}

export type KillProcessesBody = {
  readonly pids: readonly number[]
  readonly force?: boolean
}

export type KillProcessResult = {
  readonly pid: number
  readonly succeeded: boolean
  readonly message: string
}

export type KillProcessesResponse = {
  readonly results: readonly KillProcessResult[]
}

export type TrafficTotals = {
  readonly bytesIn: number
  readonly bytesOut: number
  readonly total: number
  readonly processCount: number
}

export type TrafficSortKey = "name" | "bytesIn" | "bytesOut" | "total"

export type TrafficKillOutcomeSeverity = "success" | "partial" | "error"

export type TrafficKillOutcome = {
  readonly severity: TrafficKillOutcomeSeverity
  readonly succeededCount: number
  readonly failedCount: number
  readonly detail: string
}

/**
 * 状态查询轮询间隔（毫秒）：跟随服务端 `intervalSeconds`，
 * 未就绪或非正数时退回兜底 1 秒（1000ms）。
 */
export const statusPollMs = (intervalSeconds: number | undefined): number => {
  const seconds =
    typeof intervalSeconds === "number" &&
    Number.isFinite(intervalSeconds) &&
    intervalSeconds > 0
      ? intervalSeconds
      : TRAFFIC_LIMITS.fallbackIntervalSeconds
  return seconds * 1000
}

/** 选中列表为空或包含 `realtime` 即视为实时模式（对应 `useTrafficGroups`）。 */
export const isRealtimeSelection = (selectedIds: readonly string[]): boolean =>
  selectedIds.length === 0 || selectedIds.includes(REALTIME_SNAPSHOT_ID)

/** 过滤被忽略的代理进程组，保持其余组顺序不变。 */
export const filterIgnoredProxyGroups = (
  groups: readonly TrafficGroup[],
  ignoreProxy: boolean
): readonly TrafficGroup[] =>
  ignoreProxy
    ? groups.filter((item) => !IGNORED_PROXY_NAMES.includes(item.name))
    : groups

/** 汇总可见分组的入站/出站/总流量及进程分组数（`processCount` 为分组数）。 */
export const computeTrafficTotals = (
  groups: readonly TrafficGroup[]
): TrafficTotals =>
  groups.reduce<TrafficTotals>(
    (accumulator, item) => ({
      bytesIn: accumulator.bytesIn + item.bytesIn,
      bytesOut: accumulator.bytesOut + item.bytesOut,
      total: accumulator.total + item.bytesIn + item.bytesOut,
      processCount: accumulator.processCount + 1,
    }),
    { bytesIn: 0, bytesOut: 0, total: 0, processCount: 0 }
  )

/**
 * 分组存活状态推导（与 `ProcessTable.tsx` 一致）：
 * 任一子项 `running === true` → `true`；
 * 否则若任一子项 `running === null` → `null`（状态未知）；
 * 否则 → `false`（已退出）。
 */
export const computeGroupRunning = (
  children: readonly TrafficChild[]
): boolean | null => {
  if (children.some((item) => item.running === true)) return true
  if (children.some((item) => item.running === null)) return null
  return false
}

/** 分组内所有子项的去重端口列表（保留首次出现顺序）。 */
export const computeGroupPorts = (
  children: readonly TrafficChild[]
): readonly number[] => [...new Set(children.flatMap((item) => item.ports))]

/** 分组内所有子项 PID 集合（组行操作仅取 `running === true` 的 PID）。 */
export const collectGroupRunningPids = (
  children: readonly TrafficChild[]
): readonly number[] =>
  children.filter((item) => item.running === true).flatMap((item) => item.pids)

/** 右栏分组排序（与 `ProcessTable.tsx` 同构）。 */
export const sortTrafficGroups = (
  groups: readonly TrafficGroup[],
  sortKey: TrafficSortKey,
  descending: boolean
): readonly TrafficGroup[] => {
  const factor = descending ? -1 : 1
  return [...groups].sort((left, right) => {
    if (sortKey === "name") {
      return left.name.localeCompare(right.name) * factor
    }
    const leftValue =
      sortKey === "bytesIn"
        ? left.bytesIn
        : sortKey === "bytesOut"
          ? left.bytesOut
          : left.bytesIn + left.bytesOut
    const rightValue =
      sortKey === "bytesIn"
        ? right.bytesIn
        : sortKey === "bytesOut"
          ? right.bytesOut
          : right.bytesIn + right.bytesOut
    return (leftValue - rightValue) * factor
  })
}

/** 子行稳定标识：`groupName\u{1}child.label\u{1}child.parent`。 */
export const childRowKey = (
  groupName: string,
  label: string,
  parent: string
): string => `${groupName}\u{1}${label}\u{1}${parent}`

/**
 * 结束进程结果三分语义（与 `useTraffic.ts` 一致）：
 * 全部成功 -> `success`，全部失败 -> `error`，部分失败 -> `partial`。
 */
export const classifyKillOutcome = (
  results: readonly KillProcessResult[]
): TrafficKillOutcome => {
  const failed = results.filter((item) => !item.succeeded)
  const succeededCount = results.length - failed.length
  const detail = failed
    .map((item) => `PID ${item.pid} ${item.message}`)
    .join("；")
  if (failed.length === 0) {
    return {
      severity: "success",
      succeededCount,
      failedCount: 0,
      detail,
    }
  }
  if (failed.length === results.length) {
    return {
      severity: "error",
      succeededCount: 0,
      failedCount: failed.length,
      detail,
    }
  }
  return {
    severity: "partial",
    succeededCount,
    failedCount: failed.length,
    detail,
  }
}

/** 解释器进程名集合与无区分度文件名/目录名（与 `identity.ts` 同构）。 */
const INTERPRETERS = new Set([
  "node",
  "nodejs",
  "bun",
  "deno",
  "python",
  "python3",
  "ruby",
  "perl",
  "php",
  "ts-node",
  "tsx",
])

const GENERIC_FILE_NAMES = new Set([
  "index.js",
  "main.js",
  "cli.js",
  "server.js",
  "app.js",
  "index.mjs",
  "main.mjs",
  "index.cjs",
  "main.cjs",
  "index.ts",
  "main.ts",
])

const GENERIC_DIRECTORY_NAMES = new Set([
  "dist",
  "build",
  "out",
  "lib",
  "libs",
  "bin",
  "src",
  "esm",
  "cjs",
  "release",
  "binaries",
])

const baseName = (value: string): string => value.split("/").pop() ?? value

const splitTokens = (command: string): string[] =>
  command.split(/[\s\t]+/).filter((token) => token.length > 0)

const truncateLabelDetail = (value: string): string =>
  value.length > TRAFFIC_LIMITS.maxLabelDetailLength
    ? `${value.slice(0, TRAFFIC_LIMITS.maxLabelDetailLength - 1)}…`
    : value

const scriptArgument = (command: string): string | null => {
  const parts = splitTokens(command)
  for (let index = 1; index < parts.length; index += 1) {
    const token = parts[index]
    if (!token) continue
    if (
      token.startsWith("-") ||
      token.startsWith('"') ||
      token.startsWith("'")
    ) {
      continue
    }
    return token
  }
  return null
}

const distinguishingName = (scriptPath: string): string | null => {
  const file = baseName(scriptPath)
  if (!file) return null
  if (!GENERIC_FILE_NAMES.has(file.toLowerCase())) return file

  let directory = scriptPath.split("/").slice(0, -1).join("/")
  while (directory.length > 0) {
    const name = baseName(directory)
    if (!GENERIC_DIRECTORY_NAMES.has(name.toLowerCase())) {
      return name
    }
    directory = directory.split("/").slice(0, -1).join("/")
  }
  return file
}

/** 从进程名与命令行推导可读标识（`node · tsserver.js`）。 */
export const processLabel = (name: string, command: string): string => {
  if (!INTERPRETERS.has(name.toLowerCase())) return name

  const argv0 = baseName(splitTokens(command)[0] ?? "")
  if (argv0 && argv0.toLowerCase() !== name.toLowerCase()) {
    return `${name} · ${truncateLabelDetail(argv0)}`
  }

  const script = scriptArgument(command)
  const detail = script ? distinguishingName(script) : null
  return detail ? `${name} · ${truncateLabelDetail(detail)}` : name
}

/** 明细行脚本名抽取：`node · vite.js` -> `vite.js`。 */
export const scriptName = (label: string, name: string): string => {
  const parts = label.split(" · ")
  return parts.length > 1 ? parts.slice(1).join(" · ") : name
}

export type ParsedNettopRow = {
  readonly pid: number
  readonly name: string
  readonly bytesIn: number
  readonly bytesOut: number
}

/** 解析单行 `nettop -l 1 -P -x -J bytes_in,bytes_out -n` 输出。 */
export const parseNettopLine = (line: string): ParsedNettopRow | null => {
  const tokens = line.split(/[\s\t]+/).filter((token) => token.length > 0)
  if (tokens.length < 3) return null

  const bytesOut = Number(tokens[tokens.length - 1])
  const bytesIn = Number(tokens[tokens.length - 2])
  if (!Number.isFinite(bytesIn) || !Number.isFinite(bytesOut)) return null

  const identifier = tokens.slice(0, -2).join(" ")
  const separator = identifier.lastIndexOf(".")
  if (separator <= 0) return null

  const pid = Number(identifier.slice(separator + 1))
  if (!Number.isInteger(pid) || pid <= 0) return null

  return {
    pid,
    name: identifier.slice(0, separator),
    bytesIn,
    bytesOut,
  }
}

/** 从 `lsof` NAME 列抽取本地端口。 */
export const parseLocalPort = (name: string): number | null => {
  const match = /:(\d+)(?:\s|$|->)/.exec(name)
  if (!match) return null
  const port = Number(match[1])
  return Number.isInteger(port) && port > 0 ? port : null
}

/** 校验 `x-task-request-id` 格式（16..64 位 URL 安全字符）。 */
export const isValidTaskRequestId = (value: string): boolean =>
  value.length >= 16 && value.length <= 64 && /^[A-Za-z0-9_-]+$/.test(value)
