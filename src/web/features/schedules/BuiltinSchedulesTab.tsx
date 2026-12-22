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
import { Card, CardContent } from "@freewind-ui/primitives/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Switch } from "@freewind-ui/primitives/switch"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import { ToggleGroup, ToggleGroupItem } from "@freewind-ui/primitives/toggle"
import type { CreateScheduleJobBody, ScheduleJob } from "@shared/client-api"
import { formatRelativeUntil } from "@shared/schedule"
import { RefreshButton } from "@web/components/custom/RefreshButton"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@web/components/ui/input-group"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@web/components/ui/sheet"
import { useIsDesktop } from "@web/hooks/use-is-desktop"
import {
  AlertCircle,
  CalendarClock,
  History,
  Info,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import { JobFormDialog } from "./JobFormDialog"
import {
  useJobScheduleRunsQuery,
  useRecentScheduleRunsQuery,
  useScheduleMutations,
  useSchedulesQuery,
} from "./queries"
import {
  formatDurationMs,
  formatTimestamp,
  RUN_STATUS_META,
  RunDetailDialog,
} from "./RunDetailDialog"

type StatusFilter = "all" | "enabled" | "disabled" | "failed"

export const BuiltinSchedulesTab = () => {
  const isDesktop = useIsDesktop()
  const jobsQuery = useSchedulesQuery()
  const recentRunsQuery = useRecentScheduleRunsQuery(30)
  const mutations = useScheduleMutations()

  const [search, setSearch] = useState("")
  const [filter, setFilter] = useState<StatusFilter>("all")
  const [formOpen, setFormOpen] = useState(false)
  const [editingJob, setEditingJob] = useState<ScheduleJob | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [deletingJob, setDeletingJob] = useState<ScheduleJob | null>(null)
  const [historyJob, setHistoryJob] = useState<ScheduleJob | null>(null)
  const [detailRunId, setDetailRunId] = useState<string | null>(null)

  const jobRunsQuery = useJobScheduleRunsQuery(historyJob?.id ?? null, 50)

  const jobs = jobsQuery.data?.jobs ?? []
  const now = jobsQuery.data?.now ?? Date.now()
  const schedulerActive = jobsQuery.data?.schedulerActive ?? true

  const stats = useMemo(() => {
    const enabledCount = jobs.filter((job) => job.enabled).length
    const runningCount = jobs.filter(
      (job) => job.runningCount > 0 || job.lastStatus === "running"
    ).length
    const failedCount = jobs.filter(
      (job) => job.lastStatus === "failed" || job.lastStatus === "timed_out"
    ).length
    return { total: jobs.length, enabledCount, runningCount, failedCount }
  }, [jobs])

  const filteredJobs = useMemo(() => {
    const kw = search.trim().toLowerCase()
    return jobs.filter((job) => {
      if (filter === "enabled" && !job.enabled) return false
      if (filter === "disabled" && job.enabled) return false
      if (
        filter === "failed" &&
        job.lastStatus !== "failed" &&
        job.lastStatus !== "timed_out"
      ) {
        return false
      }
      if (!kw) return true
      return (
        job.name.toLowerCase().includes(kw) ||
        job.command.toLowerCase().includes(kw) ||
        job.description.toLowerCase().includes(kw) ||
        job.scheduleLabel.toLowerCase().includes(kw)
      )
    })
  }, [jobs, search, filter])

  const openCreate = () => {
    setEditingJob(null)
    setFormError(null)
    setFormOpen(true)
  }

  const openEdit = (job: ScheduleJob) => {
    setEditingJob(job)
    setFormError(null)
    setFormOpen(true)
  }

  const handleFormSubmit = async (body: CreateScheduleJobBody) => {
    setFormError(null)
    try {
      if (editingJob) {
        await mutations.update.mutateAsync({ id: editingJob.id, body })
        toast.success(`已更新任务「${body.name}」`)
      } else {
        await mutations.create.mutateAsync(body)
        toast.success(`已创建任务「${body.name}」`)
      }
      setFormOpen(false)
      setEditingJob(null)
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "保存失败")
    }
  }

  const handleToggleEnabled = async (
    job: ScheduleJob,
    nextEnabled: boolean
  ) => {
    try {
      await mutations.update.mutateAsync({
        id: job.id,
        body: { enabled: nextEnabled },
      })
      toast.success(
        nextEnabled ? `已启用「${job.name}」` : `已禁用「${job.name}」`
      )
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "切换状态失败")
    }
  }

  const handleRunNow = async (job: ScheduleJob) => {
    try {
      const res = await mutations.runNow.mutateAsync(job.id)
      toast.success(`已触发执行「${job.name}」`)
      setDetailRunId(res.run.id)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "触发执行失败")
    }
  }

  const handleConfirmDelete = async () => {
    if (!deletingJob) return
    const target = deletingJob
    try {
      await mutations.remove.mutateAsync(target.id)
      toast.success(`已删除任务「${target.name}」`)
      setDeletingJob(null)
      if (historyJob?.id === target.id) setHistoryJob(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "删除失败")
    }
  }

  const recentRuns = recentRunsQuery.data?.runs ?? []

  return (
    <div className="space-y-4">
      {!schedulerActive && jobsQuery.data ? (
        <Alert>
          <Info aria-hidden="true" />
          <AlertTitle>调度定时器当前未启动</AlertTitle>
          <AlertDescription>
            开发模式中间件下默认不启动后台定时循环；生产常驻服务（`pnpm
            start`）会自动按计划调度执行。你仍可在此管理任务并点击「立即运行」验证。
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <Card>
          <CardContent className="p-3">
            <div className="text-xs text-muted-foreground">总任务</div>
            <div className="mt-1 text-xl font-semibold tabular-nums">
              {stats.total}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3">
            <div className="text-xs text-muted-foreground">已启用</div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
              {stats.enabledCount}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3">
            <div className="text-xs text-muted-foreground">运行中</div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-blue-700 dark:text-blue-400">
              {stats.runningCount}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3">
            <div className="text-xs text-muted-foreground">最近异常</div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-destructive">
              {stats.failedCount}
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <InputGroup className="min-w-[180px] flex-1 sm:max-w-xs">
          <InputGroupAddon>
            <Search aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            aria-label="搜索内置定时任务"
            placeholder="搜索名称、命令、规则…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search ? (
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                size="icon-xs"
                aria-label="清空搜索"
                onClick={() => setSearch("")}
              >
                <X aria-hidden="true" />
              </InputGroupButton>
            </InputGroupAddon>
          ) : null}
        </InputGroup>

        <ToggleGroup
          value={[filter]}
          onValueChange={(next) => {
            const picked = next[0] as StatusFilter | undefined
            if (picked) setFilter(picked)
          }}
          variant="outline"
          size="sm"
        >
          <ToggleGroupItem value="all">全部</ToggleGroupItem>
          <ToggleGroupItem value="enabled">已启用</ToggleGroupItem>
          <ToggleGroupItem value="disabled">已禁用</ToggleGroupItem>
          <ToggleGroupItem value="failed">失败</ToggleGroupItem>
        </ToggleGroup>

        <div className="ml-auto flex items-center gap-2">
          <RefreshButton
            onRefresh={() => {
              void jobsQuery.refetch()
              void recentRunsQuery.refetch()
            }}
            refreshing={jobsQuery.isFetching || recentRunsQuery.isFetching}
          />
          <Button size="sm" onClick={openCreate}>
            <Plus className="size-4" aria-hidden="true" />
            <span>新建任务</span>
          </Button>
        </div>
      </div>

      {jobsQuery.isError ? (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>加载内置定时任务失败</AlertTitle>
          <AlertDescription>
            {jobsQuery.error instanceof Error
              ? jobsQuery.error.message
              : "未知错误"}
          </AlertDescription>
        </Alert>
      ) : !jobsQuery.isLoading && filteredJobs.length === 0 ? (
        <Empty className="rounded-lg border py-10">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CalendarClock aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>
              {jobs.length === 0
                ? "还没有内置定时任务"
                : "没有符合筛选条件的任务"}
            </EmptyTitle>
            <EmptyDescription>
              {jobs.length === 0
                ? "内置任务保存在 HostDeck 数据库中，由服务端定时调度并记录每次运行输出。"
                : "试试清空搜索关键词或切换筛选状态。"}
            </EmptyDescription>
          </EmptyHeader>
          {jobs.length === 0 ? (
            <Button size="sm" onClick={openCreate}>
              <Plus className="size-4" aria-hidden="true" />
              <span>创建第一个任务</span>
            </Button>
          ) : null}
        </Empty>
      ) : isDesktop ? (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>启用</TableHead>
                <TableHead>任务</TableHead>
                <TableHead>触发规则</TableHead>
                <TableHead>下次执行</TableHead>
                <TableHead>上次结果</TableHead>
                <TableHead className="text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredJobs.map((job) => {
                const statusMeta = job.lastStatus
                  ? RUN_STATUS_META[job.lastStatus]
                  : null
                return (
                  <TableRow key={job.id}>
                    <TableCell className="w-16">
                      <Switch
                        aria-label={`${job.enabled ? "禁用" : "启用"} ${job.name}`}
                        checked={job.enabled}
                        disabled={mutations.update.isPending}
                        onCheckedChange={(checked) =>
                          void handleToggleEnabled(job, checked)
                        }
                      />
                    </TableCell>
                    <TableCell className="max-w-[260px]">
                      <div className="font-medium">{job.name}</div>
                      {job.description ? (
                        <div className="truncate text-xs text-muted-foreground">
                          {job.description}
                        </div>
                      ) : null}
                      <div className="truncate font-mono text-[11px] text-muted-foreground">
                        {job.command}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <div className="text-sm">{job.scheduleLabel}</div>
                      {job.triggerType === "cron" && job.cronExpr ? (
                        <div className="font-mono text-[11px] text-muted-foreground">
                          {job.cronExpr}
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs">
                      {job.enabled && job.nextRunAt ? (
                        <div>
                          <div>{formatRelativeUntil(job.nextRunAt, now)}</div>
                          <div className="text-muted-foreground">
                            {formatTimestamp(job.nextRunAt)}
                          </div>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">已禁用</span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs">
                      {statusMeta ? (
                        <div className="space-y-0.5">
                          <Badge
                            variant={statusMeta.variant}
                            className={statusMeta.className}
                          >
                            {job.runningCount > 0 ? "运行中" : statusMeta.label}
                          </Badge>
                          <div className="text-muted-foreground">
                            {formatTimestamp(job.lastRunAt)} ·{" "}
                            {formatDurationMs(job.lastDurationMs)}
                          </div>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">尚未运行</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`立即运行 ${job.name}`}
                          title="立即运行"
                          disabled={mutations.runNow.isPending}
                          onClick={() => void handleRunNow(job)}
                        >
                          <Play className="size-4" aria-hidden="true" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`查看 ${job.name} 历史`}
                          title="运行历史"
                          onClick={() => setHistoryJob(job)}
                        >
                          <History className="size-4" aria-hidden="true" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`编辑 ${job.name}`}
                          title="编辑"
                          onClick={() => openEdit(job)}
                        >
                          <Pencil className="size-4" aria-hidden="true" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`删除 ${job.name}`}
                          title="删除"
                          onClick={() => setDeletingJob(job)}
                        >
                          <Trash2
                            className="size-4 text-destructive"
                            aria-hidden="true"
                          />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredJobs.map((job) => {
            const statusMeta = job.lastStatus
              ? RUN_STATUS_META[job.lastStatus]
              : null
            return (
              <Card key={job.id}>
                <CardContent className="space-y-2.5 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate font-medium">{job.name}</span>
                        {statusMeta ? (
                          <Badge
                            variant={statusMeta.variant}
                            className={statusMeta.className}
                          >
                            {job.runningCount > 0 ? "运行中" : statusMeta.label}
                          </Badge>
                        ) : null}
                      </div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {job.scheduleLabel}
                        {job.triggerType === "cron" && job.cronExpr ? (
                          <span className="ml-1.5 font-mono">
                            ({job.cronExpr})
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <Switch
                      aria-label={`${job.enabled ? "禁用" : "启用"} ${job.name}`}
                      checked={job.enabled}
                      onCheckedChange={(checked) =>
                        void handleToggleEnabled(job, checked)
                      }
                    />
                  </div>

                  <div className="truncate rounded bg-muted/50 px-2 py-1 font-mono text-[11px] text-muted-foreground">
                    {job.command}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>
                      下次：
                      {job.enabled && job.nextRunAt
                        ? `${formatRelativeUntil(job.nextRunAt, now)}（${formatTimestamp(job.nextRunAt)}）`
                        : "已禁用"}
                    </span>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void handleRunNow(job)}
                      >
                        <Play className="size-3.5" aria-hidden="true" />
                        运行
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setHistoryJob(job)}
                      >
                        <History className="size-3.5" aria-hidden="true" />
                        历史
                      </Button>
                      <Button
                        variant="outline"
                        size="icon-sm"
                        aria-label={`编辑 ${job.name}`}
                        onClick={() => openEdit(job)}
                      >
                        <Pencil className="size-3.5" aria-hidden="true" />
                      </Button>
                      <Button
                        variant="outline"
                        size="icon-sm"
                        aria-label={`删除 ${job.name}`}
                        onClick={() => setDeletingJob(job)}
                      >
                        <Trash2
                          className="size-3.5 text-destructive"
                          aria-hidden="true"
                        />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {recentRuns.length > 0 ? (
        <div className="space-y-2 pt-2">
          <h2 className="text-sm font-medium">最近运行记录</h2>
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>任务</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead>来源</TableHead>
                  <TableHead>开始时间</TableHead>
                  <TableHead>耗时</TableHead>
                  <TableHead>退出码</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recentRuns.map((run) => {
                  const meta = RUN_STATUS_META[run.status]
                  return (
                    <TableRow
                      key={run.id}
                      className="cursor-pointer hover:bg-muted/50"
                      onClick={() => setDetailRunId(run.id)}
                    >
                      <TableCell className="font-medium">
                        {run.jobName}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={meta.variant}
                          className={meta.className}
                        >
                          {meta.label}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {run.triggerSource === "manual" ? "手动" : "定时"}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                        {formatTimestamp(run.startedAt)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs tabular-nums">
                        {formatDurationMs(run.durationMs)}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {run.exitCode ?? "—"}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        </div>
      ) : null}

      {formOpen ? (
        <JobFormDialog
          key={editingJob?.id ?? "new"}
          open={formOpen}
          onOpenChange={(open) => {
            setFormOpen(open)
            if (!open) setEditingJob(null)
          }}
          initialJob={editingJob}
          submitting={mutations.create.isPending || mutations.update.isPending}
          errorMessage={formError}
          onSubmit={handleFormSubmit}
        />
      ) : null}

      <AlertDialog
        open={Boolean(deletingJob)}
        onOpenChange={(open) => {
          if (!open) setDeletingJob(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除定时任务</AlertDialogTitle>
            <AlertDialogDescription>
              将永久删除任务「{deletingJob?.name}
              」及其全部运行历史记录。此操作不可恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => void handleConfirmDelete()}
            >
              确认删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Sheet
        open={Boolean(historyJob)}
        onOpenChange={(open) => {
          if (!open) setHistoryJob(null)
        }}
      >
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
          <SheetHeader>
            <SheetTitle>{historyJob?.name} — 运行历史</SheetTitle>
            <SheetDescription>
              点击任意记录查看完整标准输出与错误日志。
            </SheetDescription>
          </SheetHeader>
          <div className="mt-4 space-y-2">
            {(jobRunsQuery.data?.runs ?? []).length === 0 ? (
              <div className="py-8 text-center text-sm text-muted-foreground">
                暂无运行记录
              </div>
            ) : (
              (jobRunsQuery.data?.runs ?? []).map((run) => {
                const meta = RUN_STATUS_META[run.status]
                return (
                  <button
                    key={run.id}
                    type="button"
                    onClick={() => setDetailRunId(run.id)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border p-3 text-left transition-colors hover:bg-muted/50"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <Badge
                          variant={meta.variant}
                          className={meta.className}
                        >
                          {meta.label}
                        </Badge>
                        <span className="text-xs text-muted-foreground">
                          {run.triggerSource === "manual"
                            ? "手动触发"
                            : "定时触发"}
                        </span>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {formatTimestamp(run.startedAt)} · 耗时{" "}
                        {formatDurationMs(run.durationMs)}
                      </div>
                      {run.errorMessage ? (
                        <div className="truncate text-xs text-destructive">
                          {run.errorMessage}
                        </div>
                      ) : null}
                    </div>
                    <span className="shrink-0 font-mono text-xs text-muted-foreground">
                      code {run.exitCode ?? "—"}
                    </span>
                  </button>
                )
              })
            )}
          </div>
        </SheetContent>
      </Sheet>

      <RunDetailDialog
        runId={detailRunId}
        onOpenChange={(open) => {
          if (!open) setDetailRunId(null)
        }}
      />
    </div>
  )
}
