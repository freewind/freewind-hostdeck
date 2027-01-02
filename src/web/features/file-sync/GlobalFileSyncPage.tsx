import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@freewind-ui/primitives/alert-dialog"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import { Progress } from "@freewind-ui/primitives/progress"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Switch } from "@freewind-ui/primitives/switch"
import type {
  FileSyncPreviewResponse,
  FileSyncRunStatus,
  FileSyncSpace,
  UpsertFileSyncSpaceBody,
} from "@shared/api-contract"
import { describeError, formatBytes } from "@shared/format"
import { LOCAL_HOST_ID, sortByHostOrder } from "@shared/hosts"
import { HostDisplay } from "@web/features/hosts/HostDisplay"
import { useHostsQuery } from "@web/features/hosts/queries"
import { usePwaStatus } from "@web/hooks/use-pwa-status"
import {
  ArrowRight,
  Clock,
  Eye,
  FolderHeart,
  HardDrive,
  History,
  Pencil,
  Play,
  Plus,
  Square,
  Trash2,
  WifiOff,
} from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import {
  useCancelFileSyncSpaceRun,
  useCreateFileSyncSpace,
  useDeleteFileSyncSpace,
  useFileSyncSpacesQuery,
  usePreviewFileSyncSpace,
  useRunFileSyncSpace,
  useUpdateFileSyncSpace,
} from "./queries"
import { SpaceFormDialog, type SyncHostOption } from "./SpaceFormDialog"
import { SyncPreviewDialog } from "./SyncPreviewDialog"
import { SyncRunsSheet } from "./SyncRunsSheet"

const RUN_STATUS_META: Record<
  FileSyncRunStatus,
  {
    label: string
    variant: "default" | "secondary" | "destructive" | "outline"
  }
> = {
  running: { label: "同步中", variant: "secondary" },
  done: { label: "已同步", variant: "default" },
  partial: { label: "部分异常", variant: "secondary" },
  failed: { label: "失败", variant: "destructive" },
  cancelled: { label: "已停止", variant: "outline" },
  unknown: { label: "结果未知", variant: "outline" },
}

const formatRelativeTime = (ms: number | null): string => {
  if (!ms) return "尚未执行"
  return new Date(ms).toLocaleString("zh-CN")
}

const formatIntervalLabel = (minutes: number): string => {
  if (minutes < 60) return `每 ${minutes} 分钟`
  if (minutes % 1440 === 0) return `每 ${minutes / 1440} 天`
  if (minutes % 60 === 0) return `每 ${minutes / 60} 小时`
  return `每 ${minutes} 分钟`
}

