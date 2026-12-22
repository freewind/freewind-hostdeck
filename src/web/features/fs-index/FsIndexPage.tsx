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
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Input } from "@freewind-ui/primitives/input"
import { Label } from "@freewind-ui/primitives/label"
import { Progress } from "@freewind-ui/primitives/progress"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@freewind-ui/primitives/select"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Switch } from "@freewind-ui/primitives/switch"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@freewind-ui/primitives/tabs"
import { Textarea } from "@freewind-ui/primitives/textarea"
import {
  type FsIndexBrowseKind,
  type FsIndexBrowseMode,
  type FsIndexRebuildBody,
  type FsIndexRebuildResult,
  type FsIndexSettings,
  type FsIndexSortBy,
  TASK_KINDS,
} from "@shared/api-contract"
import { rebuildFsIndex as rebuildFsIndexApi } from "@shared/client-api"
import { describeError, formatBytes, formatTimestamp } from "@shared/format"
import { fsIndexRebuildTaskTarget } from "@shared/task-targets"
import { useQueryClient } from "@tanstack/react-query"
import { ConfirmMenu } from "@web/components/custom/ConfirmMenu"
import { PageHeader } from "@web/components/custom/PageHeader"
import { RefreshButton } from "@web/components/custom/RefreshButton"
import { registerTaskCompletion } from "@web/features/tasks/completion"
import { usePageSearchAutoFocus } from "@web/hooks/use-page-search-autofocus"
import { useTaskAction } from "@web/hooks/use-task-action"
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Database,
  File,
  Folder,
  FolderSync,
  HardDrive,
  LoaderCircle,
  RefreshCw,
  Scissors,
  Search,
  Settings,
  Square,
  Trash2,
} from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import { MountsTab } from "./MountsTab"
import {
  fsIndexKeys,
  useCancelFsIndexMutation,
  useCleanFsIndexMutation,
  useFsIndexBrowseQuery,
  useFsIndexSettingsQuery,
  useFsIndexStatusQuery,
  usePruneFsIndexMutation,
  useUpdateFsIndexSettingsMutation,
} from "./queries"
import { formatAge, syncPhaseLabel } from "./status"

const DEFAULT_SETTINGS_FALLBACK: FsIndexSettings = {
  roots: [],
  exclude: "",
  respectGitignore: true,
  workers: 0,
  defaultSearchLimit: 50,
  allowMounts: [],
  denyMounts: [],
}

const formatElapsed = (ms: number): string => {
  if (ms < 1000) return `${ms} ms`
  const sec = Math.floor(ms / 1000)
  if (sec < 60) return `${sec} 秒`
  const min = Math.floor(sec / 60)
  return `${min} 分 ${sec % 60} 秒`
}

const splitLines = (text: string): string[] =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)

const buildBreadcrumbs = (
  targetPath: string
): { label: string; path: string }[] => {
  const normalized = targetPath.trim() || "/"
  if (normalized === "/") return [{ label: "/", path: "/" }]
  const parts = normalized.split("/").filter(Boolean)
  const crumbs: { label: string; path: string }[] = [{ label: "/", path: "/" }]
  let current = ""
  for (const part of parts) {
    current = `${current}/${part}`
    crumbs.push({ label: part, path: current })
  }
  return crumbs
}

