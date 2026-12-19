import { describeError } from "@shared/format"
import { useQueryClient } from "@tanstack/react-query"
import {
  trafficKeys,
  useKillProcesses,
  useTrafficLive,
} from "@web/features/traffic/queries"
import { useMemo, useRef, useState } from "react"
import { toast } from "sonner"

export type TrafficViewMode = "apps" | "targets"
export type TrafficSortKey =
  | "name"
  | "rate"
  | "downloadRate"
  | "uploadRate"
  | "downloadBytes"
  | "uploadBytes"

export const useTraffic = () => {
  const queryClient = useQueryClient()
  const [paused, setPaused] = useState(false)
  const [viewMode, setViewMode] = useState<TrafficViewMode>("apps")
  const [keyword, setKeyword] = useState("")
  const [activeOnly, setActiveOnly] = useState(false)
  const [sortKey, setSortKey] = useState<TrafficSortKey>("rate")
  const [descending, setDescending] = useState(true)
  const [expandedApps, setExpandedApps] = useState<string[]>([])
  const terminating = useRef(false)

  const liveQuery = useTrafficLive(paused)
  const killMutation = useKillProcesses()
  const data = liveQuery.data ?? null

  const normalizedKeyword = keyword.trim().toLowerCase()

  const toggleSort = (key: TrafficSortKey) => {
    if (key === sortKey) {
      setDescending((prev) => !prev)
      return
    }
    setSortKey(key)
    setDescending(key !== "name")
  }

  const toggleExpanded = (appName: string) => {
    setExpandedApps((prev) =>
      prev.includes(appName)
        ? prev.filter((item) => item !== appName)
        : [...prev, appName]
    )
  }

  const apps = useMemo(() => {
    const source = data?.apps ?? []
    const filtered = source.filter((app) => {
      if (activeOnly && app.downloadRate + app.uploadRate <= 0) return false
      if (!normalizedKeyword) return true
      if (app.name.toLowerCase().includes(normalizedKeyword)) return true
      return app.targets.some((item) =>
        item.target.toLowerCase().includes(normalizedKeyword)
      )
    })
    const factor = descending ? -1 : 1
    return [...filtered].sort((left, right) => {
      if (sortKey === "name") {
        return left.name.localeCompare(right.name) * factor
      }
      const leftVal =
        sortKey === "downloadRate"
          ? left.downloadRate
          : sortKey === "uploadRate"
            ? left.uploadRate
            : sortKey === "downloadBytes"
              ? left.downloadBytes
              : sortKey === "uploadBytes"
                ? left.uploadBytes
                : left.downloadRate + left.uploadRate
      const rightVal =
        sortKey === "downloadRate"
          ? right.downloadRate
          : sortKey === "uploadRate"
            ? right.uploadRate
            : sortKey === "downloadBytes"
              ? right.downloadBytes
              : sortKey === "uploadBytes"
                ? right.uploadBytes
                : right.downloadRate + right.uploadRate
      if (leftVal !== rightVal) return (leftVal - rightVal) * factor
      return (
        (left.downloadBytes +
          left.uploadBytes -
          (right.downloadBytes + right.uploadBytes)) *
        factor
      )
    })
  }, [data?.apps, activeOnly, normalizedKeyword, sortKey, descending])

  const targets = useMemo(() => {
    const source = data?.targets ?? []
    const filtered = source.filter((item) => {
      if (activeOnly && item.downloadRate + item.uploadRate <= 0) return false
      if (!normalizedKeyword) return true
      if (item.target.toLowerCase().includes(normalizedKeyword)) return true
      return item.apps.some((name) =>
        name.toLowerCase().includes(normalizedKeyword)
      )
    })
    const factor = descending ? -1 : 1
    return [...filtered].sort((left, right) => {
      if (sortKey === "name") {
        return left.target.localeCompare(right.target) * factor
      }
      const leftVal =
        sortKey === "downloadRate"
          ? left.downloadRate
          : sortKey === "uploadRate"
            ? left.uploadRate
            : sortKey === "downloadBytes"
              ? left.downloadBytes
              : sortKey === "uploadBytes"
                ? left.uploadBytes
                : left.downloadRate + left.uploadRate
      const rightVal =
        sortKey === "downloadRate"
          ? right.downloadRate
          : sortKey === "uploadRate"
            ? right.uploadRate
            : sortKey === "downloadBytes"
              ? right.downloadBytes
              : sortKey === "uploadBytes"
                ? right.uploadBytes
                : right.downloadRate + right.uploadRate
      if (leftVal !== rightVal) return (leftVal - rightVal) * factor
      return (
        (left.downloadBytes +
          left.uploadBytes -
          (right.downloadBytes + right.uploadBytes)) *
        factor
      )
    })
  }, [data?.targets, activeOnly, normalizedKeyword, sortKey, descending])

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: trafficKeys.all })
  }

  const terminate = async (label: string, pids: number[]): Promise<boolean> => {
    const validPids = pids.filter((pid) => pid > 0)
    if (validPids.length === 0 || terminating.current) return false
    terminating.current = true
    try {
      const result = await killMutation.mutateAsync({ pids: validPids })
      const failed = result.results.filter((item) => !item.succeeded)
      const detail = failed
        .map((item) => `PID ${item.pid} ${item.message}`)
        .join("；")
      if (failed.length === 0) {
        toast.success(`已结束「${label}」的 ${validPids.length} 个进程`)
      } else if (failed.length === result.results.length) {
        toast.error(`结束「${label}」失败：${detail}`)
      } else {
        toast.warning(`结束「${label}」部分完成：${detail}`)
      }
      return true
    } catch (error) {
      toast.error(`结束进程失败：${describeError(error)}`)
      return false
    } finally {
      terminating.current = false
    }
  }

  return {
    data,
    dataUpdatedAt: liveQuery.dataUpdatedAt,
    apps,
    targets,
    isLoading: liveQuery.isPending,
    isFetching: liveQuery.isFetching,
    error: liveQuery.error,
    paused,
    togglePaused: () => setPaused((prev) => !prev),
    viewMode,
    setViewMode,
    keyword,
    setKeyword,
    activeOnly,
    setActiveOnly,
    sortKey,
    descending,
    toggleSort,
    expandedApps,
    isExpanded: (name: string) => expandedApps.includes(name),
    toggleExpanded,
    refresh,
    terminate,
    killBusy: killMutation.isPending,
  }
}