export const GlobalFileSyncPage = () => {
  const { online } = usePwaStatus()
  const hostsQuery = useHostsQuery(true)
  const spacesQuery = useFileSyncSpacesQuery()

  const createSpace = useCreateFileSyncSpace()
  const updateSpace = useUpdateFileSyncSpace()
  const deleteSpace = useDeleteFileSyncSpace()
  const previewMutation = usePreviewFileSyncSpace()
  const runMutation = useRunFileSyncSpace()
  const cancelMutation = useCancelFileSyncSpaceRun()

  const [formOpen, setFormOpen] = useState(false)
  const [editingSpace, setEditingSpace] = useState<FileSyncSpace | null>(null)
  const [deletingSpace, setDeletingSpace] = useState<FileSyncSpace | null>(null)
  const [historySpace, setHistorySpace] = useState<FileSyncSpace | null>(null)
  const [previewState, setPreviewState] = useState<{
    open: boolean
    targetId?: string
    preview: FileSyncPreviewResponse | null
    error: string | null
  }>({ open: false, preview: null, error: null })

  const hosts = useMemo<SyncHostOption[]>(() => {
    const local = hostsQuery.data?.local
    const remotes = (hostsQuery.data?.hosts ?? []).filter((h) => h.enabled)
    const order = hostsQuery.data?.hostOrder ?? []
    return sortByHostOrder(
      [
        {
          id: LOCAL_HOST_ID,
          instanceId: local?.instanceId ?? null,
          name: local?.displayName || "本机",
          subtitle: local?.primaryIp
            ? `${local.primaryIp}:${local.port}`
            : "本机",
          isLocal: true,
        },
        ...remotes.map((r) => ({
          id: r.id,
          instanceId: r.instanceId,
          host: r.host,
          port: r.port,
          name: r.name,
          subtitle: `${r.host}:${r.port}`,
          isLocal: false,
        })),
      ],
      order
    ).map(({ id, name, subtitle, isLocal }) => ({
      id,
      name,
      subtitle,
      isLocal,
    }))
  }, [hostsQuery.data])

  const hostNameOf = (id: string): string =>
    hosts.find((item) => item.id === id)?.name ?? id

  const items = spacesQuery.data?.spaces ?? []
  const totalSourceDirs = items.reduce(
    (sum, item) => sum + item.space.sourceDirs.length,
    0
  )
  const totalTargets = items.reduce(
    (sum, item) => sum + item.space.targets.length,
    0
  )
  const autoEnabledCount = items.filter((item) => item.space.autoEnabled).length
  const runningCount = items.filter((item) => item.activeRun !== null).length

  const handleSaveSpace = async (
    body: UpsertFileSyncSpaceBody
  ): Promise<void> => {
    if (editingSpace) {
      await updateSpace.mutateAsync({ spaceId: editingSpace.id, body })
      toast.success("同步空间已更新")
    } else {
      await createSpace.mutateAsync(body)
      toast.success("同步空间已创建")
    }
  }

  const handleToggleAuto = async (
    space: FileSyncSpace,
    enabled: boolean
  ): Promise<void> => {
    try {
      await updateSpace.mutateAsync({
        spaceId: space.id,
        body: {
          name: space.name,
          note: space.note,
          sourceHostId: space.sourceHostId,
          sourceDirs: space.sourceDirs,
          targets: space.targets,
          autoEnabled: enabled,
          intervalMinutes: space.intervalMinutes,
        },
      })
      toast.success(
        enabled
          ? `已开启自动同步（${formatIntervalLabel(space.intervalMinutes)}）`
          : "已关闭自动同步"
      )
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handlePreview = async (
    space: FileSyncSpace,
    targetId?: string
  ): Promise<void> => {
    setPreviewState({ open: true, targetId, preview: null, error: null })
    try {
      const result = await previewMutation.mutateAsync({
        spaceId: space.id,
        body: targetId ? { targetId } : {},
      })
      setPreviewState({ open: true, targetId, preview: result, error: null })
    } catch (error) {
      setPreviewState({
        open: true,
        targetId,
        preview: null,
        error: describeError(error),
      })
    }
  }

  const handleRun = async (
    spaceId: string,
    targetId?: string
  ): Promise<void> => {
    try {
      await runMutation.mutateAsync({
        spaceId,
        body: targetId ? { targetId } : {},
      })
      toast.success("已开始后台单向同步")
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleCancel = async (spaceId: string): Promise<void> => {
    try {
      await cancelMutation.mutateAsync(spaceId)
      toast.success("已发送停止信号")
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleConfirmDelete = async (): Promise<void> => {
    if (!deletingSpace) return
    try {
      await deleteSpace.mutateAsync(deletingSpace.id)
      toast.success("已删除同步空间（硬盘文件保留未动）")
      setDeletingSpace(null)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 p-4 md:p-6">
      <PageHeader
        title="重要资料"
        description="按同步空间管理重要照片、视频与文件。每台电脑可指定多个目录（适配多块硬盘），以主电脑为准单向增量备份，支持手动或后台自动同步。"
        actions={
          <div className="flex items-center gap-2">
            <RefreshButton
              loading={spacesQuery.isFetching}
              onRefresh={() => void spacesQuery.refetch()}
            />
            <Button
              disabled={!online}
              onClick={() => {
                setEditingSpace(null)
                setFormOpen(true)
              }}
            >
              <Plus />
              新建同步空间
            </Button>
          </div>
        }
      />

      {!online ? (
        <Alert>
          <WifiOff />
          <AlertTitle>当前处于离线状态</AlertTitle>
          <AlertDescription>
            离线期间无法修改配置或发起同步，恢复连接后可继续操作。
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        <div className="rounded-lg border p-3">
          <div className="text-xs text-muted-foreground">同步空间</div>
          <div className="text-xl font-semibold">{items.length}</div>
        </div>
        <div className="rounded-lg border p-3">
          <div className="text-xs text-muted-foreground">源目录</div>
          <div className="text-xl font-semibold">{totalSourceDirs}</div>
        </div>
        <div className="rounded-lg border p-3">
          <div className="text-xs text-muted-foreground">备份目标目录</div>
          <div className="text-xl font-semibold">{totalTargets}</div>
        </div>
        <div className="rounded-lg border p-3">
          <div className="text-xs text-muted-foreground">已启自动同步</div>
          <div className="text-xl font-semibold">{autoEnabledCount}</div>
        </div>
        <div className="col-span-2 rounded-lg border p-3 sm:col-span-1">
          <div className="text-xs text-muted-foreground">正在同步</div>
          <div className="text-xl font-semibold">{runningCount}</div>
        </div>
      </div>

      {spacesQuery.isPending ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-44 w-full rounded-lg" />
          <Skeleton className="h-44 w-full rounded-lg" />
        </div>
      ) : spacesQuery.isError ? (
        <Alert variant="destructive">
          <AlertTitle>加载同步空间失败</AlertTitle>
          <AlertDescription>
            {describeError(spacesQuery.error)}
          </AlertDescription>
        </Alert>
      ) : items.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-3 py-12 text-center">
            <FolderHeart className="size-10 text-muted-foreground" />
            <div className="flex flex-col gap-1">
              <div className="text-base font-medium">
                还没有重要资料同步空间
              </div>
              <div className="max-w-md text-sm text-muted-foreground">
                创建一个空间（例如「家庭照片与视频」），指定主电脑上的一个或多个目录，再选定要备份到的电脑与硬盘目录即可。
              </div>
            </div>
            <Button
              disabled={!online}
              onClick={() => {
                setEditingSpace(null)
                setFormOpen(true)
              }}
            >
              <Plus />
              创建第一个同步空间
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="flex flex-col gap-4">
          {items.map(({ space, activeRun, latestRun }) => {
            const isRunning = activeRun !== null
            const displayRun = activeRun ?? latestRun
            const statusMeta = displayRun
              ? RUN_STATUS_META[displayRun.status]
              : null
            const progressPct =
              activeRun?.progress?.totalFiles &&
              activeRun.progress.totalFiles > 0
                ? Math.min(
                    100,
                    Math.round(
                      (activeRun.progress.doneFiles /
                        activeRun.progress.totalFiles) *
                        100
                    )
                  )
                : null

            return (
              <Card key={space.id}>
                <CardHeader className="gap-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <CardTitle className="truncate">{space.name}</CardTitle>
                        {statusMeta ? (
                          <Badge variant={statusMeta.variant}>
                            {statusMeta.label}
                          </Badge>
                        ) : (
                          <Badge variant="outline">未同步</Badge>
                        )}
                        <Badge variant="outline">单向备份</Badge>
                      </div>
                      {space.note ? (
                        <CardDescription className="mt-1">
                          {space.note}
                        </CardDescription>
                      ) : null}
                    </div>

                    <div className="flex items-center gap-2 text-xs">
                      <Clock className="size-3.5 text-muted-foreground" />
                      <span className="text-muted-foreground">
                        {space.autoEnabled
                          ? formatIntervalLabel(space.intervalMinutes)
                          : "手动同步"}
                      </span>
                      <Switch
                        aria-label={`切换 ${space.name} 自动同步`}
                        checked={space.autoEnabled}
                        disabled={!online || isRunning || updateSpace.isPending}
                        onCheckedChange={(checked) =>
                          void handleToggleAuto(space, checked)
                        }
                      />
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="flex flex-col gap-4">
                  <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1.4fr)] lg:items-start">
                    <div className="flex flex-col gap-2 rounded-lg border bg-subtle/30 p-3">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                        <span>主电脑（源端）·</span>
                        <HostDisplay
                          hostId={space.sourceHostId}
                          name={hostNameOf(space.sourceHostId)}
                          nameClassName="truncate text-foreground"
                        />
                      </div>
                      <div className="flex flex-col gap-1.5">
                        {space.sourceDirs.map((dir) => (
                          <div
                            key={dir.id}
                            className="flex min-w-0 items-center gap-2 rounded-md border bg-background px-2.5 py-1.5 text-xs"
                          >
                            <HardDrive className="size-3.5 shrink-0 text-muted-foreground" />
                            <span className="shrink-0 font-medium">
                              {dir.name}
                            </span>
                            <span className="min-w-0 truncate font-mono text-muted-foreground">
                              {dir.path}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="hidden items-center justify-center self-center text-muted-foreground lg:flex">
                      <ArrowRight className="size-5" />
                    </div>

                    <div className="flex flex-col gap-2 rounded-lg border bg-subtle/30 p-3">
                      <div className="text-xs font-medium text-muted-foreground">
                        目标电脑与备份目录（{space.targets.length} 个）
                      </div>
                      <div className="flex flex-col gap-2">
                        {space.targets.map((target) => {
                          const boundNames =
                            target.sourceDirIds.length === 0
                              ? "全部源目录"
                              : space.sourceDirs
                                  .filter((s) =>
                                    target.sourceDirIds.includes(s.id)
                                  )
                                  .map((s) => s.name)
                                  .join("、")
                          return (
                            <div
                              key={target.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-background px-2.5 py-2 text-xs"
                            >
                              <div className="flex min-w-0 flex-1 flex-col gap-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <HostDisplay
                                    hostId={target.hostId}
                                    name={hostNameOf(target.hostId)}
                                    nameClassName="font-medium"
                                  />
                                  <Badge variant="outline">
                                    接收：{boundNames}
                                  </Badge>
                                  <Badge variant="outline">
                                    {target.deleteExtra ? "含回收" : "仅增改"}
                                  </Badge>
                                  {target.flat ? (
                                    <Badge variant="outline">平铺</Badge>
                                  ) : null}
                                </div>
                                <div className="truncate font-mono text-muted-foreground">
                                  {target.path}
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-1">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  disabled={!online || isRunning}
                                  onClick={() =>
                                    void handlePreview(space, target.id)
                                  }
                                >
                                  <Eye />
                                  预览
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  disabled={!online || isRunning}
                                  onClick={() =>
                                    void handleRun(space.id, target.id)
                                  }
                                >
                                  <Play />
                                  同步
                                </Button>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  </div>

                  {activeRun?.progress ? (
                    <div className="flex flex-col gap-2 rounded-lg border bg-subtle/40 p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">
                          {activeRun.progress.stage}
                          {activeRun.progress.currentHostName
                            ? ` · ${activeRun.progress.currentHostName}`
                            : ""}
                        </span>
                        <span className="text-muted-foreground">
                          {activeRun.progress.totalFiles !== null
                            ? `${activeRun.progress.doneFiles} / ${activeRun.progress.totalFiles} 个文件`
                            : `${activeRun.progress.doneFiles} 个文件`}
                          {activeRun.progress.bytesPerSecond
                            ? ` · ${formatBytes(activeRun.progress.bytesPerSecond)}/s`
                            : ""}
                        </span>
                      </div>
                      {progressPct !== null ? (
                        <Progress value={progressPct} />
                      ) : null}
                      {activeRun.progress.currentFile ? (
                        <div className="truncate font-mono text-muted-foreground">
                          {activeRun.progress.currentFile}
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {!isRunning && latestRun ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>
                        上次同步：{formatRelativeTime(latestRun.startedAt)}（
                        {latestRun.trigger === "auto" ? "自动" : "手动"}）
                        {latestRun.message ? ` · ${latestRun.message}` : ""}
                      </span>
                      {space.autoEnabled && space.nextRunAt ? (
                        <span>
                          下次自动：{formatRelativeTime(space.nextRunAt)}
                        </span>
                      ) : null}
                    </div>
                  ) : space.autoEnabled && space.nextRunAt ? (
                    <div className="text-xs text-muted-foreground">
                      下次自动：{formatRelativeTime(space.nextRunAt)}
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                    {isRunning ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={cancelMutation.isPending}
                        onClick={() => void handleCancel(space.id)}
                      >
                        <Square />
                        停止同步
                      </Button>
                    ) : (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          disabled={!online || runMutation.isPending}
                          onClick={() => void handleRun(space.id)}
                        >
                          <Play />
                          立即同步
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={!online || previewMutation.isPending}
                          onClick={() => void handlePreview(space)}
                        >
                          <Eye />
                          预览差异
                        </Button>
                      </>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setHistorySpace(space)}
                    >
                      <History />
                      历史记录
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!online || isRunning}
                      onClick={() => {
                        setEditingSpace(space)
                        setFormOpen(true)
                      }}
                    >
                      <Pencil />
                      编辑
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={!online || isRunning}
                      onClick={() => setDeletingSpace(space)}
                    >
                      <Trash2 />
                      删除
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      <SpaceFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        hosts={hosts}
        editingSpace={editingSpace}
        submitting={createSpace.isPending || updateSpace.isPending}
        onSubmit={handleSaveSpace}
      />

      <SyncPreviewDialog
        open={previewState.open}
        onOpenChange={(nextOpen) =>
          setPreviewState((prev) => ({ ...prev, open: nextOpen }))
        }
        loading={previewMutation.isPending}
        error={previewState.error}
        preview={previewState.preview}
        targetId={previewState.targetId}
        running={
          previewState.preview
            ? items.some(
                (i) =>
                  i.space.id === previewState.preview?.spaceId &&
                  i.activeRun !== null
              )
            : false
        }
        onConfirmRun={(spaceId, targetId) => void handleRun(spaceId, targetId)}
      />

      <SyncRunsSheet
        space={historySpace}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setHistorySpace(null)
        }}
      />

      <AlertDialog
        open={deletingSpace !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setDeletingSpace(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              删除同步空间「{deletingSpace?.name}」？
            </AlertDialogTitle>
            <AlertDialogDescription>
              只会删除该同步配置和历史记录，不会删除主电脑或目标电脑硬盘上的任何文件。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => void handleConfirmDelete()}
            >
              删除配置
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
