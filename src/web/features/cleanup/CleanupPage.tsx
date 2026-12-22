import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Progress } from "@freewind-ui/primitives/progress"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Spinner } from "@freewind-ui/primitives/spinner"
import {
  type CleanupCategory,
  type CleanupDeleteMode,
  type CleanupExecuteResult,
  type CleanupItem,
  type CleanupScanMode,
  type CleanupScanResponse,
  type CleanupSizeEntry,
  TASK_KINDS,
} from "@shared/api-contract"
import {
  cancelTask,
  executeCleanup,
  fetchCleanupScan,
  fetchCleanupSizes,
  revealCleanupEntry,
} from "@shared/client-api"
import { describeError, formatBytes, formatTimestamp } from "@shared/format"
import { cleanupTaskTarget } from "@shared/task-targets"
import { useQueryClient } from "@tanstack/react-query"
import { PageHeader } from "@web/components/custom/PageHeader"
import { RefreshButton } from "@web/components/custom/RefreshButton"
import { WideDialogContent } from "@web/components/custom/WideDialog"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@web/components/ui/input-group"
import { registerTaskCompletion } from "@web/features/tasks/completion"
import { useActiveTasks } from "@web/features/tasks/queries"
import { useHistoryOverlay } from "@web/hooks/use-history-overlay"
import { useTaskAction } from "@web/hooks/use-task-action"
import {
  AppWindow,
  ArrowRight,
  Boxes,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Coffee,
  FileText,
  FolderArchive,
  FolderOpen,
  HardDrive,
  Package,
  Search,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  TriangleAlert,
  Wrench,
  X,
} from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import { CleanupConfirmDialog } from "./CleanupConfirmDialog"
import { cleanupKeys, useCleanupScanQuery } from "./queries"

const SIZE_BATCH_SIZE = 12
const DAY_MS = 24 * 60 * 60 * 1000
const TOP_ITEMS_LIMIT = 8

const RECOMMENDED_SCAN_CATEGORIES: readonly CleanupCategory[] = [
  "rust",
  "updaters",
  "package-caches",
  "apple",
  "logs-temp",
]

const CATEGORY_ICONS = {
  rust: Wrench,
  node: Package,
  jvm: Coffee,
  apple: Terminal,
  python: Terminal,
  "package-caches": Boxes,
  updaters: FolderArchive,
  "app-caches": AppWindow,
  "logs-temp": FileText,
} satisfies Record<CleanupCategory, typeof Wrench>

type SortMode = "size" | "age" | "name"
type SizeFilter = "all" | "100m" | "1g"
type AgeFilter = "all" | "30d" | "90d"

const SORT_LABELS: Record<SortMode, string> = {
  size: "按体积",
  age: "按最久未改",
  name: "按名称",
}

const SIZE_FILTER_LABELS: Record<SizeFilter, string> = {
  all: "全部体积",
  "100m": "> 100 MB",
  "1g": "> 1 GB",
}

const AGE_FILTER_LABELS: Record<AgeFilter, string> = {
  all: "全部时间",
  "30d": "30 天未改",
  "90d": "90 天未改",
}

