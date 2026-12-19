import {
  type CleanupCategory,
  type CleanupDeleteMode,
  type CleanupExecuteResult,
  type CleanupItem,
  type CleanupSizeEntry,
  TASK_KINDS,
} from "@shared/api-contract"
import { executeCleanup, fetchCleanupSizes } from "@shared/client-api"
import { describeError, formatBytes, formatTimestamp } from "@shared/format"
import { cleanupTaskTarget } from "@shared/task-targets"
import { useQueryClient } from "@tanstack/react-query"
import { PageHeader } from "@web/components/custom/PageHeader"
import { Alert, AlertDescription, AlertTitle } from "@web/components/ui/alert"
import { Badge } from "@web/components/ui/badge"
import { Button } from "@web/components/ui/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@web/components/ui/card"
import { Checkbox } from "@web/components/ui/checkbox"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@web/components/ui/empty"
import { Input } from "@web/components/ui/input"
import { Progress } from "@web/components/ui/progress"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@web/components/ui/select"
import { Skeleton } from "@web/components/ui/skeleton"
import { registerTaskCompletion } from "@web/features/tasks/completion"
import { useTaskAction } from "@web/hooks/use-task-action"
import {
  CheckSquare,
  ChevronDown,
  ChevronRight,
  HardDrive,
  LoaderCircle,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  TriangleAlert,
} from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import { CleanupConfirmDialog } from "./CleanupConfirmDialog"
import { cleanupKeys, useCleanupScanQuery } from "./queries"

const SIZE_BATCH_SIZE = 12
const DAY_MS = 24 * 60 * 60 * 1000

type SortMode = "size" | "age" | "name"
type SizeFilter = "all" | "100m" | "1g"
type AgeFilter = "all" | "30d" | "90d"

const formatAgeDays = (mtimeMs: number | null): string => {
  if (mtimeMs === null) return "时间未知"
  const days = Math.floor((Date.now() - mtimeMs) / DAY_MS)
  if (days <= 0) return "今天"
  if (days < 30) return `${days} 天前`
  if (days < 365) return `${Math.floor(days / 30)} 个月前`
  return `${(days / 365).toFixed(1)} 年前`
}

const shortPath = (fullPath: string, homeDir: string): string => {
  if (homeDir && fullPath.startsWith(`${homeDir}/`)) {
    return `~/${fullPath.slice(homeDir.length + 1)}`
  }
  return fullPath
}

