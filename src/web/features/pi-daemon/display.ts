import type { PiDaemonProcessInfo } from "@shared/api-contract"
import { formatTimestamp } from "@shared/format"

/** 把启动时间（毫秒）换算成中文运行时长。 */
export const formatUptime = (
  startedAtMs: number,
  nowMs = Date.now()
): string => {
  const seconds = Math.max(0, Math.floor((nowMs - startedAtMs) / 1000))
  if (seconds < 60) return `${seconds} 秒`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} 分钟`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时 ${minutes % 60} 分`
  return `${Math.floor(hours / 24)} 天 ${hours % 24} 小时`
}

export const formatStartedAt = (startedAtMs: number): string =>
  formatTimestamp(Math.floor(startedAtMs / 1000))

export const prettyJson = (value: unknown): string => {
  try {
    return JSON.stringify(value, null, 2) ?? String(value)
  } catch {
    return String(value)
  }
}

export type ProcessStatusFilter = "all" | "alive" | "exited"

export const PROCESS_STATUS_FILTERS: readonly {
  key: ProcessStatusFilter
  label: string
}[] = [
  { key: "all", label: "全部" },
  { key: "alive", label: "运行中" },
  { key: "exited", label: "已退出" },
]

export const matchesProcessQuery = (
  process: PiDaemonProcessInfo,
  keyword: string
): boolean => {
  const needle = keyword.trim().toLowerCase()
  if (needle === "") return true
  return (
    process.cwd.toLowerCase().includes(needle) ||
    process.sessionId.toLowerCase().includes(needle) ||
    process.id.toLowerCase().includes(needle)
  )
}

export const filterProcesses = (
  processes: readonly PiDaemonProcessInfo[],
  keyword: string,
  status: ProcessStatusFilter
): PiDaemonProcessInfo[] =>
  processes.filter((process) => {
    if (status === "alive" && !process.alive) return false
    if (status === "exited" && process.alive) return false
    return matchesProcessQuery(process, keyword)
  })

/** 详情页事件展示上限：先看最近事件，避免一次渲染上万个 JSON 块卡死页面。 */
export const EVENT_DISPLAY_LIMIT = 50