type MeasuringState = {
  activeCategories: Set<CleanupCategory>
  label: string
  done: number
  total: number
  byCategory: Partial<Record<CleanupCategory, { done: number; total: number }>>
}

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
  // 刚进页面只走 fs-index 快速模式，不扫描缓存目录、不测体积
  const [scanMode, setScanMode] = useState<CleanupScanMode>("index")
  const scanQuery = useCleanupScanQuery(scanMode)
  const scanData = scanQuery.data

  // 明细弹窗当前查看的分类（null 表示未打开弹窗）
  const [activeCategory, setActiveCategory] = useState<CleanupCategory | null>(
    null
  )
  useHistoryOverlay(activeCategory !== null, () => setActiveCategory(null))

  // 仅由用户点击扫描后填充的真实体积表
  const [sizeMap, setSizeMap] = useState<Record<string, CleanupSizeEntry>>({})
  const [measuring, setMeasuring] = useState<MeasuringState | null>(null)
  const measureRunRef = useRef(0)

  // 明细页筛选与排序状态
  const [searchText, setSearchText] = useState("")
  const [sortMode, setSortMode] = useState<SortMode>("size")
  const [sizeFilter, setSizeFilter] = useState<SizeFilter>("all")
  const [ageFilter, setAgeFilter] = useState<AgeFilter>("all")
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(
    () => new Set()
  )
  const [deleteMode, setDeleteMode] = useState<CleanupDeleteMode>("permanent")
  // 确认弹窗的待删除目标（整类或单项），不走先勾选再删除
  const [pendingDelete, setPendingDelete] = useState<{
    title?: string
    category?: CleanupCategory
    items: CleanupItem[]
  } | null>(null)
  const [stoppingDelete, setStoppingDelete] = useState(false)
  const [lastDeleteCategory, setLastDeleteCategory] =
    useState<CleanupCategory | null>(null)

  // 组件卸载时取消进行中的后续批次写入
  useEffect(() => {
    return () => {
      measureRunRef.current += 1
    }
  }, [])

  // 合并清单自带大小（如更新包）与用户点击扫描后测得的体积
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

  const stopMeasuring = useCallback(() => {
    measureRunRef.current += 1
    setMeasuring(null)
  }, [])

  /** 按需拉取 full 清单（仅在需要扫描含缓存根的分类或全量扫描时调用）。 */
  const ensureFullScanData = useCallback(async (): Promise<
    CleanupScanResponse | undefined
  > => {
    if (scanMode === "full" && scanData) return scanData
    const cachedFull = queryClient.getQueryData<CleanupScanResponse>(
      cleanupKeys.scan("full")
    )
    if (cachedFull) {
      setScanMode("full")
      return cachedFull
    }
    const fetched = await fetchCleanupScan("full")
    queryClient.setQueryData(cleanupKeys.scan("full"), fetched)
    setScanMode("full")
    return fetched
  }, [queryClient, scanData, scanMode])

  /**
   * 仅针对指定分类列表（或全部）发起体积测定；
   * 严格由用户点击按钮触发，不会在进页面时自动跑。
   */
  const runCategoryScan = useCallback(
    async (options: {
      categories: readonly CleanupCategory[] | "all"
      label: string
      force?: boolean
    }) => {
      const runId = measureRunRef.current + 1
      measureRunRef.current = runId
      const targetCats =
        options.categories === "all" ? null : new Set(options.categories)

      setMeasuring({
        activeCategories: targetCats ?? new Set(),
        label: `正在准备「${options.label}」…`,
        done: 0,
        total: 0,
        byCategory: {},
      })

      try {
        // 如果包含缓存目录类，先拉一次 full 清单再只测目标类别
        const needsFull =
          targetCats === null ||
          (scanData?.categories ?? []).some(
            (cat) =>
              targetCats.has(cat.id) &&
              cat.includesCacheRoots &&
              !cat.discovered
          )
        const activeData = needsFull ? await ensureFullScanData() : scanData
        if (measureRunRef.current !== runId) return
        if (!activeData) {
          setMeasuring(null)
          return
        }

        const catSet =
          targetCats ?? new Set(activeData.categories.map((c) => c.id))
        const candidates = activeData.items.filter((item) => {
          if (!catSet.has(item.category)) return false
          if (options.force) return true
          return sizeMap[item.path] === undefined && item.sizeBytes === null
        })

        if (candidates.length === 0) {
          setMeasuring(null)
          toast.info(`「${options.label}」没有待测体积的项目`)
          return
        }

        // 按回报高的类别优先测定
        const priority: Record<CleanupCategory, number> = {
          rust: 0,
          updaters: 1,
          "package-caches": 2,
          apple: 3,
          "logs-temp": 4,
          "app-caches": 5,
          node: 6,
          jvm: 7,
          python: 8,
        }
        const orderedCandidates = [...candidates].sort(
          (a, b) => priority[a.category] - priority[b.category]
        )
        const orderedPaths = orderedCandidates.map((item) => item.path)
        const pathToCategory = new Map<string, CleanupCategory>(
          orderedCandidates.map((item) => [item.path, item.category])
        )
        const byCategory: Partial<
          Record<CleanupCategory, { done: number; total: number }>
        > = {}
        for (const item of orderedCandidates) {
          const prev = byCategory[item.category] ?? { done: 0, total: 0 }
          byCategory[item.category] = { done: prev.done, total: prev.total + 1 }
        }

        setMeasuring({
          activeCategories: catSet,
          label: options.label,
          done: 0,
          total: orderedPaths.length,
          byCategory: { ...byCategory },
        })

        let done = 0
        for (let i = 0; i < orderedPaths.length; i += SIZE_BATCH_SIZE) {
          if (measureRunRef.current !== runId) return
          const batch = orderedPaths.slice(i, i + SIZE_BATCH_SIZE)
          try {
            const res = await fetchCleanupSizes({
              paths: batch,
              force: options.force,
            })
            if (measureRunRef.current !== runId) return
            setSizeMap((prev) => {
              const next = { ...prev }
              for (const entry of res.entries) {
                next[entry.path] = entry
              }
              return next
            })
          } catch (error) {
            if (measureRunRef.current !== runId) return
            toast.error(`部分目录测量失败：${describeError(error)}`)
          }
          done += batch.length
          for (const p of batch) {
            const cat = pathToCategory.get(p)
            if (!cat) continue
            const prev = byCategory[cat] ?? { done: 0, total: 0 }
            byCategory[cat] = { done: prev.done + 1, total: prev.total }
          }
          setMeasuring({
            activeCategories: catSet,
            label: options.label,
            done,
            total: orderedPaths.length,
            byCategory: { ...byCategory },
          })
        }

        if (measureRunRef.current === runId) {
          setMeasuring(null)
          toast.success(`已完成「${options.label}」体积扫描`)
        }
      } catch (error) {
        if (measureRunRef.current === runId) {
          setMeasuring(null)
          toast.error(`扫描失败：${describeError(error)}`)
        }
      }
    },
    [ensureFullScanData, scanData, sizeMap]
  )

  const refreshIndexOnly = useCallback(async () => {
    stopMeasuring()
    setSizeMap({})
    setScanMode("index")
    await queryClient.invalidateQueries({ queryKey: cleanupKeys.all })
  }, [queryClient, stopMeasuring])

  // 注册全局任务完成回调：后台清理结束后刷新清单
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
      setPendingDelete(null)
      setLastDeleteCategory(null)
      const actionText = result.mode === "trash" ? "已移到废纸篓" : "已永久删除"
      const reclaimedText =
        result.reclaimedBytes > 0
          ? `，释放 ${formatBytes(result.reclaimedBytes)}`
          : ""
      toast.success(
        `${actionText} ${result.completed.length} 项${reclaimedText}`
      )
      void queryClient.invalidateQueries({ queryKey: cleanupKeys.all })
    },
  })

  // 同时监听全局进行中任务：刷新页面或从其他页面切回后仍能看到进度并停止
  const activeTasksQuery = useActiveTasks(true)
  const activeCleanupTask = useMemo(
    () =>
      (activeTasksQuery.data?.tasks ?? []).find(
        (task) =>
          task.kind === TASK_KINDS.cleanupExecute && task.status === "running"
      ) ?? null,
    [activeTasksQuery.data?.tasks]
  )
  const runningCleanupTask =
    cleanupAction.task?.status === "running"
      ? cleanupAction.task
      : activeCleanupTask
  const isDeleting = cleanupAction.busy || runningCleanupTask !== null
  const deleteProgress = runningCleanupTask?.progress ?? null
  const deleteTarget = deleteProgress?.currentTarget ?? null
  const deletePercent =
    deleteProgress?.total && deleteProgress.total > 0
      ? Math.min(
          100,
          Math.round((deleteProgress.done / deleteProgress.total) * 100)
        )
      : null
  const deletingCategory = useMemo<CleanupCategory | null>(() => {
    if (!isDeleting) return null
    if (deleteTarget) {
      const matched = mergedItems.find((item) => item.path === deleteTarget)
      if (matched) return matched.category
    }
    return lastDeleteCategory
  }, [deleteTarget, isDeleting, lastDeleteCategory, mergedItems])

  const handleStopDelete = useCallback(async () => {
    if (!runningCleanupTask || stoppingDelete) return
    setStoppingDelete(true)
    try {
      const res = await cancelTask(runningCleanupTask.id)
      toast.info(res.message || "已请求停止清理任务")
    } catch (error) {
      toast.error(`停止失败：${describeError(error)}`)
    } finally {
      setStoppingDelete(false)
    }
  }, [runningCleanupTask, stoppingDelete])

  const handleRevealInFinder = useCallback(async (targetPath: string) => {
    try {
      await revealCleanupEntry({ path: targetPath })
    } catch (error) {
      toast.error(`在 Finder 中打开失败：${describeError(error)}`)
    }
  }, [])

  // 分类汇总统计
  const categoryStats = useMemo(() => {
    const map = new Map<
      CleanupCategory,
      {
        count: number
        measuredCount: number
        knownBytes: number
        issueCount: number
      }
    >()
    for (const item of mergedItems) {
      const curr = map.get(item.category) ?? {
        count: 0,
        measuredCount: 0,
        knownBytes: 0,
        issueCount: 0,
      }
      curr.count += 1
      const entry = sizeMap[item.path]
      if (item.sizeBytes !== null) {
        curr.measuredCount += 1
        curr.knownBytes += item.sizeBytes
      } else if (
        entry &&
        (entry.status === "timeout" ||
          entry.status === "permission_denied" ||
          entry.status === "missing" ||
          entry.status === "error")
      ) {
        curr.issueCount += 1
      }
      map.set(item.category, curr)
    }
    return map
  }, [mergedItems, sizeMap])

  const totalKnownBytes = useMemo(
    () => mergedItems.reduce((sum, it) => sum + (it.sizeBytes ?? 0), 0),
    [mergedItems]
  )
  const totalMeasuredCount = useMemo(
    () => mergedItems.filter((it) => it.sizeBytes !== null).length,
    [mergedItems]
  )

  // 分类卡片固定按名称字母序排列，避免扫描过程中卡片跳动
  const orderedCategories = useMemo(() => {
    const cats = scanData?.categories ?? []
    return [...cats].sort((a, b) => a.label.localeCompare(b.label, "zh-CN"))
  }, [scanData?.categories])

  // 总览下方：已测出的大项 Top 排行
  const topMeasuredItems = useMemo(() => {
    return mergedItems
      .filter((item) => item.sizeBytes !== null && item.sizeBytes > 0)
      .sort((a, b) => (b.sizeBytes ?? 0) - (a.sizeBytes ?? 0))
      .slice(0, TOP_ITEMS_LIMIT)
  }, [mergedItems])

  // 明细页筛选后的列表
  const detailMeta = useMemo(
    () =>
      activeCategory
        ? ((scanData?.categories ?? []).find((c) => c.id === activeCategory) ??
          null)
        : null,
    [activeCategory, scanData?.categories]
  )

  const detailItems = useMemo(() => {
    if (!activeCategory) return []
    const keyword = searchText.trim().toLowerCase()
    const now = Date.now()
    const list = mergedItems.filter((item) => {
      if (item.category !== activeCategory) return false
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
  }, [activeCategory, mergedItems, searchText, sizeFilter, ageFilter, sortMode])

  const confirmItems = pendingDelete?.items ?? []
  const confirmBytes = useMemo(
    () => confirmItems.reduce((sum, it) => sum + (it.sizeBytes ?? 0), 0),
    [confirmItems]
  )
  const confirmUnknownCount = useMemo(
    () => confirmItems.filter((it) => it.sizeBytes === null).length,
    [confirmItems]
  )
  const confirmHasMediumRisk = useMemo(
    () => confirmItems.some((it) => it.riskLevel === "medium"),
    [confirmItems]
  )

  const handleExecuteConfirm = () => {
    if (confirmItems.length === 0) return
    const paths = confirmItems.map((it) => it.path)
    const targetCategory =
      pendingDelete?.category ??
      (confirmItems.length === 1 ? confirmItems[0]?.category : undefined) ??
      null
    setLastDeleteCategory(targetCategory)
    setPendingDelete(null)
    void cleanupAction.run({ paths, mode: deleteMode })
  }

  const toggleExpanded = (targetPath: string) => {
    setExpandedPaths((prev) => {
      const next = new Set(prev)
      if (next.has(targetPath)) next.delete(targetPath)
      else next.add(targetPath)
      return next
    })
  }

  const openCategoryDetail = (catId: CleanupCategory) => {
    setActiveCategory(catId)
    setSearchText("")
    setSizeFilter("all")
    setAgeFilter("all")
    setExpandedPaths(new Set())
  }

  const homeDir = scanData?.homeDir ?? ""
  const isMac = scanData?.platform === "darwin"
  const disk = scanData?.disk ?? null
  const isMeasuring = measuring !== null
  const measurePercent =
    measuring && measuring.total > 0
      ? Math.min(100, Math.round((measuring.done / measuring.total) * 100))
      : null

  const renderSizeCell = (item: CleanupItem) => {
    const entry = sizeMap[item.path]
    const isCatScanning = Boolean(
      measuring?.activeCategories.has(item.category)
    )
    if (item.sizeBytes !== null) {
      return (
        <span
          className={
            item.sizeBytes >= 1024 * 1024 * 1024
              ? "font-semibold text-destructive"
              : ""
          }
        >
          {formatBytes(item.sizeBytes)}
        </span>
      )
    }
    if (entry?.status === "timeout") {
      return (
        <span
          className="text-xs text-amber-600 dark:text-amber-400"
          title={entry.error ?? undefined}
        >
          测量超时
        </span>
      )
    }
    if (entry?.status === "permission_denied") {
      return (
        <span
          className="text-xs text-muted-foreground"
          title={entry.error ?? undefined}
        >
          无权限
        </span>
      )
    }
    if (entry?.status === "missing") {
      return <span className="text-xs text-muted-foreground">已不存在</span>
    }
    if (isCatScanning) {
      return <Skeleton className="ml-auto h-4 w-14" />
    }
    return <span className="text-xs text-muted-foreground">未扫描</span>
  }

  const detailCategoryItems = useMemo(
    () =>
      activeCategory
        ? mergedItems.filter((item) => item.category === activeCategory)
        : [],
    [activeCategory, mergedItems]
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* 顶栏 */}
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b px-4 py-3">
        <Sparkles className="size-4" />
        <PageHeader title="空间清理" loading={scanQuery.isLoading} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {scanData?.indexReady ? (
            <Badge variant="outline" className="text-xs">
              {scanMode === "full" ? "索引 + 缓存目录" : "仅 fs-index"}
              {scanData.indexUpdatedAt
                ? ` · ${formatTimestamp(Math.floor(scanData.indexUpdatedAt / 1000))}`
                : ""}
            </Badge>
          ) : null}
          {isDeleting && runningCleanupTask ? (
            <Button
              size="sm"
              variant="destructive"
              disabled={stoppingDelete}
              onClick={() => void handleStopDelete()}
            >
              <Square className="size-3.5" />
              {stoppingDelete ? "停止中…" : "停止删除"}
            </Button>
          ) : isMeasuring ? (
            <Button size="sm" variant="outline" onClick={stopMeasuring}>
              <Square className="size-3.5" />
              停止扫描
            </Button>
          ) : (
            <>
              <RefreshButton
                label="刷新索引"
                onRefresh={() => void refreshIndexOnly()}
                refreshing={scanQuery.isFetching}
                disabled={scanQuery.isFetching || isDeleting}
              />
              <Button
                size="sm"
                disabled={scanQuery.isLoading || isDeleting}
                onClick={() =>
                  void runCategoryScan({
                    categories: "all",
                    label: "全部",
                    force: false,
                  })
                }
              >
                <Sparkles />
                扫描全部
              </Button>
            </>
          )}
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        {scanQuery.isLoading ? (
          <div className="grid gap-3 md:grid-cols-3">
            {["c1", "c2", "c3", "c4", "c5", "c6"].map((k) => (
              <Skeleton key={k} className="h-36 w-full" />
            ))}
          </div>
        ) : scanQuery.isError ? (
          <Alert variant="destructive">
            <TriangleAlert />
            <AlertTitle>读取清理清单失败</AlertTitle>
            <AlertDescription>
              <div className="flex flex-wrap items-center gap-2">
                <span>{describeError(scanQuery.error)}</span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void scanQuery.refetch()}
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

            {/* 顶部 2 张核心状态卡 */}
            <div className="grid shrink-0 gap-3 md:grid-cols-2">
              <Card>
                <CardContent className="flex flex-col gap-1.5 p-3">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                      <HardDrive className="size-3.5" />
                      当前可用空间
                    </span>
                    {disk ? <span>已用 {disk.capacityPercent}%</span> : null}
                  </div>
                  <div className="font-mono text-lg font-semibold">
                    {disk ? formatBytes(disk.availableBytes) : "未知"}
                    {disk ? (
                      <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                        / {formatBytes(disk.totalBytes)}
                      </span>
                    ) : null}
                  </div>
                  {disk ? (
                    <Progress value={disk.capacityPercent} className="h-1.5" />
                  ) : null}
                </CardContent>
              </Card>

              <Card>
                <CardContent className="flex flex-col gap-1 p-3">
                  <div className="text-xs text-muted-foreground">
                    已扫描可清理体积
                  </div>
                  <div className="font-mono text-lg font-semibold">
                    {totalMeasuredCount > 0
                      ? formatBytes(totalKnownBytes)
                      : "未扫描体积"}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {totalMeasuredCount > 0
                      ? `已测 ${totalMeasuredCount} / ${mergedItems.length} 项`
                      : `fs-index 已定位 ${mergedItems.length} 项候选`}
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* 分类总览（始终保留在主页面，明细通过 Dialog 弹出） */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-md border border-dashed bg-muted/20 px-3 py-2.5 text-xs">
              <span className="text-muted-foreground">
                ① 先点卡片上的 <strong className="text-foreground">扫描</strong>{" "}
                按需统计体积；② 确认后直接点分类或单项右侧的{" "}
                <strong className="text-foreground">删除</strong> 按钮。
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={isMeasuring || isDeleting}
                onClick={() =>
                  void runCategoryScan({
                    categories: RECOMMENDED_SCAN_CATEGORIES,
                    label: "推荐类别",
                  })
                }
              >
                <CheckSquare />
                扫描推荐项
              </Button>
            </div>

            <div className="grid shrink-0 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {orderedCategories.map((cat) => {
                const Icon = CATEGORY_ICONS[cat.id]
                const stat = categoryStats.get(cat.id) ?? {
                  count: 0,
                  measuredCount: 0,
                  knownBytes: 0,
                  issueCount: 0,
                }
                const catScanning = Boolean(
                  measuring?.activeCategories.has(cat.id)
                )
                const catDeleting = deletingCategory === cat.id
                const catItems = mergedItems.filter(
                  (item) => item.category === cat.id
                )
                const hasData = stat.count > 0 || cat.includesCacheRoots

                return (
                  <Card key={cat.id} className="flex flex-col justify-between">
                    <CardHeader className="pb-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <Icon className="size-4 shrink-0 text-muted-foreground" />
                          <CardTitle className="truncate text-sm">
                            {cat.label}
                          </CardTitle>
                        </div>
                        <div className="flex shrink-0 gap-1">
                          {cat.riskLevel === "medium" ? (
                            <Badge variant="outline">中风险</Badge>
                          ) : (
                            <Badge variant="secondary">低风险</Badge>
                          )}
                        </div>
                      </div>
                      <CardDescription className="text-xs">
                        {cat.description}
                      </CardDescription>
                    </CardHeader>

                    <CardContent className="flex flex-col gap-3 pt-0">
                      <div className="rounded-md bg-muted/40 px-3 py-2">
                        {catDeleting ? (
                          <div className="flex flex-col gap-1.5 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="flex items-center gap-1.5 font-medium text-destructive">
                                <Spinner decorative className="size-3.5" />
                                {deleteProgress?.stage ?? "删除中…"}
                              </span>
                              <span className="font-mono text-muted-foreground">
                                {deleteProgress?.total
                                  ? `${deleteProgress.done}/${deleteProgress.total}`
                                  : ""}
                                {deletePercent !== null
                                  ? ` · ${deletePercent}%`
                                  : ""}
                              </span>
                            </div>
                            <Progress value={deletePercent} className="h-1.5" />
                            {deleteTarget ? (
                              <div
                                className="truncate font-mono text-[11px] text-muted-foreground"
                                title={deleteTarget}
                              >
                                {shortPath(deleteTarget, homeDir)}
                              </div>
                            ) : null}
                          </div>
                        ) : catScanning ? (
                          (() => {
                            const catProg = measuring?.byCategory[cat.id]
                            const catPct =
                              catProg && catProg.total > 0
                                ? Math.min(
                                    100,
                                    Math.round(
                                      (catProg.done / catProg.total) * 100
                                    )
                                  )
                                : 0
                            return (
                              <div className="flex flex-col gap-1.5 text-xs">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="flex items-center gap-1.5">
                                    <Spinner decorative className="size-3.5" />
                                    {catProg && catProg.total > 0
                                      ? `扫描中 ${catProg.done}/${catProg.total}`
                                      : "正在准备扫描…"}
                                  </span>
                                  <span className="flex items-center gap-2 font-mono text-muted-foreground">
                                    {stat.knownBytes > 0
                                      ? formatBytes(stat.knownBytes)
                                      : null}
                                    {catProg && catProg.total > 0
                                      ? `${catPct}%`
                                      : null}
                                  </span>
                                </div>
                                {catProg && catProg.total > 0 ? (
                                  <Progress value={catPct} className="h-1.5" />
                                ) : null}
                              </div>
                            )
                          })()
                        ) : stat.measuredCount > 0 ? (
                          <div className="flex items-baseline justify-between gap-2">
                            <span
                              className={`font-mono text-base font-semibold ${
                                stat.knownBytes >= 5 * 1024 * 1024 * 1024
                                  ? "text-destructive"
                                  : ""
                              }`}
                            >
                              {formatBytes(stat.knownBytes)}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              已测 {stat.measuredCount}/{stat.count} 项
                              {stat.issueCount > 0
                                ? ` · ${stat.issueCount} 项异常`
                                : ""}
                            </span>
                          </div>
                        ) : !cat.discovered ? (
                          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                            <span>
                              {stat.count > 0
                                ? `索引已找到 ${stat.count} 项（另含缓存）`
                                : "被 fs-index 排除"}
                            </span>
                            <Badge variant="outline" className="text-[11px]">
                              需扫描
                            </Badge>
                          </div>
                        ) : stat.count > 0 ? (
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span>已定位 {stat.count} 项</span>
                            <span className="text-muted-foreground">
                              未统计体积
                            </span>
                          </div>
                        ) : (
                          <div className="text-xs text-muted-foreground">
                            未发现匹配项目
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          variant={
                            stat.measuredCount > 0 ? "outline" : "default"
                          }
                          disabled={isMeasuring || isDeleting || !hasData}
                          onClick={() =>
                            void runCategoryScan({
                              categories: [cat.id],
                              label: cat.label,
                              force: stat.measuredCount > 0,
                            })
                          }
                        >
                          {stat.measuredCount > 0 ? "重新扫描" : "扫描"}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={stat.count === 0}
                          onClick={() => openCategoryDetail(cat.id)}
                        >
                          查看明细
                          <ArrowRight className="size-3.5" />
                        </Button>
                        {catDeleting && runningCleanupTask ? (
                          <Button
                            size="sm"
                            variant="destructive"
                            className="ml-auto"
                            disabled={stoppingDelete}
                            onClick={() => void handleStopDelete()}
                          >
                            <Square className="size-3.5" />
                            {stoppingDelete ? "停止中…" : "停止"}
                          </Button>
                        ) : catItems.length > 0 ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className="ml-auto text-destructive hover:text-destructive"
                            disabled={isDeleting}
                            aria-label={`删除${cat.label}全部 ${catItems.length} 项`}
                            onClick={() =>
                              setPendingDelete({
                                title: `确认删除「${cat.label}」全部 ${catItems.length} 项？`,
                                category: cat.id,
                                items: catItems,
                              })
                            }
                          >
                            <Trash2 className="size-3.5" />
                            删除
                          </Button>
                        ) : null}
                      </div>
                    </CardContent>
                  </Card>
                )
              })}
            </div>

            {/* 已测大项 Top 排行 */}
            {topMeasuredItems.length > 0 ? (
              <Card className="shrink-0">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">
                    最大占用 Top {topMeasuredItems.length}
                  </CardTitle>
                  <CardDescription className="text-xs">
                    直接点击右侧垃圾桶按钮确认清理单项
                  </CardDescription>
                </CardHeader>
                <CardContent className="divide-y p-0">
                  {topMeasuredItems.map((item) => (
                    <div
                      key={item.path}
                      className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/30"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-medium">
                            {item.groupLabel ?? item.name}
                          </span>
                          <Badge
                            variant="outline"
                            className="font-mono text-[11px]"
                          >
                            {item.name}
                          </Badge>
                        </div>
                        <div
                          className="truncate font-mono text-xs text-muted-foreground"
                          title={item.path}
                        >
                          {shortPath(item.path, homeDir)}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {deleteTarget === item.path ? (
                          <span className="flex items-center gap-1 text-xs text-destructive">
                            <Spinner decorative className="size-3.5" />
                            删除中
                          </span>
                        ) : (
                          <>
                            <span className="font-mono text-sm font-semibold">
                              {renderSizeCell(item)}
                            </span>
                            {isMac ? (
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                aria-label={`在 Finder 中打开 ${item.path}`}
                                title="在 Finder 中打开"
                                onClick={() =>
                                  void handleRevealInFinder(item.path)
                                }
                              >
                                <FolderOpen className="size-3.5" />
                              </Button>
                            ) : null}
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              className="text-destructive hover:text-destructive"
                              disabled={isDeleting}
                              aria-label={`删除 ${item.path}`}
                              title="删除此项"
                              onClick={() =>
                                setPendingDelete({
                                  title: `确认删除「${item.groupLabel ?? item.name}」？`,
                                  category: item.category,
                                  items: [item],
                                })
                              }
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            ) : null}

            {scanData && scanData.notes.length > 0 ? (
              <div className="shrink-0 text-xs text-muted-foreground">
                {scanData.notes.map((note) => (
                  <p key={note}>{note}</p>
                ))}
              </div>
            ) : null}
          </>
        )}
      </div>

      {/* 分类明细弹窗：不切换主页面，列表在弹窗内独立滚动 */}
      <Dialog
        open={activeCategory !== null}
        onOpenChange={(open) => {
          if (!open) setActiveCategory(null)
        }}
      >
        <WideDialogContent size="wide" layout="flex">
          {detailMeta ? (
            <>
              <DialogHeader className="shrink-0 pr-6">
                <div className="flex flex-wrap items-center gap-2">
                  <DialogTitle>{detailMeta.label}</DialogTitle>
                  <Badge
                    variant={
                      detailMeta.riskLevel === "medium"
                        ? "outline"
                        : "secondary"
                    }
                  >
                    {detailMeta.riskLevel === "medium" ? "中风险" : "低风险"}
                  </Badge>
                  <Badge variant="outline" className="font-mono">
                    {detailItems.length}/{detailCategoryItems.length} 项
                  </Badge>
                  {(() => {
                    const stat = categoryStats.get(detailMeta.id)
                    return stat && stat.knownBytes > 0 ? (
                      <span className="font-mono text-sm font-semibold">
                        {formatBytes(stat.knownBytes)}
                      </span>
                    ) : null
                  })()}
                </div>
                <DialogDescription>{detailMeta.description}</DialogDescription>
              </DialogHeader>

              {/* 弹窗内快捷操作与进度 */}
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <InputGroup className="min-w-48 flex-1">
                  <InputGroupAddon>
                    <Search />
                  </InputGroupAddon>
                  <InputGroupInput
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder="搜索项目名、路径或说明…"
                  />
                  {searchText ? (
                    <InputGroupAddon align="inline-end">
                      <InputGroupButton
                        aria-label="清空搜索"
                        onClick={() => setSearchText("")}
                      >
                        <X />
                      </InputGroupButton>
                    </InputGroupAddon>
                  ) : null}
                </InputGroup>
                <Select
                  value={sortMode}
                  onValueChange={(v) => setSortMode(v as SortMode)}
                >
                  <SelectTrigger className="w-28 text-xs">
                    <SelectValue>{SORT_LABELS[sortMode]}</SelectValue>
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
                    <SelectValue>{SIZE_FILTER_LABELS[sizeFilter]}</SelectValue>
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
                    <SelectValue>{AGE_FILTER_LABELS[ageFilter]}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">全部时间</SelectItem>
                    <SelectItem value="30d">30 天未改</SelectItem>
                    <SelectItem value="90d">90 天未改</SelectItem>
                  </SelectContent>
                </Select>
                {isDeleting &&
                deletingCategory === detailMeta.id &&
                runningCleanupTask ? (
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={stoppingDelete}
                    onClick={() => void handleStopDelete()}
                  >
                    <Square className="size-3.5" />
                    {stoppingDelete ? "停止中…" : "停止删除"}
                  </Button>
                ) : measuring?.activeCategories.has(detailMeta.id) ? (
                  <Button size="sm" variant="outline" onClick={stopMeasuring}>
                    <Square className="size-3.5" />
                    停止扫描
                  </Button>
                ) : (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isMeasuring || isDeleting}
                      onClick={() =>
                        void runCategoryScan({
                          categories: [detailMeta.id],
                          label: detailMeta.label,
                          force:
                            (categoryStats.get(detailMeta.id)?.measuredCount ??
                              0) > 0,
                        })
                      }
                    >
                      <Sparkles className="size-3.5" />
                      {(categoryStats.get(detailMeta.id)?.measuredCount ?? 0) >
                      0
                        ? "重新扫描"
                        : "扫描体积"}
                    </Button>
                    {detailCategoryItems.length > 0 ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-destructive hover:text-destructive"
                        disabled={isDeleting}
                        onClick={() =>
                          setPendingDelete({
                            title: `确认删除「${detailMeta.label}」全部 ${detailCategoryItems.length} 项？`,
                            category: detailMeta.id,
                            items: detailCategoryItems,
                          })
                        }
                      >
                        <Trash2 className="size-3.5" />
                        删除本类
                      </Button>
                    ) : null}
                  </>
                )}
              </div>

              {detailItems.length === 0 ? (
                <Empty className="shrink-0 border">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Sparkles />
                    </EmptyMedia>
                    <EmptyTitle>当前筛选下没有项目</EmptyTitle>
                    <EmptyDescription>
                      可放宽筛选条件，或点击「扫描体积」补充扫描缓存目录。
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <div className="min-h-0 flex-1 divide-y overflow-y-auto rounded-md border">
                  {detailItems.map((item) => {
                    const expanded = expandedPaths.has(item.path)
                    return (
                      <div key={item.path} className="hover:bg-muted/30">
                        <div className="flex items-center gap-2 px-3 py-2">
                          <button
                            type="button"
                            aria-expanded={expanded}
                            className="flex min-w-0 flex-1 items-center gap-2 text-left"
                            onClick={() => toggleExpanded(item.path)}
                          >
                            {expanded ? (
                              <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
                            ) : (
                              <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                            )}
                            <span
                              className="truncate text-sm font-medium"
                              title={item.path}
                            >
                              {item.groupLabel ?? item.name}
                            </span>
                            {item.groupLabel &&
                            item.groupLabel !== item.name ? (
                              <Badge
                                variant="outline"
                                className="shrink-0 font-mono text-[11px]"
                              >
                                {item.name}
                              </Badge>
                            ) : null}
                          </button>
                          <div className="flex shrink-0 items-center gap-2">
                            {deleteTarget === item.path ? (
                              <span className="flex items-center gap-1 text-xs text-destructive">
                                <Spinner decorative className="size-3.5" />
                                删除中
                              </span>
                            ) : (
                              <>
                                <div className="text-right font-mono text-sm">
                                  {renderSizeCell(item)}
                                </div>
                                {isMac ? (
                                  <Button
                                    size="icon-sm"
                                    variant="ghost"
                                    aria-label={`在 Finder 中打开 ${item.path}`}
                                    title="在 Finder 中打开"
                                    onClick={() =>
                                      void handleRevealInFinder(item.path)
                                    }
                                  >
                                    <FolderOpen className="size-3.5" />
                                  </Button>
                                ) : null}
                                <Button
                                  size="icon-sm"
                                  variant="ghost"
                                  className="text-destructive hover:text-destructive"
                                  disabled={isDeleting}
                                  aria-label={`删除 ${item.path}`}
                                  title="删除此项"
                                  onClick={() =>
                                    setPendingDelete({
                                      title: `确认删除「${item.groupLabel ?? item.name}」？`,
                                      category: item.category,
                                      items: [item],
                                    })
                                  }
                                >
                                  <Trash2 className="size-3.5" />
                                </Button>
                              </>
                            )}
                          </div>
                        </div>
                        {expanded ? (
                          <div className="flex flex-col gap-1 border-t bg-muted/20 px-9 py-2 text-xs text-muted-foreground">
                            <div className="break-all font-mono">
                              {shortPath(item.path, homeDir)}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                              <span>{item.reason}</span>
                              <span>{item.hint}</span>
                              <span>
                                最近修改：{formatAgeDays(item.mtimeMs)}
                              </span>
                            </div>
                          </div>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              )}
            </>
          ) : null}
        </WideDialogContent>
      </Dialog>

      {/* 顶部中间进度浮层：不占文档流高度，彻底避免页面跳动 */}
      {isDeleting || measuring ? (
        <div className="fixed top-3 left-1/2 z-40 flex w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 flex-col gap-2">
          {isDeleting ? (
            <div className="flex flex-col gap-2 rounded-lg border border-destructive/40 bg-background/95 p-3 text-xs shadow-lg backdrop-blur">
              <div className="flex items-center gap-2">
                <Spinner
                  decorative
                  className="size-3.5 shrink-0 text-destructive"
                />
                <span className="truncate font-medium text-destructive">
                  {deleteProgress?.stage ?? "正在执行清理任务…"}
                </span>
                {deleteProgress?.total ? (
                  <span className="shrink-0 font-mono text-muted-foreground">
                    {deleteProgress.done}/{deleteProgress.total}
                  </span>
                ) : null}
                {deletePercent !== null ? (
                  <span className="shrink-0 font-mono text-muted-foreground">
                    {deletePercent}%
                  </span>
                ) : null}
                {runningCleanupTask ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="ml-auto shrink-0 text-destructive hover:text-destructive"
                    disabled={stoppingDelete}
                    onClick={() => void handleStopDelete()}
                  >
                    <Square className="size-3" />
                    {stoppingDelete ? "停止中…" : "停止"}
                  </Button>
                ) : null}
              </div>
              <Progress value={deletePercent} className="h-1.5" />
              <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span
                  className="min-w-0 truncate font-mono"
                  title={deleteTarget ?? undefined}
                >
                  {deleteTarget
                    ? shortPath(deleteTarget, homeDir)
                    : "等待任务上报…"}
                </span>
                {deleteProgress?.bytesDone && deleteProgress.bytesDone > 0 ? (
                  <span className="shrink-0 font-mono">
                    已释放 {formatBytes(deleteProgress.bytesDone)}
                  </span>
                ) : null}
              </div>
            </div>
          ) : null}

          {measuring ? (
            <div className="flex flex-col gap-2 rounded-lg border bg-background/95 p-3 text-xs shadow-lg backdrop-blur">
              <div className="flex items-center gap-2">
                <Spinner decorative className="size-3.5 shrink-0" />
                <span className="truncate font-medium">{measuring.label}</span>
                {measuring.total > 0 ? (
                  <span className="shrink-0 font-mono text-muted-foreground">
                    {measuring.done}/{measuring.total}
                  </span>
                ) : null}
                {measurePercent !== null ? (
                  <span className="shrink-0 font-mono text-muted-foreground">
                    {measurePercent}%
                  </span>
                ) : null}
                <Button
                  size="sm"
                  variant="outline"
                  className="ml-auto shrink-0"
                  onClick={stopMeasuring}
                >
                  <Square className="size-3" />
                  停止
                </Button>
              </div>
              <Progress value={measurePercent} className="h-1.5" />
              {measuring.total === 0 ? (
                <div className="text-[11px] text-muted-foreground">
                  正在列出目录…
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      <CleanupConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null)
        }}
        title={pendingDelete?.title}
        items={confirmItems}
        mode={deleteMode}
        onModeChange={setDeleteMode}
        estimatedBytes={confirmBytes}
        unknownSizeCount={confirmUnknownCount}
        hasMediumRisk={confirmHasMediumRisk}
        busy={isDeleting}
        onConfirm={handleExecuteConfirm}
      />
    </div>
  )
}
