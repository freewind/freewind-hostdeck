import {
  type FsIndexBrowseKind,
  type FsIndexBrowseMode,
  type FsIndexDeleteBody,
  type FsIndexRebuildBody,
  type FsIndexRebuildResult,
  type FsIndexSettings,
  TASK_KINDS,
} from "@shared/api-contract"
import {
  checkFsIndexIncremental,
  rebuildFsIndex as rebuildFsIndexApi,
} from "@shared/client-api"
import { describeError, formatBytes, formatTimestamp } from "@shared/format"
import { fsIndexRebuildTaskTarget } from "@shared/task-targets"
import { useQueryClient } from "@tanstack/react-query"
import { PageHeader } from "@web/components/custom/PageHeader"
import { Alert, AlertDescription, AlertTitle } from "@web/components/ui/alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@web/components/ui/alert-dialog"
import { Badge } from "@web/components/ui/badge"
import { Button } from "@web/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@web/components/ui/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@web/components/ui/empty"
import { Input } from "@web/components/ui/input"
import { Label } from "@web/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@web/components/ui/select"
import { Skeleton } from "@web/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@web/components/ui/table"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@web/components/ui/tabs"
import { Textarea } from "@web/components/ui/textarea"
import { registerTaskCompletion } from "@web/features/tasks/completion"
import { useTaskAction } from "@web/hooks/use-task-action"
import {
  AlertTriangle,
  ChevronRight,
  Database,
  File,
  Folder,
  FolderSync,
  GitMerge,
  LoaderCircle,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
} from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { toast } from "sonner"
import {
  fsIndexKeys,
  useDeleteFsIndexMutation,
  useFsIndexBrowseQuery,
  useFsIndexDetailsQuery,
  useFsIndexSettingsQuery,
  useMergeFsIndexMutation,
  useRefreshFsIndexMutation,
  useUpdateFsIndexSettingsMutation,
} from "./queries"

type TabKey = "files" | "browse" | "settings"

type PendingDelete = {
  title: string
  description: string
  body: FsIndexDeleteBody
}

type BrowseSource =
  | { kind: "unified" }
  | { kind: "snapshot"; id: number }
  | { kind: "patch"; id: string }

const DEFAULT_SETTINGS_FALLBACK: FsIndexSettings = {
  prunePaths: [
    "/System",
    "/Volumes",
    "/dev",
    "/net",
    "/home",
    "/cores",
    "/.vol",
    "/private/var/vm",
  ],
  foldedNames: [
    "node_modules",
    ".git",
    ".venv",
    "venv",
    ".build",
    "DerivedData",
    "Pods",
    ".cache",
    "__pycache__",
    ".next",
    ".nuxt",
    ".gradle",
    ".cargo",
    ".npm",
    ".pnpm-store",
  ],
  statWorkers: 8,
  inlineMutationLimit: 2000,
  mutationWalkBudget: 50000,
  keepSnapshots: 12,
  defaultSearchLimit: 50,
}

const splitLines = (text: string): string[] =>
  text
    .split(/[\r\n]+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)

const buildBreadcrumbs = (
  target: string
): { label: string; path: string }[] => {
  if (target === "/" || target === "") return [{ label: "/", path: "/" }]
  const parts = target.split("/").filter(Boolean)
  const crumbs = [{ label: "/", path: "/" }]
  let current = ""
  for (const part of parts) {
    current += `/${part}`
    crumbs.push({ label: part, path: current })
  }
  return crumbs
}

