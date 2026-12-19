import type {
  MemoryInfo,
  MemoryPressureLevel,
  ProcessInfo,
} from "@shared/api-contract"
import { useQueryClient } from "@tanstack/react-query"
import {
  dashboardKeys,
  useListeningPorts,
  useMachineOverview,
  useTopProcesses,
} from "@web/features/dashboard/queries"
import {
  type ProcessSortKey,
  useDashboardLocalStore,
} from "@web/features/dashboard/store"
import { useMemo } from "react"

export type MemoryPressure = {
  label: string
  level: MemoryPressureLevel
}

/**
 * 概览页的数据入口。
 *
 * - 远程状态：TanStack Query（机器概览、进程、端口）
 * - 本地共享状态：Zustand（刷新开关、进程表排序）
 * - 派生展示值：这里的 useMemo（排序结果、内存压力）
 */
export const useDashboard = () => {
  const local = useDashboardLocalStore()
  const queryClient = useQueryClient()

  const overviewQuery = useMachineOverview()
  const processesQuery = useTopProcesses()
  const portsQuery = useListeningPorts()

  const processes = useMemo(
    () =>
      sortProcesses(
        processesQuery.data?.processes ?? [],
        local.processSortKey,
        local.processDescending
      ),
    [processesQuery.data, local.processSortKey, local.processDescending]
  )

  const overview = overviewQuery.data ?? null
  const error = overviewQuery.error ?? processesQuery.error ?? portsQuery.error

  return {
    overview,
    loading: overviewQuery.isPending,
    isFetching:
      overviewQuery.isFetching ||
      processesQuery.isFetching ||
      portsQuery.isFetching,
    updatedAt: overviewQuery.dataUpdatedAt,
    refreshIntervalMs: (overview?.refreshIntervalSeconds ?? 3) * 1000,
    processes,
    ports: portsQuery.data?.ports ?? [],
    pressure: overview ? describeMemoryPressure(overview.memory) : null,
    error: error ? (error as Error).message : null,
    processSortKey: local.processSortKey,
    processDescending: local.processDescending,
    setProcessSort: local.setProcessSort,
    paused: local.paused,
    togglePaused: local.togglePaused,
    refresh: () => {
      void queryClient.invalidateQueries({ queryKey: dashboardKeys.all })
    },
  }
}

const sortProcesses = (
  processes: ProcessInfo[],
  key: ProcessSortKey,
  descending: boolean
): ProcessInfo[] => {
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

const describeMemoryPressure = (memory: MemoryInfo): MemoryPressure | null => {
  if (memory.pressureLevel === "high") return { label: "紧张", level: "high" }
  if (memory.pressureLevel === "warn") return { label: "偏高", level: "warn" }
  if (memory.pressureLevel === "ok") return { label: "正常", level: "ok" }
  return null
}