export const CleanupPage = () => {
  const queryClient = useQueryClient()
  const scanQuery = useCleanupScanQuery()
  const scanData = scanQuery.data

  // 异步测得的体积表（path -> CleanupSizeEntry）
  const [sizeMap, setSizeMap] = useState<Record<string, CleanupSizeEntry>>({})
  const [measuring, setMeasuring] = useState(false)
  const [measureProgress, setMeasureProgress] = useState<{
    done: number
    total: number
  }>({ done: 0, total: 0 })
  const measureRunRef = useRef(0)

  // 筛选、排序与选择状态
  const [activeCategory, setActiveCategory] = useState<"all" | CleanupCategory>(
    "all"
  )
  const [searchText, setSearchText] = useState("")
  const [sortMode, setSortMode] = useState<SortMode>("size")
  const [sizeFilter, setSizeFilter] = useState<SizeFilter>("all")
  const [ageFilter, setAgeFilter] = useState<AgeFilter>("all")
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(
    () => new Set()
  )
  const [collapsedCategories, setCollapsedCategories] = useState<
    Set<CleanupCategory>
  >(() => new Set())
  const [deleteMode, setDeleteMode] = useState<CleanupDeleteMode>("permanent")
  const [confirmOpen, setConfirmOpen] = useState(false)

  // 合并扫描时的已知体积与异步测定结果
  const mergedItems = useMemo<CleanupItem[]>(() => {
    const raw = scanData?.items ?? []
    return raw.map((item) => {
      const measured = sizeMap[item.path]
      if (!measured) return item
      return {
        ...item,
        sizeBytes: measured.sizeBytes ?? item.sizeBytes,
      }
    })
  }, [scanData?.items, sizeMap])

  const startMeasuring = useCallback(
    async (items: CleanupItem[], force = false) => {
      const targets = items
        .filter((item) => force || item.sizeBytes === null)
        .map((item) => item.path)
      if (targets.length === 0) {
        setMeasuring(false)
        setMeasureProgress({ done: 0, total: 0 })
        return
      }
      const runId = measureRunRef.current + 1
      measureRunRef.current = runId
      setMeasuring(true)
      setMeasureProgress({ done: 0, total: targets.length })

      // 优先测量 rust / updaters / package-caches，让最大头最快出现
      const priority: Record<CleanupCategory, number> = {
        rust: 0,
        updaters: 1,
        "package-caches": 2,
        "app-caches": 3,
        apple: 4,
        "logs-temp": 5,
        node: 6,
        jvm: 7,
        python: 8,
      }
      const itemMap = new Map(items.map((it) => [it.path, it]))
      const ordered = [...targets].sort((a, b) => {
        const ca = itemMap.get(a)?.category ?? "node"
        const cb = itemMap.get(b)?.category ?? "node"
        return priority[ca] - priority[cb]
      })

      let done = 0
      for (let i = 0; i < ordered.length; i += SIZE_BATCH_SIZE) {
        if (measureRunRef.current !== runId) return
        const batch = ordered.slice(i, i + SIZE_BATCH_SIZE)
        try {
          const res = await fetchCleanupSizes({ paths: batch, force })
          if (measureRunRef.current !== runId) return
          setSizeMap((prev) => {
            const next = { ...prev }
            for (const entry of res.entries) {
              next[entry.path] = entry
            }
            return next
          })
        } catch {
          // 单批失败不中断其余目录测量
        }
        done += batch.length
        setMeasureProgress({ done, total: ordered.length })
      }
      if (measureRunRef.current === runId) {
        setMeasuring(false)
      }
    },
    []
  )

  // 扫描结果到达后自动分批测定未测大小的项目
  const lastScannedAtRef = useRef<number | null>(null)
  useEffect(() => {
    if (!scanData) return
    if (lastScannedAtRef.current === scanData.scannedAt) return
    lastScannedAtRef.current = scanData.scannedAt
    void startMeasuring(scanData.items, false)
  }, [scanData, startMeasuring])

  // 组件卸载时取消进行中的测量批次更新
  useEffect(() => {
    return () => {
      measureRunRef.current += 1
    }
  }, [])

  const refreshAll = useCallback(async () => {
    setSizeMap({})
    lastScannedAtRef.current = null
    const res = await scanQuery.refetch()
    if (res.data) {
      setSelectedPaths((prev) => {
        const alive = new Set(res.data.items.map((item) => item.path))
        const next = new Set<string>()
        for (const p of prev) {
          if (alive.has(p)) next.add(p)
        }
        return next
      })
    }
  }, [scanQuery])

  // 注册全局任务完成回调：后台任务结束后刷新扫描清单（失效路径由 selectedItems 纯推导剔除）
  useEffect(() => {
    return registerTaskCompletion(TASK_KINDS.cleanupExecute, () => {
      void queryClient.invalidateQueries({ queryKey: cleanupKeys.all })
    })
  }, [queryClient])

  const cleanupAction = useTaskAction<
    CleanupExecuteResult,
    { paths: string[]; mode: CleanupDeleteMode }
  >({
    kind: TASK_KINDS.cleanupExecute,
    target: cleanupTaskTarget(),
    run: (requestId, payload) => executeCleanup(requestId, payload),
    onCompleted: (result) => {
      setConfirmOpen(false)
      setSelectedPaths(new Set())
      const actionText = result.mode === "trash" ? "已移到废纸篓" : "已永久删除"
      const reclaimedText =
        result.reclaimedBytes > 0
          ? `，释放 ${formatBytes(result.reclaimedBytes)}`
          : ""
      toast.success(
        `${actionText} ${result.completed.length} 项${reclaimedText}`
      )
      void refreshAll()
    },
  })

  // 分类汇总（数量 + 当前已测字节数）
  const categoryStats = useMemo(() => {
    const map = new Map<
      CleanupCategory,
      { count: number; bytes: number; unknownCount: number }
    >()
    for (const item of mergedItems) {
      const curr = map.get(item.category) ?? {
        count: 0,
        bytes: 0,
        unknownCount: 0,
      }
      curr.count += 1
      if (item.sizeBytes !== null) {
        curr.bytes += item.sizeBytes
      } else {
        curr.unknownCount += 1
      }
      map.set(item.category, curr)
    }
    return map
  }, [mergedItems])

  const totalKnownBytes = useMemo(
    () => mergedItems.reduce((sum, it) => sum + (it.sizeBytes ?? 0), 0),
    [mergedItems]
  )

  const filteredItems = useMemo(() => {
    const keyword = searchText.trim().toLowerCase()
    const now = Date.now()
    const list = mergedItems.filter((item) => {
      if (activeCategory !== "all" && item.category !== activeCategory) {
        return false
      }
      if (keyword) {
        const hay = [
          item.name,
          item.groupLabel ?? "",
          item.path,
          item.reason,
          item.hint,
        ]
          .join(" ")
          .toLowerCase()
        if (!hay.includes(keyword)) return false
      }
      if (sizeFilter === "100m") {
        if (item.sizeBytes === null || item.sizeBytes < 100 * 1024 * 1024) {
          return false
        }
      } else if (sizeFilter === "1g") {
        if (item.sizeBytes === null || item.sizeBytes < 1024 * 1024 * 1024) {
          return false
        }
      }
      if (ageFilter === "30d") {
        if (item.mtimeMs === null || now - item.mtimeMs < 30 * DAY_MS) {
          return false
        }
      } else if (ageFilter === "90d") {
        if (item.mtimeMs === null || now - item.mtimeMs < 90 * DAY_MS) {
          return false
        }
      }
      return true
    })

    const sorted = [...list]
    sorted.sort((a, b) => {
      if (sortMode === "size") {
        const sa = a.sizeBytes ?? -1
        const sb = b.sizeBytes ?? -1
        if (sa !== sb) return sb - sa
      } else if (sortMode === "age") {
        const ta = a.mtimeMs ?? Number.MAX_SAFE_INTEGER
        const tb = b.mtimeMs ?? Number.MAX_SAFE_INTEGER
        if (ta !== tb) return ta - tb
      }
      const na = a.groupLabel ?? a.name
      const nb = b.groupLabel ?? b.name
      return na.localeCompare(nb)
    })
    return sorted
  }, [mergedItems, activeCategory, searchText, sizeFilter, ageFilter, sortMode])

  const groupedSections = useMemo(() => {
    const categories = scanData?.categories ?? []
    const byCat = new Map<CleanupCategory, CleanupItem[]>()
    for (const item of filteredItems) {
      const list = byCat.get(item.category) ?? []
      list.push(item)
      byCat.set(item.category, list)
    }
    return categories
      .filter((cat) => (byCat.get(cat.id)?.length ?? 0) > 0)
      .map((cat) => {
        const items = byCat.get(cat.id) ?? []
        const bytes = items.reduce((sum, it) => sum + (it.sizeBytes ?? 0), 0)
        return { meta: cat, items, bytes }
      })
  }, [scanData?.categories, filteredItems])

  const selectedItems = useMemo(
    () => mergedItems.filter((item) => selectedPaths.has(item.path)),
    [mergedItems, selectedPaths]
  )

  const selectedBytes = useMemo(
    () => selectedItems.reduce((sum, it) => sum + (it.sizeBytes ?? 0), 0),
    [selectedItems]
  )

  const selectedUnknownCount = useMemo(
    () => selectedItems.filter((it) => it.sizeBytes === null).length,
    [selectedItems]
  )

  const selectedHasMediumRisk = useMemo(
    () => selectedItems.some((it) => it.riskLevel === "medium"),
    [selectedItems]
  )

  const toggleItem = (targetPath: string, checked: boolean) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev)
      if (checked) next.add(targetPath)
      else next.delete(targetPath)
      return next
    })
  }

  const toggleGroup = (items: CleanupItem[]) => {
    const allChecked =
      items.length > 0 && items.every((item) => selectedPaths.has(item.path))
    setSelectedPaths((prev) => {
      const next = new Set(prev)
      for (const item of items) {
        if (allChecked) next.delete(item.path)
        else next.add(item.path)
      }
      return next
    })
  }

  const selectRecommended = () => {
    setSelectedPaths((prev) => {
      const next = new Set(prev)
      for (const item of filteredItems) {
        if (
          item.recommended &&
          item.riskLevel === "low" &&
          (item.sizeBytes === null || item.sizeBytes > 0)
        ) {
          next.add(item.path)
        }
      }
      return next
    })
  }

  const toggleCollapse = (cat: CleanupCategory) => {
    setCollapsedCategories((prev) => {
      const next = new Set(prev)
      if (next.has(cat)) next.delete(cat)
      else next.add(cat)
      return next
    })
  }

  const handleExecuteConfirm = () => {
    if (selectedItems.length === 0) return
    const paths = selectedItems.map((it) => it.path)
    setConfirmOpen(false)
    void cleanupAction.run({ paths, mode: deleteMode })
  }

  const homeDir = scanData?.homeDir ?? ""
  const disk = scanData?.disk ?? null
  const measurePercent =
    measureProgress.total > 0
      ? Math.min(
          100,
          Math.round((measureProgress.done / measureProgress.total) * 100)
        )
      : 0

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b px-4 py-3">
        <Sparkles className="size-4" />
        <PageHeader title="空间清理" loading={scanQuery.isLoading} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {scanData?.indexReady ? (
            <Badge variant="outline" className="text-xs">
              fs-index
              {scanData.indexUpdatedAt
                ? ` · ${formatTimestamp(Math.floor(scanData.indexUpdatedAt / 1000))}`
                : ""}
            </Badge>
          ) : null}
          <Button
            size="sm"
            variant="outline"
            disabled={scanQuery.isFetching || cleanupAction.busy}
            onClick={() => void refreshAll()}
          >
            <RefreshCw
              className={scanQuery.isFetching ? "animate-spin" : undefined}
            />
            重新扫描
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 pb-28">
        {scanQuery.isLoading ? (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {["disk", "total", "selected", "count"].map((k) => (
              <Skeleton key={k} className="h-20 w-full" />
            ))}
          </div>
        ) : scanQuery.isError ? (
          <Alert variant="destructive">
            <TriangleAlert />
            <AlertTitle>扫描失败</AlertTitle>
            <AlertDescription>
              <div className="flex flex-wrap items-center gap-2">
                <span>{describeError(scanQuery.error)}</span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void refreshAll()}
                >
                  重试
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        ) : (
          <>
            {scanData?.indexWarning ? (
              <Alert>
                <TriangleAlert />
                <AlertTitle>索引提示</AlertTitle>
                <AlertDescription>{scanData.indexWarning}</AlertDescription>
              </Alert>
            ) : null}

            {/* 汇总指标卡片 */}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Card>
                <CardContent className="flex flex-col gap-1.5 p-3">
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <HardDrive className="size-3.5" />
                    当前可用空间
                  </div>
                  <div className="font-mono text-lg font-semibold">
                    {disk ? formatBytes(disk.availableBytes) : "未知"}
                  </div>
                  {disk ? (
                    <Progress value={disk.capacityPercent} className="h-1.5" />
                  ) : null}
                </CardContent>
              </Card>

              <Card>
                <CardContent className="flex flex-col gap-1 p-3">
                  <div className="text-xs text-muted-foreground">
                    已测可清理体积
                  </div>
                  <div className="font-mono text-lg font-semibold">
                    {formatBytes(totalKnownBytes)}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {measuring
                      ? `测量中 ${measureProgress.done}/${measureProgress.total}`
                      : `共 ${mergedItems.length} 项候选`}
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="flex flex-col gap-1 p-3">
                  <div className="text-xs text-muted-foreground">
                    已选预计释放
                  </div>
                  <div className="font-mono text-lg font-semibold text-primary">
                    {formatBytes(selectedBytes)}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    已选 {selectedItems.length} 项
                    {selectedUnknownCount > 0
                      ? `（${selectedUnknownCount} 项待测）`
                      : ""}
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="flex flex-col gap-1 p-3">
                  <div className="text-xs text-muted-foreground">
                    清理后预计可用
                  </div>
                  <div className="font-mono text-lg font-semibold">
                    {disk
                      ? formatBytes(disk.availableBytes + selectedBytes)
                      : "—"}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {disk ? `已用 ${disk.capacityPercent}%` : "无法读取卷信息"}
                  </div>
                </CardContent>
              </Card>
            </div>

            {measuring ? (
              <div className="flex items-center gap-3 rounded-md border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                <LoaderCircle className="size-3.5 shrink-0 animate-spin" />
                <span className="shrink-0">
                  正在并发测定目录体积：{measureProgress.done} /{" "}
                  {measureProgress.total}
                </span>
                <Progress value={measurePercent} className="h-1.5 flex-1" />
                <span className="shrink-0 font-mono">{measurePercent}%</span>
              </div>
            ) : null}

            {/* 分类横向切换条 */}
            <div className="flex gap-2 overflow-x-auto pb-1">
              <Button
                size="sm"
                variant={activeCategory === "all" ? "default" : "outline"}
                className="shrink-0"
                onClick={() => setActiveCategory("all")}
              >
                全部
                <Badge variant="secondary" className="ml-1 font-mono">
                  {mergedItems.length}
                </Badge>
              </Button>
              {(scanData?.categories ?? [])
                .filter((cat) => (categoryStats.get(cat.id)?.count ?? 0) > 0)
                .map((cat) => {
                  const stat = categoryStats.get(cat.id)
                  const active = activeCategory === cat.id
                  return (
                    <Button
                      key={cat.id}
                      size="sm"
                      variant={active ? "default" : "outline"}
                      className="shrink-0"
                      onClick={() => setActiveCategory(cat.id)}
                    >
                      {cat.label}
                      <span className="ml-1 font-mono text-xs opacity-80">
                        {stat && stat.bytes > 0
                          ? formatBytes(stat.bytes)
                          : `${stat?.count ?? 0}项`}
                      </span>
                    </Button>
                  )
                })}
            </div>

            {/* 工具条：搜索、排序、过滤与快捷勾选 */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-48 flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="搜索项目名、路径或说明…"
                  className="pl-8 text-xs"
                />
              </div>

              <Select
                value={sortMode}
                onValueChange={(v) => setSortMode(v as SortMode)}
              >
                <SelectTrigger className="w-28 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="size">按体积</SelectItem>
                  <SelectItem value="age">按最久未改</SelectItem>
                  <SelectItem value="name">按名称</SelectItem>
                </SelectContent>
              </Select>

              <Select
                value={sizeFilter}
                onValueChange={(v) => setSizeFilter(v as SizeFilter)}
              >
                <SelectTrigger className="w-28 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部体积</SelectItem>
                  <SelectItem value="100m">&gt; 100 MB</SelectItem>
                  <SelectItem value="1g">&gt; 1 GB</SelectItem>
                </SelectContent>
              </Select>

              <Select
                value={ageFilter}
                onValueChange={(v) => setAgeFilter(v as AgeFilter)}
              >
                <SelectTrigger className="w-28 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部时间</SelectItem>
                  <SelectItem value="30d">30 天未改</SelectItem>
                  <SelectItem value="90d">90 天未改</SelectItem>
                </SelectContent>
              </Select>

              <Button
                size="sm"
                variant="outline"
                onClick={selectRecommended}
                disabled={filteredItems.length === 0}
              >
                <CheckSquare />
                选推荐项
              </Button>
              {selectedPaths.size > 0 ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setSelectedPaths(new Set())}
                >
                  清空选择
                </Button>
              ) : null}
            </div>

            {/* 分类分组清单 */}
            {groupedSections.length === 0 ? (
              <Empty className="border">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Sparkles />
                  </EmptyMedia>
                  <EmptyTitle>当前筛选下没有可清理项</EmptyTitle>
                  <EmptyDescription>
                    可以放宽搜索关键词、体积或时间筛选，或点击「重新扫描」。
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <div className="flex flex-col gap-3">
                {groupedSections.map(({ meta, items, bytes }) => {
                  const collapsed = collapsedCategories.has(meta.id)
                  const allChecked =
                    items.length > 0 &&
                    items.every((item) => selectedPaths.has(item.path))
                  const someChecked =
                    !allChecked &&
                    items.some((item) => selectedPaths.has(item.path))
                  return (
                    <Card key={meta.id} className="min-w-0">
                      <CardHeader className="py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <Checkbox
                            aria-label={`全选${meta.label}`}
                            checked={allChecked}
                            indeterminate={someChecked}
                            onCheckedChange={() => toggleGroup(items)}
                          />
                          <button
                            type="button"
                            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                            onClick={() => toggleCollapse(meta.id)}
                          >
                            {collapsed ? (
                              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                            ) : (
                              <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
                            )}
                            <CardTitle className="truncate text-sm">
                              {meta.label}
                            </CardTitle>
                            <Badge variant="secondary" className="font-mono">
                              {items.length}
                            </Badge>
                            {meta.riskLevel === "medium" ? (
                              <Badge variant="outline">中风险</Badge>
                            ) : null}
                          </button>
                          <span className="shrink-0 font-mono text-sm font-semibold">
                            {bytes > 0 ? formatBytes(bytes) : "—"}
                          </span>
                        </div>
                        <p className="pl-6 text-xs text-muted-foreground">
                          {meta.description}
                        </p>
                      </CardHeader>

                      {!collapsed ? (
                        <CardContent className="divide-y p-0">
                          {items.map((item) => {
                            const checked = selectedPaths.has(item.path)
                            const measured = sizeMap[item.path]
                            return (
                              <div
                                key={item.path}
                                className="flex items-start gap-3 px-4 py-2.5 hover:bg-muted/30"
                              >
                                <Checkbox
                                  aria-label={`选择 ${item.path}`}
                                  checked={checked}
                                  onCheckedChange={(val) =>
                                    toggleItem(item.path, Boolean(val))
                                  }
                                  className="mt-1"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="truncate text-sm font-medium">
                                      {item.groupLabel ?? item.name}
                                    </span>
                                    {item.groupLabel &&
                                    item.groupLabel !== item.name ? (
                                      <Badge
                                        variant="outline"
                                        className="font-mono text-[11px]"
                                      >
                                        {item.name}
                                      </Badge>
                                    ) : null}
                                    {item.recommended ? (
                                      <Badge variant="secondary">推荐</Badge>
                                    ) : null}
                                  </div>
                                  <div
                                    className="mt-0.5 break-all font-mono text-xs text-muted-foreground"
                                    title={item.path}
                                  >
                                    {shortPath(item.path, homeDir)}
                                  </div>
                                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                                    <span>{item.reason}</span>
                                    <span>{item.hint}</span>
                                    <span>
                                      最近修改：{formatAgeDays(item.mtimeMs)}
                                    </span>
                                  </div>
                                </div>
                                <div className="shrink-0 text-right font-mono text-sm">
                                  {item.sizeBytes !== null ? (
                                    <span
                                      className={
                                        item.sizeBytes >= 1024 * 1024 * 1024
                                          ? "font-semibold text-destructive"
                                          : ""
                                      }
                                    >
                                      {formatBytes(item.sizeBytes)}
                                    </span>
                                  ) : measured?.status === "timeout" ? (
                                    <span
                                      className="text-xs text-amber-600 dark:text-amber-400"
                                      title={measured.error ?? undefined}
                                    >
                                      测量超时
                                    </span>
                                  ) : measured?.status ===
                                    "permission_denied" ? (
                                    <span
                                      className="text-xs text-muted-foreground"
                                      title={measured.error ?? undefined}
                                    >
                                      无权限
                                    </span>
                                  ) : measured?.status === "missing" ? (
                                    <span className="text-xs text-muted-foreground">
                                      已不存在
                                    </span>
                                  ) : (
                                    <Skeleton className="ml-auto h-4 w-14" />
                                  )}
                                </div>
                              </div>
                            )
                          })}
                        </CardContent>
                      ) : null}
                    </Card>
                  )
                })}
              </div>
            )}

            {scanData && scanData.notes.length > 0 ? (
              <div className="text-xs text-muted-foreground">
                {scanData.notes.map((note) => (
                  <p key={note}>{note}</p>
                ))}
              </div>
            ) : null}
          </>
        )}
      </div>

      {/* 底部固定清理操作栏 */}
      {selectedItems.length > 0 ? (
        <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-2 border-t bg-background/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
          <div className="min-w-0 text-sm">
            <span className="font-medium">已选 {selectedItems.length} 项</span>
            <span className="ml-2 font-mono text-muted-foreground">
              {selectedBytes > 0
                ? `预计释放 ${formatBytes(selectedBytes)}`
                : "体积待测"}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={deleteMode}
              onValueChange={(v) => setDeleteMode(v as CleanupDeleteMode)}
            >
              <SelectTrigger className="w-32 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="permanent">永久删除</SelectItem>
                <SelectItem value="trash">移到废纸篓</SelectItem>
              </SelectContent>
            </Select>
            <Button
              variant={deleteMode === "permanent" ? "destructive" : "default"}
              disabled={cleanupAction.busy}
              onClick={() => setConfirmOpen(true)}
            >
              {cleanupAction.busy ? (
                <LoaderCircle className="animate-spin" />
              ) : (
                <Trash2 />
              )}
              {deleteMode === "permanent" ? "永久删除所选" : "移到废纸篓"}
            </Button>
          </div>
        </div>
      ) : null}

      <CleanupConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        items={selectedItems}
        mode={deleteMode}
        estimatedBytes={selectedBytes}
        unknownSizeCount={selectedUnknownCount}
        hasMediumRisk={selectedHasMediumRisk}
        busy={cleanupAction.busy}
        onConfirm={handleExecuteConfirm}
      />
    </div>
  )
}
