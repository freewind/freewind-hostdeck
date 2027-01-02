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
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import { ScrollArea } from "@freewind-ui/primitives/scroll-area"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@freewind-ui/primitives/table"
import { Textarea } from "@freewind-ui/primitives/textarea"
import {
  fetchSystemServiceLogs,
  newRequestId,
  type RunSystemCrontabResponse,
  revealSystemService,
  setSystemServiceEnabled,
  startSystemService,
} from "@shared/client-api"
import {
  AlertCircle,
  FileText,
  FolderOpen,
  Pencil,
  Play,
  Power,
  Trash2,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { useScheduleMutations, useSystemSchedulesQuery } from "./queries"
import { formatDurationMs, formatTimestamp } from "./RunDetailDialog"

const DOMAIN_LABEL: Record<"user" | "global" | "system", string> = {
  user: "用户 LaunchAgents",
  global: "全局 LaunchAgents",
  system: "系统 LaunchDaemons",
}

const LAUNCHD_STATE_META = {
  running: {
    label: "运行中",
    className: "text-emerald-700 dark:text-emerald-400",
  },
  failed: {
    label: "异常",
    className: "text-destructive",
  },
  stopped: {
    label: "已停止",
    className: "text-muted-foreground",
  },
  disabled: {
    label: "已禁用",
    className: "text-amber-700 dark:text-amber-400",
  },
}

const toggleLineComment = (raw: string, lineIndex: number): string => {
  const lines = raw.split(/\r?\n/)
  const current = lines[lineIndex]
  if (current === undefined) return raw
  const trimmed = current.trimStart()
  lines[lineIndex] = trimmed.startsWith("#")
    ? current.replace(/^(\s*)#+\s?/, "$1")
    : `# ${current}`
  return lines.join("\n")
}

const deleteLine = (raw: string, lineIndex: number): string => {
  const lines = raw.split(/\r?\n/)
  lines.splice(lineIndex, 1)
  return lines.join("\n")
}

export const SystemSchedulesTab = () => {
  const query = useSystemSchedulesQuery()
  const mutations = useScheduleMutations()

  const [editOpen, setEditOpen] = useState(false)
  const [draftRaw, setDraftRaw] = useState("")
  const [saveError, setSaveError] = useState<string | null>(null)
  const [deletingLine, setDeletingLine] = useState<{
    lineIndex: number
    label: string
  } | null>(null)
  const [runResult, setRunResult] = useState<RunSystemCrontabResponse | null>(
    null
  )
  const [logDialog, setLogDialog] = useState<{
    label: string
    content: string
    path: string | null
  } | null>(null)

  const data = query.data
  const crontab = data?.crontab
  const launchdItems = data?.launchd ?? []
  const systemdTimers = data?.systemdTimers ?? []

  const openCrontabEditor = () => {
    setDraftRaw(crontab?.raw ?? "")
    setSaveError(null)
    setEditOpen(true)
  }

  const handleSaveCrontab = async () => {
    setSaveError(null)
    try {
      await mutations.saveCrontab.mutateAsync(draftRaw)
      toast.success("已保存用户 Crontab")
      setEditOpen(false)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "保存 Crontab 失败")
    }
  }

  const handleToggleCrontabLine = async (
    lineIndex: number,
    enabled: boolean
  ) => {
    if (!crontab) return
    const nextRaw = toggleLineComment(crontab.raw, lineIndex)
    try {
      await mutations.saveCrontab.mutateAsync(nextRaw)
      toast.success(enabled ? "已禁用该 Crontab 条目" : "已启用该 Crontab 条目")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "更新 Crontab 失败")
    }
  }

  const handleConfirmDeleteLine = async () => {
    if (!crontab || !deletingLine) return
    const nextRaw = deleteLine(crontab.raw, deletingLine.lineIndex)
    try {
      await mutations.saveCrontab.mutateAsync(nextRaw)
      toast.success("已删除该 Crontab 条目")
      setDeletingLine(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "删除失败")
    }
  }

  const handleRunCrontab = async (command: string) => {
    try {
      const res = await mutations.runCrontab.mutateAsync({
        command,
        timeoutSeconds: 60,
      })
      setRunResult(res)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "执行失败")
    }
  }

  const handleLaunchdStart = async (
    domain: "user" | "global" | "system",
    label: string
  ) => {
    try {
      const res = await startSystemService(newRequestId(), { domain, label })
      if (res.kind === "completed") {
        toast.success(res.body.message || `已触发 ${label}`)
      } else {
        toast.success(`已提交触发任务：${label}`)
      }
      void query.refetch()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "触发失败")
    }
  }

  const handleLaunchdToggleDisabled = async (
    domain: "user" | "global" | "system",
    label: string,
    currentlyDisabled: boolean
  ) => {
    try {
      const res = await setSystemServiceEnabled(newRequestId(), {
        domain,
        label,
        disabled: !currentlyDisabled,
      })
      if (res.kind === "completed") {
        toast.success(
          res.body.message ||
            (currentlyDisabled ? `已启用 ${label}` : `已禁用 ${label}`)
        )
      } else {
        toast.success(`已提交状态变更：${label}`)
      }
      void query.refetch()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "切换状态失败")
    }
  }

  const handleLaunchdReveal = async (
    domain: "user" | "global" | "system",
    label: string
  ) => {
    try {
      const res = await revealSystemService(newRequestId(), { domain, label })
      if (res.kind === "completed") {
        toast.success(res.body.message || "已在访达中定位")
      } else {
        toast.success("已提交定位请求")
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "定位失败")
    }
  }

  const handleLaunchdLogs = async (
    domain: "user" | "global" | "system",
    label: string
  ) => {
    try {
      const res = await fetchSystemServiceLogs({
        domain,
        label,
        stream: "stderr",
        lines: 200,
      })
      setLogDialog({
        label,
        path: res.path,
        content: res.exists
          ? res.content || "（日志文件为空）"
          : "（日志文件不存在）",
      })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "读取日志失败")
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          直接读取操作系统原生的 Crontab 与{" "}
          {data?.platform === "linux" ? "Systemd Timers" : "Launchd 定时项"}
          ，由系统调度，HostDeck 停止后仍会继续运行。
        </p>
        <RefreshButton
          onRefresh={() => void query.refetch()}
          loading={query.isFetching}
        />
      </div>

      {query.isError ? (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>读取系统定时任务失败</AlertTitle>
          <AlertDescription>
            {query.error instanceof Error ? query.error.message : "未知错误"}
          </AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-3">
          <CardTitle className="text-base">用户 Crontab</CardTitle>
          <Button
            size="sm"
            variant="outline"
            disabled={!crontab?.supported}
            onClick={openCrontabEditor}
          >
            <Pencil className="size-3.5" aria-hidden="true" />
            <span>{crontab?.raw.trim() ? "编辑 Crontab" : "新建 Crontab"}</span>
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {crontab?.error ? (
            <Alert variant="destructive">
              <AlertCircle aria-hidden="true" />
              <AlertDescription>{crontab.error}</AlertDescription>
            </Alert>
          ) : null}

          {!crontab || crontab.entries.length === 0 ? (
            <div className="rounded-md border border-dashed py-6 text-center text-sm text-muted-foreground">
              当前用户没有配置 Crontab 条目。点击右上角「新建
              Crontab」即可添加。
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>状态</TableHead>
                    <TableHead>表达式 / 周期</TableHead>
                    <TableHead>命令</TableHead>
                    <TableHead>下次执行</TableHead>
                    <TableHead className="text-right">操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {crontab.entries.map((entry) => (
                    <TableRow key={`${entry.lineIndex}-${entry.raw}`}>
                      <TableCell className="whitespace-nowrap">
                        <Badge
                          variant={entry.enabled ? "secondary" : "outline"}
                        >
                          {entry.enabled ? "已启用" : "已注释"}
                        </Badge>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <div className="font-mono text-xs">
                          {entry.schedule}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {entry.description}
                        </div>
                      </TableCell>
                      <TableCell className="max-w-[320px] truncate font-mono text-xs">
                        {entry.command}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                        {entry.nextRuns[0]
                          ? formatTimestamp(entry.nextRuns[0])
                          : "—"}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="立即执行该 Crontab 命令"
                            title="立即执行"
                            disabled={mutations.runCrontab.isPending}
                            onClick={() => void handleRunCrontab(entry.command)}
                          >
                            <Play className="size-4" aria-hidden="true" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={
                              entry.enabled ? "注释禁用" : "取消注释启用"
                            }
                            title={entry.enabled ? "禁用" : "启用"}
                            disabled={mutations.saveCrontab.isPending}
                            onClick={() =>
                              void handleToggleCrontabLine(
                                entry.lineIndex,
                                entry.enabled
                              )
                            }
                          >
                            <Power className="size-4" aria-hidden="true" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="删除该 Crontab 条目"
                            title="删除"
                            onClick={() =>
                              setDeletingLine({
                                lineIndex: entry.lineIndex,
                                label: `${entry.schedule} ${entry.command}`,
                              })
                            }
                          >
                            <Trash2
                              className="size-4 text-destructive"
                              aria-hidden="true"
                            />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {crontab && crontab.envLines.length > 0 ? (
            <div className="text-xs text-muted-foreground">
              环境变量：{crontab.envLines.join(" · ")}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {data?.platform === "linux" ? (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Systemd Timers（只读）</CardTitle>
          </CardHeader>
          <CardContent>
            {data.systemdError ? (
              <Alert variant="destructive">
                <AlertCircle aria-hidden="true" />
                <AlertDescription>{data.systemdError}</AlertDescription>
              </Alert>
            ) : systemdTimers.length === 0 ? (
              <div className="rounded-md border border-dashed py-6 text-center text-sm text-muted-foreground">
                未检测到 systemd timer。
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Timer</TableHead>
                      <TableHead>触发目标</TableHead>
                      <TableHead>下次触发</TableHead>
                      <TableHead>上次触发</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {systemdTimers.map((timer) => (
                      <TableRow key={timer.unit}>
                        <TableCell className="font-mono text-xs">
                          {timer.unit}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {timer.activates || "—"}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs">
                          {timer.rawNext}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                          {timer.rawLast}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">
              macOS Launchd 定时项（{launchdItems.length}）
            </CardTitle>
          </CardHeader>
          <CardContent>
            {launchdItems.length === 0 ? (
              <div className="rounded-md border border-dashed py-6 text-center text-sm text-muted-foreground">
                未在 LaunchAgents / LaunchDaemons 中发现带 StartInterval 或
                StartCalendarInterval 的定时项。
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Label</TableHead>
                      <TableHead>域</TableHead>
                      <TableHead>触发周期</TableHead>
                      <TableHead>状态</TableHead>
                      <TableHead>退出码</TableHead>
                      <TableHead className="text-right">操作</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {launchdItems.map((item) => {
                      const stateMeta = LAUNCHD_STATE_META[item.state]
                      return (
                        <TableRow key={`${item.domain}:${item.filePath}`}>
                          <TableCell className="max-w-[260px]">
                            <div className="truncate font-mono text-xs font-medium">
                              {item.label}
                            </div>
                            <div className="truncate font-mono text-[11px] text-muted-foreground">
                              {item.program}
                            </div>
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                            {DOMAIN_LABEL[item.domain]}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs">
                            {item.scheduleLabel}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs">
                            <span className={stateMeta.className}>
                              {stateMeta.label}
                            </span>
                          </TableCell>
                          <TableCell className="font-mono text-xs">
                            {item.lastExitCode ?? "—"}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="inline-flex items-center gap-1">
                              {!item.requiresRoot ? (
                                <>
                                  <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label={`立即触发 ${item.label}`}
                                    title="立即触发"
                                    onClick={() =>
                                      void handleLaunchdStart(
                                        item.domain,
                                        item.label
                                      )
                                    }
                                  >
                                    <Play
                                      className="size-4"
                                      aria-hidden="true"
                                    />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label={`${item.disabled ? "启用" : "禁用"} ${item.label}`}
                                    title={item.disabled ? "启用" : "禁用"}
                                    onClick={() =>
                                      void handleLaunchdToggleDisabled(
                                        item.domain,
                                        item.label,
                                        item.disabled
                                      )
                                    }
                                  >
                                    <Power
                                      className="size-4"
                                      aria-hidden="true"
                                    />
                                  </Button>
                                </>
                              ) : null}
                              {item.hasLogs ? (
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  aria-label={`查看 ${item.label} 日志`}
                                  title="查看错误日志"
                                  onClick={() =>
                                    void handleLaunchdLogs(
                                      item.domain,
                                      item.label
                                    )
                                  }
                                >
                                  <FileText
                                    className="size-4"
                                    aria-hidden="true"
                                  />
                                </Button>
                              ) : null}
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`在访达中定位 ${item.label}`}
                                title="在访达中定位"
                                onClick={() =>
                                  void handleLaunchdReveal(
                                    item.domain,
                                    item.label
                                  )
                                }
                              >
                                <FolderOpen
                                  className="size-4"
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
            )}
          </CardContent>
        </Card>
      )}

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>编辑用户 Crontab</DialogTitle>
            <DialogDescription>
              每行一条任务，格式：分 时 日 月 星期 命令。保存时会交给系统
              crontab 校验安装；清空保存将移除 crontab。
            </DialogDescription>
          </DialogHeader>
          <Textarea
            rows={12}
            className="font-mono text-xs"
            placeholder={
              "# 示例：每天凌晨 3 点执行脚本\n0 3 * * * /bin/sh /path/to/backup.sh"
            }
            value={draftRaw}
            onChange={(e) => setDraftRaw(e.target.value)}
          />
          {saveError ? (
            <Alert variant="destructive">
              <AlertCircle aria-hidden="true" />
              <AlertDescription>{saveError}</AlertDescription>
            </Alert>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditOpen(false)}>
              取消
            </Button>
            <Button
              disabled={mutations.saveCrontab.isPending}
              onClick={() => void handleSaveCrontab()}
            >
              {mutations.saveCrontab.isPending ? "保存中…" : "保存 Crontab"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(deletingLine)}
        onOpenChange={(open) => {
          if (!open) setDeletingLine(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除 Crontab 条目</AlertDialogTitle>
            <AlertDialogDescription className="break-all font-mono text-xs">
              {deletingLine?.label}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => void handleConfirmDeleteLine()}
            >
              确认删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog
        open={Boolean(runResult)}
        onOpenChange={(open) => {
          if (!open) setRunResult(null)
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Crontab 命令执行结果</DialogTitle>
            <DialogDescription>
              {runResult
                ? `退出码 ${runResult.exitCode ?? "—"} · 耗时 ${formatDurationMs(runResult.durationMs)}${runResult.timedOut ? "（超时终止）" : ""}`
                : ""}
            </DialogDescription>
          </DialogHeader>
          {runResult ? (
            <div className="space-y-3">
              <div className="rounded border bg-subtle/40 px-2.5 py-1.5 font-mono text-xs">
                {runResult.command}
              </div>
              <div className="space-y-1">
                <div className="text-xs font-medium text-muted-foreground">
                  标准输出（stdout）
                </div>
                <ScrollArea className="max-h-48 rounded border bg-subtle/40 p-2.5">
                  <pre className="whitespace-pre-wrap break-all font-mono text-xs">
                    {runResult.stdout || "（无输出）"}
                  </pre>
                </ScrollArea>
              </div>
              <div className="space-y-1">
                <div className="text-xs font-medium text-muted-foreground">
                  错误输出（stderr）
                </div>
                <ScrollArea className="max-h-48 rounded border bg-subtle/40 p-2.5">
                  <pre className="whitespace-pre-wrap break-all font-mono text-xs text-destructive">
                    {runResult.stderr || "（无错误输出）"}
                  </pre>
                </ScrollArea>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(logDialog)}
        onOpenChange={(open) => {
          if (!open) setLogDialog(null)
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{logDialog?.label} — stderr 日志</DialogTitle>
            <DialogDescription className="break-all font-mono text-xs">
              {logDialog?.path ?? "未配置日志路径"}
            </DialogDescription>
          </DialogHeader>
          <ScrollArea className="max-h-80 rounded border bg-subtle/40 p-2.5">
            <pre className="whitespace-pre-wrap break-all font-mono text-xs">
              {logDialog?.content}
            </pre>
          </ScrollArea>
        </DialogContent>
      </Dialog>
    </div>
  )
}