export const FsIndexPage = () => {
  const queryClient = useQueryClient()
  const [activeTab, setActiveTab] = useState<TabKey>("files")
  const [dirRebuildInput, setDirRebuildInput] = useState("")
  const [refreshPathsInput, setRefreshPathsInput] = useState("")
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null)
  const [checkingIncremental, setCheckingIncremental] = useState(false)
  const [fullRebuildConfirmReason, setFullRebuildConfirmReason] = useState<
    string | null
  >(null)

  // 索引内容浏览状态
  const [browseSource, setBrowseSource] = useState<BrowseSource>({
    kind: "unified",
  })
  const [browsePath, setBrowsePath] = useState("/")
  const [browseSearchDraft, setBrowseSearchDraft] = useState("")
  const [browseSearchQuery, setBrowseSearchQuery] = useState("")
  const [browseMode, setBrowseMode] = useState<FsIndexBrowseMode>("substring")
  const [browseKind, setBrowseKind] = useState<FsIndexBrowseKind>("all")

  // 设置表单草稿：未编辑时直接派生自服务端配置，避免 useEffect 同步 state
  const [settingsDraft, setSettingsDraft] = useState<{
    prunePathsText: string
    foldedNamesText: string
    statWorkers: string
    inlineMutationLimit: string
    mutationWalkBudget: string
    keepSnapshots: string
    defaultSearchLimit: string
  } | null>(null)

  const detailsQuery = useFsIndexDetailsQuery()
  const settingsQuery = useFsIndexSettingsQuery()
  const refreshMutation = useRefreshFsIndexMutation()
  const deleteMutation = useDeleteFsIndexMutation()
  const mergeMutation = useMergeFsIndexMutation()
  const updateSettingsMutation = useUpdateFsIndexSettingsMutation()

  const browseParams = useMemo(
    () => ({
      path: browsePath,
      ...(browseSearchQuery ? { query: browseSearchQuery } : {}),
      mode: browseMode,
      kind: browseKind,
      ...(browseSource.kind === "snapshot"
        ? { snapshotId: browseSource.id }
        : {}),
      ...(browseSource.kind === "patch" ? { patchId: browseSource.id } : {}),
      limit: 200,
    }),
    [browsePath, browseSearchQuery, browseMode, browseKind, browseSource]
  )
  const browseQuery = useFsIndexBrowseQuery(
    browseParams,
    activeTab === "browse"
  )

  const baseSettings = settingsQuery.data ?? DEFAULT_SETTINGS_FALLBACK
  const settingsForm = settingsDraft ?? {
    prunePathsText: baseSettings.prunePaths.join("\n"),
    foldedNamesText: baseSettings.foldedNames.join("\n"),
    statWorkers: String(baseSettings.statWorkers),
    inlineMutationLimit: String(baseSettings.inlineMutationLimit),
    mutationWalkBudget: String(baseSettings.mutationWalkBudget),
    keepSnapshots: String(baseSettings.keepSnapshots),
    defaultSearchLimit: String(baseSettings.defaultSearchLimit),
  }
  const updateSettingsField = (patch: Partial<typeof settingsForm>): void => {
    setSettingsDraft({ ...settingsForm, ...patch })
  }

  useEffect(() => {
    return registerTaskCompletion(TASK_KINDS.fsIndexRebuild, () => {
      void queryClient.invalidateQueries({ queryKey: fsIndexKeys.all })
    })
  }, [queryClient])

  const rebuildAction = useTaskAction<FsIndexRebuildResult, FsIndexRebuildBody>(
    {
      kind: TASK_KINDS.fsIndexRebuild,
      target: (payload) =>
        fsIndexRebuildTaskTarget(payload.scope ?? "full", payload.path),
      run: (requestId, payload) => rebuildFsIndexApi(requestId, payload),
      onCompleted: (result) => {
        void queryClient.invalidateQueries({ queryKey: fsIndexKeys.all })
        void queryClient.invalidateQueries({ queryKey: ["files"] })
        void queryClient.invalidateQueries({ queryKey: ["disk-growth"] })
        toast.success(
          result.scope === "full"
            ? `全盘索引已重建（${result.dirCount.toLocaleString()} 目录 / ${result.fileCount.toLocaleString()} 文件）`
            : result.scope === "incremental"
              ? (result.changedDirs ?? 0) > 0
                ? `已完成全盘增量扫描（更新 ${result.changedDirs} 个变动目录）`
                : "全盘索引已是最新，无目录变动"
              : `目录索引已重建：${result.rootPath}`
        )
      },
    }
  )

  const details = detailsQuery.data
  const status = details?.status
  const staleDirs = status?.staleDirs ?? []
  const canMerge =
    Boolean(status?.ready) &&
    ((status?.patchCount ?? 0) > 0 || (status?.mutationCount ?? 0) > 0)

  const handleIncrementalScan = async () => {
    setCheckingIncremental(true)
    try {
      const check = await checkFsIndexIncremental()
      if (check.canIncremental) {
        void rebuildAction.run({ scope: "incremental" })
      } else {
        setFullRebuildConfirmReason(
          check.reason ?? "当前无法执行增量扫描，需要改为执行全量重建。"
        )
      }
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      setCheckingIncremental(false)
    }
  }

  const handleRefreshPaths = async (paths: string[], refreshStale = false) => {
    try {
      const res = await refreshMutation.mutateAsync({ paths, refreshStale })
      toast.success(
        res.processedPaths.length > 0
          ? `已增量刷新 ${res.processedPaths.length} 个路径`
          : "没有需要刷新的路径"
      )
      if (!refreshStale) setRefreshPathsInput("")
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleMerge = async () => {
    try {
      const res = await mergeMutation.mutateAsync()
      toast.success(res.message)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return
    try {
      const res = await deleteMutation.mutateAsync(pendingDelete.body)
      toast.success(res.message)
      setPendingDelete(null)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleSaveSettings = async () => {
    const next: FsIndexSettings = {
      prunePaths: splitLines(settingsForm.prunePathsText),
      foldedNames: splitLines(settingsForm.foldedNamesText),
      statWorkers: Math.min(
        32,
        Math.max(1, Number(settingsForm.statWorkers) || 8)
      ),
      inlineMutationLimit: Math.min(
        50000,
        Math.max(100, Number(settingsForm.inlineMutationLimit) || 2000)
      ),
      mutationWalkBudget: Math.min(
        500000,
        Math.max(1000, Number(settingsForm.mutationWalkBudget) || 50000)
      ),
      keepSnapshots: Math.min(
        100,
        Math.max(1, Number(settingsForm.keepSnapshots) || 12)
      ),
      defaultSearchLimit: Math.min(
        10000,
        Math.max(1, Number(settingsForm.defaultSearchLimit) || 50)
      ),
    }
    try {
      await updateSettingsMutation.mutateAsync(next)
      setSettingsDraft(null)
      toast.success("索引设置已保存")
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleResetSettings = () => {
    setSettingsDraft({
      prunePathsText: DEFAULT_SETTINGS_FALLBACK.prunePaths.join("\n"),
      foldedNamesText: DEFAULT_SETTINGS_FALLBACK.foldedNames.join("\n"),
      statWorkers: String(DEFAULT_SETTINGS_FALLBACK.statWorkers),
      inlineMutationLimit: String(
        DEFAULT_SETTINGS_FALLBACK.inlineMutationLimit
      ),
      mutationWalkBudget: String(DEFAULT_SETTINGS_FALLBACK.mutationWalkBudget),
      keepSnapshots: String(DEFAULT_SETTINGS_FALLBACK.keepSnapshots),
      defaultSearchLimit: String(DEFAULT_SETTINGS_FALLBACK.defaultSearchLimit),
    })
  }

  const openBrowseFor = (source: BrowseSource, rootPath = "/") => {
    setBrowseSource(source)
    setBrowsePath(rootPath)
    setBrowseSearchDraft("")
    setBrowseSearchQuery("")
    setActiveTab("browse")
  }

  const crumbs = buildBreadcrumbs(browsePath)

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <PageHeader
            title="文件索引"
            loading={detailsQuery.isLoading}
            titleClassName="text-xl font-semibold tracking-tight"
          />
          <p className="text-sm text-muted-foreground">
            管理紧凑二进制索引底座（.fsidx）、目录补丁、增量层与扫描参数，供文件管理与磁盘增长共用。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void detailsQuery.refetch()}
            disabled={detailsQuery.isFetching}
          >
            <RefreshCw
              className={`mr-1.5 h-3.5 w-3.5 ${detailsQuery.isFetching ? "animate-spin" : ""}`}
            />
            刷新状态
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleMerge()}
            disabled={!canMerge || mergeMutation.isPending}
          >
            {mergeMutation.isPending ? (
              <LoaderCircle className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <GitMerge className="mr-1.5 h-3.5 w-3.5" />
            )}
            合并到基准
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setFullRebuildConfirmReason(
                "全量重建将重新扫描整个磁盘并生成新的基准快照，耗时较长。"
              )
            }
            disabled={rebuildAction.busy || checkingIncremental}
          >
            <Database className="mr-1.5 h-3.5 w-3.5" />
            全量重建
          </Button>
          <Button
            size="sm"
            onClick={() => void handleIncrementalScan()}
            disabled={rebuildAction.busy || checkingIncremental}
          >
            {rebuildAction.busy || checkingIncremental ? (
              <LoaderCircle className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <FolderSync className="mr-1.5 h-3.5 w-3.5" />
            )}
            全盘增量扫描
          </Button>
        </div>
      </div>

      {detailsQuery.isError ? (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>无法读取索引状态</AlertTitle>
          <AlertDescription>
            {describeError(detailsQuery.error)}
          </AlertDescription>
        </Alert>
      ) : null}

      {detailsQuery.isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : details ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>索引状态</CardDescription>
                <CardTitle className="flex items-center gap-2 text-lg">
                  {status?.ready ? "已就绪" : "未建立"}
                  <Badge variant={status?.ready ? "secondary" : "outline"}>
                    {details.fdAvailable ? "fd 可用" : "仅 Node 回退"}
                  </Badge>
                  {status?.incomplete ? (
                    <Badge variant="destructive">不完整</Badge>
                  ) : null}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                {status?.updatedAt
                  ? `更新于 ${formatTimestamp(status.updatedAt)}`
                  : "尚未生成索引"}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription>已索引条目</CardDescription>
                <CardTitle className="text-lg">
                  {(status?.dirCount ?? 0).toLocaleString()} 目录 /{" "}
                  {(status?.fileCount ?? 0).toLocaleString()} 文件
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                总大小 {formatBytes(status?.totalSize ?? 0)} · 折叠{" "}
                {(status?.foldedCount ?? 0).toLocaleString()} 项
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription>索引文件体积</CardDescription>
                <CardTitle className="text-lg">
                  {formatBytes(status?.indexSizeBytes ?? 0)}
                </CardTitle>
              </CardHeader>
              <CardContent className="truncate text-xs text-muted-foreground">
                {details.indexDir}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription>补丁与增量层</CardDescription>
                <CardTitle className="text-lg">
                  {status?.patchCount ?? 0} 补丁 / {status?.mutationCount ?? 0}{" "}
                  增量
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                {staleDirs.length > 0
                  ? `${staleDirs.length} 个目录待重建`
                  : "无待重建目录"}
              </CardContent>
            </Card>
          </div>

          {staleDirs.length > 0 ? (
            <Alert>
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>
                有 {staleDirs.length} 个目录因体量过大未能即时增量刷新
              </AlertTitle>
              <AlertDescription className="mt-2 flex flex-col gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {staleDirs.map((dir) => (
                    <Badge key={dir} variant="outline" className="font-mono">
                      {dir}
                    </Badge>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={refreshMutation.isPending}
                    onClick={() => void handleRefreshPaths([], true)}
                  >
                    <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                    尝试增量刷新
                  </Button>
                  {staleDirs.slice(0, 3).map((dir) => (
                    <Button
                      key={dir}
                      size="sm"
                      variant="secondary"
                      disabled={rebuildAction.busy}
                      onClick={() =>
                        void rebuildAction.run({
                          scope: "directory",
                          path: dir,
                        })
                      }
                    >
                      <FolderSync className="mr-1.5 h-3.5 w-3.5" />
                      重建 {dir}
                    </Button>
                  ))}
                </div>
              </AlertDescription>
            </Alert>
          ) : null}

          <Tabs
            value={activeTab}
            onValueChange={(value) => setActiveTab(value as TabKey)}
            className="flex min-h-0 flex-1 flex-col gap-3"
          >
            <TabsList className="w-fit">
              <TabsTrigger value="files">索引文件与操作</TabsTrigger>
              <TabsTrigger value="browse">索引内容</TabsTrigger>
              <TabsTrigger value="settings">索引设置</TabsTrigger>
            </TabsList>

            <TabsContent value="files" className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">手动操作</CardTitle>
                  <CardDescription>
                    对指定目录执行增量刷新、目录级重建，或清理增量层与全部索引。
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="fs-index-dir-rebuild">
                        指定目录重建（生成目录补丁）
                      </Label>
                      <div className="flex gap-2">
                        <Input
                          id="fs-index-dir-rebuild"
                          placeholder="例如 /Users/peng.li/workspace"
                          value={dirRebuildInput}
                          onChange={(e) => setDirRebuildInput(e.target.value)}
                        />
                        <Button
                          variant="secondary"
                          disabled={
                            !dirRebuildInput.trim() || rebuildAction.busy
                          }
                          onClick={() =>
                            void rebuildAction.run({
                              scope: "directory",
                              path: dirRebuildInput.trim(),
                            })
                          }
                        >
                          <FolderSync className="mr-1.5 h-4 w-4" />
                          重建目录
                        </Button>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="fs-index-refresh-paths">
                        手动增量刷新（按路径 stat / 遍历）
                      </Label>
                      <div className="flex gap-2">
                        <Input
                          id="fs-index-refresh-paths"
                          placeholder="多个路径用逗号分隔"
                          value={refreshPathsInput}
                          onChange={(e) => setRefreshPathsInput(e.target.value)}
                        />
                        <Button
                          variant="outline"
                          disabled={
                            !refreshPathsInput.trim() ||
                            !status?.ready ||
                            refreshMutation.isPending
                          }
                          onClick={() => {
                            const paths = refreshPathsInput
                              .split(",")
                              .map((s) => s.trim())
                              .filter(Boolean)
                            void handleRefreshPaths(paths, false)
                          }}
                        >
                          <RefreshCw className="mr-1.5 h-4 w-4" />
                          增量刷新
                        </Button>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={
                        (status?.mutationCount ?? 0) === 0 ||
                        deleteMutation.isPending
                      }
                      onClick={() =>
                        setPendingDelete({
                          title: "清空增量层",
                          description:
                            "将清除尚未合并的增量修改记录与待重建标记，但保留基准快照与目录补丁。",
                          body: { target: "mutations" },
                        })
                      }
                    >
                      <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                      清空增量层
                    </Button>
                    <Button
                      variant="destructive"
                      size="sm"
                      disabled={!status?.ready || deleteMutation.isPending}
                      onClick={() =>
                        setPendingDelete({
                          title: "清空全部索引",
                          description:
                            "将删除所有 .fsidx 快照、目录补丁与增量记录。删除后搜索将回退到实时扫描，直到重新建立索引。",
                          body: { target: "all" },
                        })
                      }
                    >
                      <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                      清空全部索引
                    </Button>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">
                    基准快照 ({details.snapshots.length})
                  </CardTitle>
                  <CardDescription>
                    存储在 snapshots/ 目录下的全盘或主干 .fsidx 文件。
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {details.snapshots.length === 0 ? (
                    <Empty>
                      <EmptyHeader>
                        <EmptyMedia variant="icon">
                          <Database />
                        </EmptyMedia>
                        <EmptyTitle>暂无快照文件</EmptyTitle>
                        <EmptyDescription>
                          点击右上角「全盘重建」生成第一份基准索引。
                        </EmptyDescription>
                      </EmptyHeader>
                    </Empty>
                  ) : (
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>快照</TableHead>
                            <TableHead>根路径</TableHead>
                            <TableHead>目录 / 文件</TableHead>
                            <TableHead>数据总大小</TableHead>
                            <TableHead>索引体积</TableHead>
                            <TableHead>完成时间</TableHead>
                            <TableHead className="text-right">操作</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {details.snapshots.map((snap) => (
                            <TableRow key={snap.id}>
                              <TableCell className="font-mono text-xs">
                                <div className="flex items-center gap-1.5">
                                  <span>#{snap.id}</span>
                                  {snap.isCurrent ? (
                                    <Badge variant="secondary">当前基准</Badge>
                                  ) : null}
                                  {snap.incomplete ? (
                                    <Badge variant="destructive">不完整</Badge>
                                  ) : null}
                                </div>
                                <div className="text-muted-foreground">
                                  {snap.fileName}
                                </div>
                              </TableCell>
                              <TableCell className="font-mono text-xs">
                                {snap.rootPath}
                              </TableCell>
                              <TableCell className="text-xs">
                                {snap.dirCount.toLocaleString()} /{" "}
                                {snap.fileCount.toLocaleString()}
                              </TableCell>
                              <TableCell className="text-xs">
                                {formatBytes(snap.totalSize)}
                              </TableCell>
                              <TableCell className="text-xs">
                                {formatBytes(snap.indexSizeBytes)}
                              </TableCell>
                              <TableCell className="text-xs text-muted-foreground">
                                {snap.finishedAt
                                  ? formatTimestamp(snap.finishedAt)
                                  : "—"}
                              </TableCell>
                              <TableCell className="text-right">
                                <div className="flex justify-end gap-1">
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() =>
                                      openBrowseFor(
                                        { kind: "snapshot", id: snap.id },
                                        snap.rootPath
                                      )
                                    }
                                  >
                                    浏览
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() =>
                                      setPendingDelete({
                                        title: `删除快照 #${snap.id}`,
                                        description: `将删除 ${snap.fileName}。若它是当前基准，剩余最新快照会自动接替或清空基准。`,
                                        body: {
                                          target: "snapshot",
                                          snapshotId: snap.id,
                                        },
                                      })
                                    }
                                  >
                                    删除
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">
                    目录补丁 ({details.patches.length})
                  </CardTitle>
                  <CardDescription>
                    指定目录重建或大目录变更产生的子树 .fsidx
                    补丁，可通过「合并到基准」合入主快照。
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {details.patches.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      当前没有独立的目录补丁。
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>目录路径</TableHead>
                            <TableHead>文件名</TableHead>
                            <TableHead>目录 / 文件</TableHead>
                            <TableHead>索引体积</TableHead>
                            <TableHead>构建时间</TableHead>
                            <TableHead className="text-right">操作</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {details.patches.map((patch) => (
                            <TableRow key={patch.id}>
                              <TableCell className="font-mono text-xs">
                                {patch.rootPath}
                              </TableCell>
                              <TableCell className="font-mono text-xs text-muted-foreground">
                                {patch.fileName}
                              </TableCell>
                              <TableCell className="text-xs">
                                {patch.dirCount.toLocaleString()} /{" "}
                                {patch.fileCount.toLocaleString()}
                              </TableCell>
                              <TableCell className="text-xs">
                                {formatBytes(patch.indexSizeBytes)}
                              </TableCell>
                              <TableCell className="text-xs text-muted-foreground">
                                {formatTimestamp(patch.builtAt)}
                              </TableCell>
                              <TableCell className="text-right">
                                <div className="flex justify-end gap-1">
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() =>
                                      openBrowseFor(
                                        { kind: "patch", id: patch.id },
                                        patch.rootPath
                                      )
                                    }
                                  >
                                    浏览
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    disabled={rebuildAction.busy}
                                    onClick={() =>
                                      void rebuildAction.run({
                                        scope: "directory",
                                        path: patch.rootPath,
                                      })
                                    }
                                  >
                                    重建
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() =>
                                      setPendingDelete({
                                        title: `删除补丁 ${patch.rootPath}`,
                                        description: `将删除补丁文件 ${patch.fileName}，之后该目录将回退读取基准快照内容。`,
                                        body: {
                                          target: "patch",
                                          patchId: patch.id,
                                        },
                                      })
                                    }
                                  >
                                    删除
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">
                    增量层明细 (mutations.json)
                  </CardTitle>
                  <CardDescription>
                    新增/更新 {details.mutations.upsertCount} 条 · 删除前缀{" "}
                    {details.mutations.deletedPrefixCount} 条 · 目录大小差值{" "}
                    {details.mutations.dirSizeDeltaCount} 项 · 触达记录{" "}
                    {details.mutations.touchedCount} 项
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {details.mutations.deletedPrefixes.length > 0 ? (
                    <div className="space-y-1">
                      <div className="text-xs font-medium text-muted-foreground">
                        已标记删除的路径前缀
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {details.mutations.deletedPrefixes.map((prefix) => (
                          <Badge
                            key={prefix}
                            variant="outline"
                            className="font-mono text-xs"
                          >
                            {prefix}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {details.mutations.upsertsPreview.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      当前没有待合并的增量变更条目。
                    </p>
                  ) : (
                    <div className="max-h-72 overflow-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>类型</TableHead>
                            <TableHead>路径</TableHead>
                            <TableHead>大小</TableHead>
                            <TableHead>修改时间</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {details.mutations.upsertsPreview.map((entry) => (
                            <TableRow key={entry.path}>
                              <TableCell className="text-xs">
                                <Badge variant="outline">
                                  {entry.kind === "dir" ? "目录" : "文件"}
                                </Badge>
                              </TableCell>
                              <TableCell className="font-mono text-xs">
                                {entry.path}
                              </TableCell>
                              <TableCell className="text-xs">
                                {formatBytes(entry.size)}
                              </TableCell>
                              <TableCell className="text-xs text-muted-foreground">
                                {formatTimestamp(entry.mtime)}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="browse" className="space-y-3">
              <Card>
                <CardContent className="space-y-3 pt-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      value={
                        browseSource.kind === "unified"
                          ? "unified"
                          : browseSource.kind === "snapshot"
                            ? `snapshot:${browseSource.id}`
                            : `patch:${browseSource.id}`
                      }
                      onValueChange={(value) => {
                        if (!value) return
                        if (value === "unified") {
                          setBrowseSource({ kind: "unified" })
                        } else if (value.startsWith("snapshot:")) {
                          const id = Number(value.slice("snapshot:".length))
                          setBrowseSource({ kind: "snapshot", id })
                        } else if (value.startsWith("patch:")) {
                          const id = value.slice("patch:".length)
                          const found = details.patches.find((p) => p.id === id)
                          setBrowseSource({ kind: "patch", id })
                          if (found) setBrowsePath(found.rootPath)
                        }
                      }}
                    >
                      <SelectTrigger className="w-48">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="unified">当前合成视图</SelectItem>
                        {details.snapshots.map((snap) => (
                          <SelectItem
                            key={`snapshot:${snap.id}`}
                            value={`snapshot:${snap.id}`}
                          >
                            快照 #{snap.id}
                          </SelectItem>
                        ))}
                        {details.patches.map((patch) => (
                          <SelectItem
                            key={`patch:${patch.id}`}
                            value={`patch:${patch.id}`}
                          >
                            补丁 {patch.rootPath}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    <div className="flex min-w-[220px] flex-1 gap-2">
                      <Input
                        placeholder="在当前目录下按文件名检索索引..."
                        value={browseSearchDraft}
                        onChange={(e) => setBrowseSearchDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            setBrowseSearchQuery(browseSearchDraft.trim())
                          }
                        }}
                      />
                      <Button
                        variant="secondary"
                        onClick={() =>
                          setBrowseSearchQuery(browseSearchDraft.trim())
                        }
                      >
                        <Search className="mr-1.5 h-4 w-4" />
                        检索
                      </Button>
                      {browseSearchQuery ? (
                        <Button
                          variant="ghost"
                          onClick={() => {
                            setBrowseSearchDraft("")
                            setBrowseSearchQuery("")
                          }}
                        >
                          清除
                        </Button>
                      ) : null}
                    </div>

                    <Select
                      value={browseMode}
                      onValueChange={(v) =>
                        setBrowseMode(v as FsIndexBrowseMode)
                      }
                    >
                      <SelectTrigger className="w-28">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="substring">包含</SelectItem>
                        <SelectItem value="fuzzy">模糊</SelectItem>
                        <SelectItem value="wildcard">通配符</SelectItem>
                        <SelectItem value="exact">精确</SelectItem>
                      </SelectContent>
                    </Select>

                    <Select
                      value={browseKind}
                      onValueChange={(v) =>
                        setBrowseKind(v as FsIndexBrowseKind)
                      }
                    >
                      <SelectTrigger className="w-24">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">全部</SelectItem>
                        <SelectItem value="dir">仅目录</SelectItem>
                        <SelectItem value="file">仅文件</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex flex-wrap items-center gap-1 text-xs">
                    {crumbs.map((crumb, idx) => (
                      <span
                        key={crumb.path}
                        className="flex items-center gap-1"
                      >
                        {idx > 0 ? (
                          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                        ) : null}
                        <button
                          type="button"
                          className="rounded px-1.5 py-0.5 font-mono hover:bg-accent"
                          onClick={() => {
                            setBrowsePath(crumb.path)
                            setBrowseSearchQuery("")
                            setBrowseSearchDraft("")
                          }}
                        >
                          {crumb.label}
                        </button>
                      </span>
                    ))}
                    {browseQuery.data ? (
                      <span className="ml-auto text-muted-foreground">
                        {browseQuery.data.sourceLabel} · 共{" "}
                        {browseQuery.data.totalCount} 项
                        {browseQuery.data.truncated ? "（已截断）" : ""}
                      </span>
                    ) : null}
                  </div>

                  {browseQuery.isLoading ? (
                    <div className="space-y-2">
                      <Skeleton className="h-9" />
                      <Skeleton className="h-9" />
                      <Skeleton className="h-9" />
                    </div>
                  ) : browseQuery.isError ? (
                    <Alert variant="destructive">
                      <AlertDescription>
                        {describeError(browseQuery.error)}
                      </AlertDescription>
                    </Alert>
                  ) : (browseQuery.data?.nodes.length ?? 0) === 0 ? (
                    <Empty>
                      <EmptyHeader>
                        <EmptyMedia variant="icon">
                          <Search />
                        </EmptyMedia>
                        <EmptyTitle>该视图下没有索引条目</EmptyTitle>
                        <EmptyDescription>
                          可能尚未建立索引、路径被排除规则剪枝，或没有匹配项。
                        </EmptyDescription>
                      </EmptyHeader>
                    </Empty>
                  ) : (
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>名称</TableHead>
                            <TableHead>来源</TableHead>
                            <TableHead>大小</TableHead>
                            <TableHead>修改时间</TableHead>
                            <TableHead className="text-right">操作</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {browseQuery.data?.nodes.map((node) => (
                            <TableRow key={node.path}>
                              <TableCell className="max-w-[360px]">
                                <div className="flex items-center gap-2">
                                  {node.kind === "dir" ? (
                                    <Folder className="h-4 w-4 shrink-0 text-muted-foreground" />
                                  ) : (
                                    <File className="h-4 w-4 shrink-0 text-muted-foreground" />
                                  )}
                                  {node.kind === "dir" && !node.folded ? (
                                    <button
                                      type="button"
                                      className="truncate text-left font-medium hover:underline"
                                      onClick={() => {
                                        setBrowsePath(node.path)
                                        setBrowseSearchQuery("")
                                        setBrowseSearchDraft("")
                                      }}
                                    >
                                      {node.name}
                                    </button>
                                  ) : (
                                    <span className="truncate">
                                      {node.name}
                                    </span>
                                  )}
                                  {node.folded ? (
                                    <Badge variant="outline">折叠</Badge>
                                  ) : null}
                                </div>
                                {browseSearchQuery ? (
                                  <div className="truncate font-mono text-xs text-muted-foreground">
                                    {node.path}
                                  </div>
                                ) : null}
                              </TableCell>
                              <TableCell className="text-xs">
                                <Badge variant="secondary">
                                  {node.source === "base"
                                    ? "基准"
                                    : node.source === "patch"
                                      ? "补丁"
                                      : "增量"}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-xs">
                                {formatBytes(node.size)}
                              </TableCell>
                              <TableCell className="text-xs text-muted-foreground">
                                {node.mtime > 0
                                  ? formatTimestamp(node.mtime)
                                  : "—"}
                              </TableCell>
                              <TableCell className="text-right">
                                <div className="flex justify-end gap-1">
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    disabled={
                                      !status?.ready ||
                                      refreshMutation.isPending
                                    }
                                    onClick={() =>
                                      void handleRefreshPaths([node.path])
                                    }
                                  >
                                    增量刷新
                                  </Button>
                                  {node.kind === "dir" ? (
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      disabled={rebuildAction.busy}
                                      onClick={() =>
                                        void rebuildAction.run({
                                          scope: "directory",
                                          path: node.path,
                                        })
                                      }
                                    >
                                      重建
                                    </Button>
                                  ) : null}
                                </div>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="settings">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">
                    索引扫描与增量设置
                  </CardTitle>
                  <CardDescription>
                    保存在索引目录 config.json
                    中，下次全盘/目录重建与增量刷新生效。
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="fs-index-prune-paths">
                        排除剪枝路径（prunePaths，每行一个）
                      </Label>
                      <Textarea
                        id="fs-index-prune-paths"
                        rows={8}
                        className="font-mono text-xs"
                        value={settingsForm.prunePathsText}
                        onChange={(e) =>
                          updateSettingsField({
                            prunePathsText: e.target.value,
                          })
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="fs-index-folded-names">
                        折叠目录名（foldedNames，每行一个，只统计总大小不展开明细）
                      </Label>
                      <Textarea
                        id="fs-index-folded-names"
                        rows={8}
                        className="font-mono text-xs"
                        value={settingsForm.foldedNamesText}
                        onChange={(e) =>
                          updateSettingsField({
                            foldedNamesText: e.target.value,
                          })
                        }
                      />
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="space-y-2">
                      <Label htmlFor="fs-index-workers">stat 并发数</Label>
                      <Input
                        id="fs-index-workers"
                        type="number"
                        min={1}
                        max={32}
                        value={settingsForm.statWorkers}
                        onChange={(e) =>
                          updateSettingsField({ statWorkers: e.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="fs-index-inline-limit">
                        就地增量上限
                      </Label>
                      <Input
                        id="fs-index-inline-limit"
                        type="number"
                        min={100}
                        max={50000}
                        value={settingsForm.inlineMutationLimit}
                        onChange={(e) =>
                          updateSettingsField({
                            inlineMutationLimit: e.target.value,
                          })
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="fs-index-walk-budget">增量遍历预算</Label>
                      <Input
                        id="fs-index-walk-budget"
                        type="number"
                        min={1000}
                        max={500000}
                        value={settingsForm.mutationWalkBudget}
                        onChange={(e) =>
                          updateSettingsField({
                            mutationWalkBudget: e.target.value,
                          })
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="fs-index-keep-snapshots">
                        保留快照数
                      </Label>
                      <Input
                        id="fs-index-keep-snapshots"
                        type="number"
                        min={1}
                        max={100}
                        value={settingsForm.keepSnapshots}
                        onChange={(e) =>
                          updateSettingsField({ keepSnapshots: e.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="fs-index-default-search-limit">
                        HTTP 搜索默认条数（limit）
                      </Label>
                      <Input
                        id="fs-index-default-search-limit"
                        type="number"
                        min={1}
                        max={10000}
                        value={settingsForm.defaultSearchLimit}
                        onChange={(e) =>
                          updateSettingsField({
                            defaultSearchLimit: e.target.value,
                          })
                        }
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      onClick={() => void handleSaveSettings()}
                      disabled={updateSettingsMutation.isPending}
                    >
                      {updateSettingsMutation.isPending ? (
                        <LoaderCircle className="mr-1.5 h-4 w-4 animate-spin" />
                      ) : (
                        <Save className="mr-1.5 h-4 w-4" />
                      )}
                      保存设置
                    </Button>
                    <Button
                      variant="outline"
                      type="button"
                      onClick={handleResetSettings}
                    >
                      <RotateCcw className="mr-1.5 h-4 w-4" />
                      恢复默认
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </>
      ) : null}

      <AlertDialog
        open={fullRebuildConfirmReason !== null}
        onOpenChange={(open) => {
          if (!open) setFullRebuildConfirmReason(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>需要执行全量重建</AlertDialogTitle>
            <AlertDialogDescription>
              {fullRebuildConfirmReason} 确认要开始全量扫描吗？
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setFullRebuildConfirmReason(null)
                void rebuildAction.run({ scope: "full" })
              }}
            >
              确认全量重建
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pendingDelete?.title}</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete?.description}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void handleConfirmDelete()}
              disabled={deleteMutation.isPending}
            >
              确认删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