export const FsIndexPage = () => {
  const autoFocusSearch = usePageSearchAutoFocus()
  const queryClient = useQueryClient()
  const statusQuery = useFsIndexStatusQuery()
  const settingsQuery = useFsIndexSettingsQuery()
  const cleanMutation = useCleanFsIndexMutation()
  const pruneMutation = usePruneFsIndexMutation()
  const cancelMutation = useCancelFsIndexMutation()
  const updateSettingsMutation = useUpdateFsIndexSettingsMutation()

  const [activeTab, setActiveTab] = useState<"browse" | "mounts" | "settings">(
    "browse"
  )
  const [dirUpdatePath, setDirUpdatePath] = useState("")
  const [cleanDialogOpen, setCleanDialogOpen] = useState(false)
  const [fullConfirmDialog, setFullConfirmDialog] = useState<{
    open: boolean
    reason: string | null
  }>({ open: false, reason: null })
  const [skippedExpanded, setSkippedExpanded] = useState(false)

  // 浏览与检索状态
  const [browsePath, setBrowsePath] = useState("/")
  const [browsePathInput, setBrowsePathInput] = useState("/")
  const [searchInput, setSearchInput] = useState("")
  const [searchQuery, setSearchQuery] = useState("")
  const [searchMode, setSearchMode] = useState<FsIndexBrowseMode>("fuzzy")
  const [kindFilter, setKindFilter] = useState<FsIndexBrowseKind>("all")
  const [sortBy, setSortBy] = useState<FsIndexSortBy>("size")

  // 设置表单草稿状态（null 表示直接展示服务端当前配置，避免 useEffect setState）
  const [settingsDraft, setSettingsDraft] = useState<{
    rootsText: string
    excludeText: string
    respectGitignore: boolean
    workersInput: string
    limitInput: string
  } | null>(null)
  const serverSettings = settingsQuery.data ?? DEFAULT_SETTINGS_FALLBACK
  const formValues = settingsDraft ?? {
    rootsText: serverSettings.roots.join("\n"),
    excludeText: serverSettings.exclude,
    respectGitignore: serverSettings.respectGitignore,
    workersInput: String(serverSettings.workers),
    limitInput: String(serverSettings.defaultSearchLimit),
  }
  const { rootsText, excludeText, respectGitignore, workersInput, limitInput } =
    formValues
  const settingsDirty = settingsDraft !== null
  const patchSettingsDraft = (patch: Partial<typeof formValues>) =>
    setSettingsDraft({ ...formValues, ...patch })

  useEffect(() => {
    return registerTaskCompletion(TASK_KINDS.fsIndexRebuild, () => {
      void queryClient.invalidateQueries({ queryKey: fsIndexKeys.all })
    })
  }, [queryClient])

  const rebuildAction = useTaskAction<FsIndexRebuildResult, FsIndexRebuildBody>(
    {
      kind: TASK_KINDS.fsIndexRebuild,
      target: (payload) =>
        fsIndexRebuildTaskTarget(payload.scope ?? "incremental", payload.path),
      run: (requestId, payload) => rebuildFsIndexApi(requestId, payload),
      onCompleted: (result) => {
        if (result.mode === "requires_full_scan") {
          setFullConfirmDialog({
            open: true,
            reason:
              result.fallbackReason ??
              "当前索引无法增量更新，需要全量重扫磁盘。",
          })
          return
        }
        void queryClient.invalidateQueries({ queryKey: fsIndexKeys.all })
        const scopeLabel =
          result.scope === "full"
            ? "全量重建"
            : result.scope === "directory"
              ? "目录更新"
              : "增量更新"
        toast.success(
          `${scopeLabel}完成（${result.dirCount.toLocaleString()} 目录 / ${result.fileCount.toLocaleString()} 文件，耗时 ${result.elapsedMs} ms）`
        )
      },
    }
  )

  const status = statusQuery.data
  const isReady = Boolean(status?.ready)
  const prevUpdatingRef = useRef<boolean>(false)

  useEffect(() => {
    const isUpdatingNow = Boolean(
      status?.updating || status?.freshness === "syncing"
    )
    if (prevUpdatingRef.current && !isUpdatingNow) {
      void queryClient.invalidateQueries({ queryKey: fsIndexKeys.all })
    }
    prevUpdatingRef.current = isUpdatingNow
  }, [queryClient, status?.freshness, status?.updating])

  const browseQuery = useFsIndexBrowseQuery(
    {
      path: browsePath,
      query: searchQuery,
      mode: searchMode,
      kind: kindFilter,
      sort: sortBy,
      order: sortBy === "name" || sortBy === "path" ? "asc" : "desc",
      limit: 0,
    },
    activeTab === "browse" && isReady
  )

  const breadcrumbs = useMemo(() => buildBreadcrumbs(browsePath), [browsePath])

  const navigateTo = (target: string) => {
    const next = target.trim() || "/"
    setBrowsePath(next)
    setBrowsePathInput(next)
    setSearchQuery("")
    setSearchInput("")
  }

  const handleSaveSettings = async () => {
    const workers = Number.parseInt(workersInput, 10)
    const defaultSearchLimit = Number.parseInt(limitInput, 10)
    if (Number.isNaN(workers) || workers < 0 || workers > 256) {
      toast.error("扫描线程数需为 0 ~ 256 的整数（0 表示自动）")
      return
    }
    if (
      Number.isNaN(defaultSearchLimit) ||
      defaultSearchLimit < 1 ||
      defaultSearchLimit > 10000
    ) {
      toast.error("默认搜索上限需为 1 ~ 10000 的整数")
      return
    }
    try {
      await updateSettingsMutation.mutateAsync({
        roots: splitLines(rootsText),
        exclude: excludeText,
        respectGitignore,
        workers,
        defaultSearchLimit,
        allowMounts: serverSettings.allowMounts,
        denyMounts: serverSettings.denyMounts,
      })
      setSettingsDraft(null)
      toast.success("已保存 freewind-fs-index 配置并通过校验")
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleClean = async () => {
    try {
      const res = await cleanMutation.mutateAsync()
      setCleanDialogOpen(false)
      toast.success(res.removed ? "已清空索引文件" : "索引文件原本不存在")
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handlePrune = async () => {
    try {
      const res = await pruneMutation.mutateAsync()
      if (!res.changed) {
        toast.info("索引已与最新排除规则及挂载策略一致，无需裁剪")
        return
      }
      toast.success(
        `零扫盘裁剪完成：移除 ${res.removedEntries} 项索引、${res.removedSkipped} 条跳过记录（耗时 ${res.elapsedMs} ms）`
      )
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleCancel = async () => {
    try {
      const res = await cancelMutation.mutateAsync()
      if (res.cancelled) {
        toast.success(`已发送停止信号：${res.message}`)
      } else {
        toast.info(res.message)
      }
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const activeTask = rebuildAction.task
  const isSyncing = Boolean(
    (activeTask && activeTask.status === "running") ||
      status?.updating ||
      status?.freshness === "syncing"
  )
  const isBusy =
    rebuildAction.busy || cleanMutation.isPending || pruneMutation.isPending

  return (
    <div className="flex h-full min-h-0 flex-col overflow-auto">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <PageHeader title="文件索引" loading={statusQuery.isLoading} />
      </header>

      <div className="flex flex-col gap-4 p-4">
        {/* 状态概览卡片 */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Database className="size-4 text-muted-foreground" />
                <CardTitle className="text-base">索引状态概览</CardTitle>
                {statusQuery.isLoading ? (
                  <Skeleton className="h-5 w-16" />
                ) : status?.freshness === "syncing" ? (
                  <Badge variant="secondary" className="gap-1">
                    <LoaderCircle className="size-3 animate-spin" />
                    同步中
                  </Badge>
                ) : status?.freshness === "stale" ? (
                  <Badge variant="destructive">已过期</Badge>
                ) : isReady ? (
                  <Badge variant="default">最新</Badge>
                ) : (
                  <Badge variant="secondary">未建立</Badge>
                )}
                {status ? (
                  <Badge
                    variant={status.watchRunning ? "outline" : "secondary"}
                  >
                    {status.watchRunning
                      ? `自动监听中${status.watchPid ? ` (PID ${status.watchPid})` : ""}`
                      : status.watchInstalled
                        ? "自动监听未运行"
                        : "未安装自动监听"}
                  </Badge>
                ) : null}
                {status ? (
                  <Badge
                    variant={
                      status.incrementalCapable ? "outline" : "secondary"
                    }
                  >
                    {status.incrementalCapable ? "支持增量更新" : "仅全量模式"}
                  </Badge>
                ) : null}
              </div>
              <RefreshButton
                variant="ghost"
                onRefresh={() => void statusQuery.refetch()}
                refreshing={statusQuery.isFetching}
                disabled={statusQuery.isFetching}
              />
            </div>
            {status ? (
              <CardDescription className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                <span>
                  最近更新：
                  {status.updatedAt
                    ? `${formatTimestamp(status.updatedAt)}${formatAge(status.ageMs) ? `（${formatAge(status.ageMs)}）` : ""}`
                    : "从未更新"}
                </span>
                {status.builtAt ? (
                  <span>首次构建：{formatTimestamp(status.builtAt)}</span>
                ) : null}
                {status.eventLag !== null ? (
                  <span>事件滞后：{status.eventLag.toLocaleString()}</span>
                ) : null}
                <span>索引文件：{status.indexPath}</span>
                {status.roots.length > 0 ? (
                  <span>根路径：{status.roots.join(", ")}</span>
                ) : null}
              </CardDescription>
            ) : null}
          </CardHeader>

          <CardContent className="flex flex-col gap-4">
            {statusQuery.isLoading ? (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                {["dirs", "files", "size", "alloc", "idx"].map((k) => (
                  <Skeleton key={k} className="h-14 w-full" />
                ))}
              </div>
            ) : status ? (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                <div className="rounded-md border p-2.5">
                  <div className="text-xs text-muted-foreground">目录数</div>
                  <div className="mt-1 font-mono text-base font-semibold">
                    {status.dirCount.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-md border p-2.5">
                  <div className="text-xs text-muted-foreground">文件数</div>
                  <div className="mt-1 font-mono text-base font-semibold">
                    {status.fileCount.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-md border p-2.5">
                  <div className="text-xs text-muted-foreground">
                    逻辑总大小
                  </div>
                  <div className="mt-1 font-mono text-base font-semibold">
                    {formatBytes(status.totalSize)}
                  </div>
                </div>
                <div className="rounded-md border p-2.5">
                  <div className="text-xs text-muted-foreground">占盘大小</div>
                  <div className="mt-1 font-mono text-base font-semibold">
                    {formatBytes(status.totalAllocatedSize)}
                  </div>
                </div>
                <div className="rounded-md border p-2.5">
                  <div className="text-xs text-muted-foreground">索引体积</div>
                  <div className="mt-1 font-mono text-base font-semibold">
                    {formatBytes(status.indexSizeBytes)}
                  </div>
                </div>
              </div>
            ) : null}

            {status?.ready &&
            (status.stale ||
              status.configRootsChanged ||
              status.configExcludeChanged) ? (
              <Alert variant="destructive">
                <AlertTriangle className="size-4" />
                <AlertTitle>索引状态需要关注</AlertTitle>
                <AlertDescription className="text-xs">
                  {status.staleReason ??
                    (status.configExcludeChanged
                      ? "排除规则已变更，建议点击「裁剪索引」即时生效（无需重扫）。"
                      : "当前索引可能已过期，建议执行重建。")}
                  {status.configRootsChanged
                    ? `（配置根目录：${status.configRoots.join(", ")}）`
                    : ""}
                </AlertDescription>
              </Alert>
            ) : null}

            {status && status.pendingMountsCount > 0 ? (
              <Alert>
                <HardDrive className="size-4" />
                <AlertTitle className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    检测到 {status.pendingMountsCount}{" "}
                    个待确认挂载点（默认不索引）
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setActiveTab("mounts")}
                  >
                    去处理
                  </Button>
                </AlertTitle>
                <AlertDescription className="text-xs">
                  可在「挂载管理」中预览其直接子项后决定允许或禁止，决策后不再重复提示。
                </AlertDescription>
              </Alert>
            ) : null}

            {status &&
            !status.incrementalCapable &&
            status.incrementalReason ? (
              <div className="text-xs text-muted-foreground">
                增量不可用原因：{status.incrementalReason}
              </div>
            ) : null}

            {/* 跳过 / 无权限路径明细 */}
            {status && status.skippedCount > 0 ? (
              <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3">
                <button
                  type="button"
                  className="flex w-full items-center justify-between text-left text-xs font-medium text-amber-700 dark:text-amber-400"
                  onClick={() => setSkippedExpanded((v) => !v)}
                >
                  <span className="flex items-center gap-1.5">
                    <AlertTriangle className="size-3.5" />
                    跳过 / 无权限路径（共 {status.skippedCount} 条）
                  </span>
                  {skippedExpanded ? (
                    <ChevronDown className="size-3.5" />
                  ) : (
                    <ChevronRight className="size-3.5" />
                  )}
                </button>
                {skippedExpanded ? (
                  <div className="mt-2 max-h-48 overflow-auto rounded border bg-background">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="text-xs">路径</TableHead>
                          <TableHead className="text-xs">原因</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {status.skippedPaths.map((item) => (
                          <TableRow key={item.path}>
                            <TableCell className="font-mono text-xs">
                              {item.path}
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {item.reason}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* 操作区（日常变更由 watch 自动同步，此处仅保留兜底维护） */}
            <div className="flex flex-wrap items-center gap-2 border-t pt-3">
              <Button
                size="sm"
                variant="outline"
                disabled={isBusy}
                onClick={() =>
                  setFullConfirmDialog({ open: true, reason: null })
                }
              >
                {rebuildAction.busy ? (
                  <LoaderCircle className="size-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="size-3.5" />
                )}
                强制全量重建
              </Button>
              <div className="flex items-center gap-1.5">
                <Input
                  value={dirUpdatePath}
                  onChange={(e) => setDirUpdatePath(e.target.value)}
                  placeholder="输入目录路径局部更新…"
                  className="h-8 w-56 text-xs"
                  disabled={isBusy}
                />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={isBusy || dirUpdatePath.trim().length === 0}
                  onClick={() =>
                    void rebuildAction.run({
                      scope: "directory",
                      path: dirUpdatePath.trim(),
                    })
                  }
                >
                  <FolderSync className="size-3.5" />
                  更新目录
                </Button>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={isBusy || !isReady}
                onClick={() => void handlePrune()}
              >
                {pruneMutation.isPending ? (
                  <LoaderCircle className="size-3.5 animate-spin" />
                ) : (
                  <Scissors className="size-3.5" />
                )}
                裁剪索引
              </Button>
              {isSyncing ? (
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={cancelMutation.isPending}
                  onClick={() => void handleCancel()}
                >
                  {cancelMutation.isPending ? (
                    <LoaderCircle className="size-3.5 animate-spin" />
                  ) : (
                    <Square className="size-3.5" />
                  )}
                  停止扫描
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="destructive"
                className="ml-auto"
                disabled={isBusy || !isReady}
                onClick={() => setCleanDialogOpen(true)}
              >
                <Trash2 className="size-3.5" />
                清空索引
              </Button>
            </div>

            {/* 实时同步进度（同时覆盖网页手动触发任务与后台 watch / CLI 同步） */}
            {(activeTask && activeTask.status === "running") ||
            status?.updating ||
            status?.syncProgress
              ? (() => {
                  const taskProg =
                    activeTask?.status === "running"
                      ? activeTask.progress
                      : null
                  const liveProg = status?.syncProgress ?? null

                  const stage = liveProg
                    ? syncPhaseLabel(liveProg.phase, liveProg.mode)
                    : (taskProg?.stage ?? "正在同步索引…")
                  const dirDone =
                    liveProg?.changedDirsDone ??
                    (taskProg?.total ? taskProg.done : null)
                  const dirTotal =
                    liveProg?.changedDirsTotal ?? taskProg?.total ?? null
                  const percent =
                    dirTotal && dirTotal > 0 && dirDone !== null
                      ? Math.min(100, Math.round((dirDone / dirTotal) * 100))
                      : null
                  const scannedDirs = liveProg?.dirs ?? null
                  const scannedFiles = liveProg?.files ?? null
                  const scannedNodes =
                    scannedDirs === null &&
                    scannedFiles === null &&
                    !dirTotal &&
                    taskProg?.done
                      ? taskProg.done
                      : null
                  const bytesDone =
                    liveProg?.totalSize ?? taskProg?.bytesDone ?? 0
                  const currentTarget =
                    liveProg?.currentPath ?? taskProg?.currentTarget ?? null
                  const elapsedMs = liveProg?.elapsedMs ?? null

                  const hasDetail = Boolean(
                    dirTotal ||
                      scannedDirs ||
                      scannedFiles ||
                      scannedNodes ||
                      bytesDone ||
                      elapsedMs !== null ||
                      currentTarget
                  )

                  return (
                    <Alert
                      className={
                        hasDetail
                          ? undefined
                          : "items-center [&>svg]:row-span-1 [&>svg]:translate-y-0"
                      }
                    >
                      <LoaderCircle className="animate-spin" />
                      <AlertTitle className="flex flex-wrap items-center justify-between gap-2">
                        <span>{stage}</span>
                        <span className="flex items-center gap-2">
                          {percent !== null ? (
                            <span className="font-mono text-xs text-muted-foreground">
                              {percent}%
                            </span>
                          ) : null}
                          <Button
                            size="sm"
                            variant="destructive"
                            disabled={cancelMutation.isPending}
                            onClick={() => void handleCancel()}
                          >
                            {cancelMutation.isPending ? (
                              <LoaderCircle className="size-3.5 animate-spin" />
                            ) : (
                              <Square className="size-3.5" />
                            )}
                            停止
                          </Button>
                        </span>
                      </AlertTitle>
                      {hasDetail ? (
                        <AlertDescription className="flex flex-col gap-2 text-xs">
                          {percent !== null ? (
                            <Progress value={percent} className="h-1.5" />
                          ) : null}
                          <div className="flex flex-wrap gap-x-4 gap-y-1">
                            {dirTotal && dirDone !== null ? (
                              <span>
                                目录进度：{dirDone.toLocaleString()} /{" "}
                                {dirTotal.toLocaleString()}
                              </span>
                            ) : null}
                            {scannedDirs !== null && scannedFiles !== null ? (
                              <span>
                                已扫描：{scannedDirs.toLocaleString()} 目录 /{" "}
                                {scannedFiles.toLocaleString()} 文件
                              </span>
                            ) : scannedNodes ? (
                              <span>
                                已扫描节点：{scannedNodes.toLocaleString()}
                              </span>
                            ) : null}
                            {bytesDone > 0 ? (
                              <span>已统计：{formatBytes(bytesDone)}</span>
                            ) : null}
                            {elapsedMs !== null ? (
                              <span>已耗时：{formatElapsed(elapsedMs)}</span>
                            ) : null}
                          </div>
                          {currentTarget ? (
                            <div className="truncate font-mono text-[11px] text-muted-foreground">
                              {currentTarget}
                            </div>
                          ) : null}
                        </AlertDescription>
                      ) : null}
                    </Alert>
                  )
                })()
              : null}
          </CardContent>
        </Card>

        {/* 内容浏览、挂载管理与配置 Tabs */}
        <Tabs
          value={activeTab}
          onValueChange={(v) =>
            setActiveTab(v as "browse" | "mounts" | "settings")
          }
        >
          <TabsList>
            <TabsTrigger value="browse" className="gap-1.5">
              <Search className="size-3.5" />
              索引内容
            </TabsTrigger>
            <TabsTrigger value="mounts" className="gap-1.5">
              <HardDrive className="size-3.5" />
              挂载管理
              {status && status.pendingMountsCount > 0 ? (
                <Badge
                  variant="outline"
                  className="ml-0.5 border-amber-500/40 px-1 text-[10px] text-amber-700 dark:text-amber-400"
                >
                  {status.pendingMountsCount}
                </Badge>
              ) : null}
            </TabsTrigger>
            <TabsTrigger value="settings" className="gap-1.5">
              <Settings className="size-3.5" />
              索引设置
            </TabsTrigger>
          </TabsList>

          <TabsContent value="browse" className="mt-3">
            {!isReady ? (
              <Empty className="border">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Database />
                  </EmptyMedia>
                  <EmptyTitle>尚未建立索引</EmptyTitle>
                  <EmptyDescription>
                    点击上方「强制全量重建」构建索引后即可浏览与检索。
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <Card>
                <CardHeader className="gap-3 pb-3">
                  {/* 路径面包屑 */}
                  <div className="flex flex-wrap items-center gap-1 text-xs">
                    {breadcrumbs.map((crumb, idx) => (
                      <span
                        key={crumb.path}
                        className="flex items-center gap-1"
                      >
                        {idx > 0 ? (
                          <ChevronRight className="size-3 text-muted-foreground" />
                        ) : null}
                        <button
                          type="button"
                          className="rounded px-1.5 py-0.5 font-mono hover:bg-muted"
                          onClick={() => navigateTo(crumb.path)}
                        >
                          {crumb.label}
                        </button>
                      </span>
                    ))}
                  </div>

                  {/* 路径跳转 & 目录内搜索工具条 */}
                  <div className="flex flex-wrap items-center gap-2">
                    <form
                      className="flex items-center gap-1.5"
                      onSubmit={(e) => {
                        e.preventDefault()
                        navigateTo(browsePathInput)
                      }}
                    >
                      <Input
                        value={browsePathInput}
                        onChange={(e) => setBrowsePathInput(e.target.value)}
                        placeholder="目录路径"
                        className="h-8 w-56 font-mono text-xs"
                      />
                      <Button type="submit" size="sm" variant="outline">
                        打开
                      </Button>
                    </form>

                    <form
                      className="flex flex-1 items-center gap-1.5"
                      onSubmit={(e) => {
                        e.preventDefault()
                        setSearchQuery(searchInput.trim())
                      }}
                    >
                      <Input
                        autoFocus={autoFocusSearch}
                        value={searchInput}
                        onChange={(e) => setSearchInput(e.target.value)}
                        placeholder="在当前目录内检索文件名…"
                        className="h-8 min-w-48 flex-1 text-xs"
                      />
                      <Select
                        value={searchMode}
                        onValueChange={(v) =>
                          setSearchMode(v as FsIndexBrowseMode)
                        }
                      >
                        <SelectTrigger className="h-8 w-28 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="fuzzy">模糊</SelectItem>
                          <SelectItem value="substring">子串</SelectItem>
                          <SelectItem value="wildcard">通配</SelectItem>
                          <SelectItem value="exact">精确</SelectItem>
                        </SelectContent>
                      </Select>
                      <Select
                        value={kindFilter}
                        onValueChange={(v) =>
                          setKindFilter(v as FsIndexBrowseKind)
                        }
                      >
                        <SelectTrigger className="h-8 w-24 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">全部</SelectItem>
                          <SelectItem value="dir">目录</SelectItem>
                          <SelectItem value="file">文件</SelectItem>
                        </SelectContent>
                      </Select>
                      <Select
                        value={sortBy}
                        onValueChange={(v) => setSortBy(v as FsIndexSortBy)}
                      >
                        <SelectTrigger className="h-8 w-28 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="size">按大小</SelectItem>
                          <SelectItem value="allocated">按占盘</SelectItem>
                          <SelectItem value="mtime">按修改时间</SelectItem>
                          <SelectItem value="name">按名称</SelectItem>
                          <SelectItem value="score">按相关度</SelectItem>
                        </SelectContent>
                      </Select>
                      <Button type="submit" size="sm">
                        <Search className="size-3.5" />
                        检索
                      </Button>
                      {searchQuery ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setSearchInput("")
                            setSearchQuery("")
                          }}
                        >
                          清除
                        </Button>
                      ) : null}
                    </form>
                  </div>
                </CardHeader>

                <CardContent>
                  {browseQuery.isLoading ? (
                    <Skeleton className="h-48 w-full" />
                  ) : browseQuery.error ? (
                    <Alert variant="destructive">
                      <AlertDescription>
                        {describeError(browseQuery.error)}
                      </AlertDescription>
                    </Alert>
                  ) : browseQuery.data ? (
                    <div className="flex flex-col gap-2">
                      <div className="text-xs text-muted-foreground">
                        {browseQuery.data.mode === "search"
                          ? `检索命中 ${browseQuery.data.totalCount.toLocaleString()} 项（展示 ${browseQuery.data.items.length} 项）`
                          : `目录共 ${browseQuery.data.totalCount.toLocaleString()} 个直接子项`}
                        {browseQuery.data.truncated ? "（已截断）" : ""}
                      </div>
                      <div className="max-h-[520px] overflow-auto rounded-md border">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>名称</TableHead>
                              <TableHead className="w-28 text-right">
                                逻辑大小
                              </TableHead>
                              <TableHead className="w-28 text-right">
                                占盘大小
                              </TableHead>
                              <TableHead className="w-40 text-right">
                                修改时间
                              </TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {browseQuery.data.items.length === 0 ? (
                              <TableRow>
                                <TableCell
                                  colSpan={4}
                                  className="py-8 text-center text-xs text-muted-foreground"
                                >
                                  无匹配条目
                                </TableCell>
                              </TableRow>
                            ) : (
                              browseQuery.data.items.map((item) => (
                                <TableRow key={item.path}>
                                  <TableCell className="max-w-md">
                                    <div className="flex items-center gap-2">
                                      {item.kind === "dir" ? (
                                        <Folder className="size-4 shrink-0 text-amber-500" />
                                      ) : (
                                        <File className="size-4 shrink-0 text-muted-foreground" />
                                      )}
                                      {item.kind === "dir" ? (
                                        <button
                                          type="button"
                                          className="truncate text-left font-medium hover:underline"
                                          onClick={() => navigateTo(item.path)}
                                        >
                                          {item.name}
                                        </button>
                                      ) : (
                                        <span className="truncate">
                                          {item.name}
                                        </span>
                                      )}
                                    </div>
                                    {browseQuery.data.mode === "search" ? (
                                      <div className="truncate pl-6 font-mono text-[11px] text-muted-foreground">
                                        {item.path}
                                      </div>
                                    ) : null}
                                  </TableCell>
                                  <TableCell className="text-right font-mono text-xs">
                                    {formatBytes(item.size)}
                                  </TableCell>
                                  <TableCell className="text-right font-mono text-xs text-muted-foreground">
                                    {formatBytes(item.allocatedSize)}
                                  </TableCell>
                                  <TableCell className="text-right font-mono text-xs text-muted-foreground">
                                    {item.mtime > 0
                                      ? formatTimestamp(item.mtime)
                                      : "-"}
                                  </TableCell>
                                </TableRow>
                              ))
                            )}
                          </TableBody>
                        </Table>
                      </div>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            )}
          </TabsContent>

          <TabsContent value="mounts" className="mt-3">
            <MountsTab enabled={activeTab === "mounts"} />
          </TabsContent>

          <TabsContent value="settings" className="mt-3">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  freewind-fs-index 配置（config.toml）
                </CardTitle>
                <CardDescription className="text-xs">
                  直接读写{" "}
                  {status?.configPath ?? "~/.freewind-fs-index/config.toml"}
                  ，保存前会自动执行 config check 校验。
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {settingsQuery.isLoading ? (
                  <Skeleton className="h-64 w-full" />
                ) : (
                  <>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="fs-index-roots">
                        索引根路径（roots，每行一个，留空表示自动）
                      </Label>
                      <Textarea
                        id="fs-index-roots"
                        rows={3}
                        className="font-mono text-xs"
                        value={rootsText}
                        onChange={(e) =>
                          patchSettingsDraft({ rootsText: e.target.value })
                        }
                        placeholder="例如：/Users/alice"
                      />
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="fs-index-exclude">
                        排除规则（exclude，.gitignore 风格）
                      </Label>
                      <Textarea
                        id="fs-index-exclude"
                        rows={10}
                        className="font-mono text-xs"
                        value={excludeText}
                        onChange={(e) =>
                          patchSettingsDraft({ excludeText: e.target.value })
                        }
                      />
                    </div>

                    <div className="flex items-center justify-between gap-4 rounded-md border p-3">
                      <div className="flex flex-col gap-0.5">
                        <Label htmlFor="fs-index-respect-gitignore">
                          自动遵守 Git Ignore 规则（respect_gitignore）
                        </Label>
                        <p className="text-xs text-muted-foreground">
                          同时生效全局 gitignore、仓库 .git/info/exclude
                          与各级项目 .gitignore，跳过构建产物与忽略文件。
                        </p>
                      </div>
                      <Switch
                        id="fs-index-respect-gitignore"
                        checked={respectGitignore}
                        onCheckedChange={(checked) =>
                          patchSettingsDraft({
                            respectGitignore: Boolean(checked),
                          })
                        }
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="fs-index-workers">
                          并发扫描线程数（workers，0 表示自动）
                        </Label>
                        <Input
                          id="fs-index-workers"
                          type="number"
                          min={0}
                          max={256}
                          value={workersInput}
                          onChange={(e) =>
                            patchSettingsDraft({ workersInput: e.target.value })
                          }
                        />
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="fs-index-limit">
                          默认搜索条数上限（default_search_limit）
                        </Label>
                        <Input
                          id="fs-index-limit"
                          type="number"
                          min={1}
                          max={10000}
                          value={limitInput}
                          onChange={(e) =>
                            patchSettingsDraft({ limitInput: e.target.value })
                          }
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-2">
                      <Button
                        size="sm"
                        disabled={
                          !settingsDirty || updateSettingsMutation.isPending
                        }
                        onClick={() => void handleSaveSettings()}
                      >
                        {updateSettingsMutation.isPending ? (
                          <LoaderCircle className="size-3.5 animate-spin" />
                        ) : null}
                        保存并校验配置
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!settingsDirty}
                        onClick={() => setSettingsDraft(null)}
                      >
                        撤销修改
                      </Button>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>

      {/* 全量重扫确认弹窗 */}
      <ConfirmMenu
        open={fullConfirmDialog.open}
        onOpenChange={(open) =>
          setFullConfirmDialog((prev) => ({ ...prev, open }))
        }
        actionText="全量重扫"
        busy={isBusy}
        onConfirm={() => {
          setFullConfirmDialog({ open: false, reason: null })
          void rebuildAction.run({ scope: "full" })
        }}
      />

      {/* 清空索引确认弹窗 */}
      <ConfirmMenu
        open={cleanDialogOpen}
        onOpenChange={setCleanDialogOpen}
        actionText="清空索引"
        variant="destructive"
        busy={cleanMutation.isPending}
        onConfirm={() => void handleClean()}
      />
    </div>
  )
}
