import { Alert, AlertDescription } from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import { ScrollArea } from "@freewind-ui/primitives/scroll-area"
import { Spinner } from "@freewind-ui/primitives/spinner"
import type { FileSyncRunStatus, FileSyncSpace } from "@shared/api-contract"
import { describeError, formatBytes } from "@shared/format"
import { HostDisplay } from "@web/features/hosts/HostDisplay"
import { useFileSyncRunsQuery } from "./queries"

type SyncRunsSheetProps = {
  space: FileSyncSpace | null
  onOpenChange: (open: boolean) => void
}

const STATUS_META: Record<
  FileSyncRunStatus,
  {
    label: string
    variant: "default" | "secondary" | "destructive" | "outline"
  }
> = {
  running: { label: "同步中", variant: "secondary" },
  done: { label: "完成", variant: "default" },
  partial: { label: "部分异常", variant: "secondary" },
  failed: { label: "失败", variant: "destructive" },
  cancelled: { label: "已停止", variant: "outline" },
  unknown: { label: "结果未知", variant: "outline" },
}

const formatTime = (ms: number | null): string =>
  ms ? new Date(ms).toLocaleString("zh-CN") : "—"

const formatDuration = (start: number, end: number | null): string => {
  if (!end) return "进行中"
  const seconds = Math.max(0, Math.round((end - start) / 1000))
  if (seconds < 60) return `${seconds} 秒`
  const mins = Math.floor(seconds / 60)
  const rem = seconds % 60
  return rem === 0 ? `${mins} 分钟` : `${mins} 分 ${rem} 秒`
}

export const SyncRunsSheet = ({ space, onOpenChange }: SyncRunsSheetProps) => {
  const runsQuery = useFileSyncRunsQuery(space?.id ?? null)

  return (
    <Dialog open={space !== null} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88dvh] w-full flex-col gap-3 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>同步历史{space ? ` · ${space.name}` : ""}</DialogTitle>
          <DialogDescription>
            展示最近 50 次手动与自动同步记录及逐目标明细。
          </DialogDescription>
        </DialogHeader>

        <ScrollArea className="min-h-0 flex-1 pr-2">
          {runsQuery.isPending ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
              <Spinner />
              加载历史记录…
            </div>
          ) : runsQuery.isError ? (
            <Alert variant="destructive">
              <AlertDescription>
                {describeError(runsQuery.error)}
              </AlertDescription>
            </Alert>
          ) : (runsQuery.data?.runs.length ?? 0) === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              还没有同步记录。
            </div>
          ) : (
            <div className="flex flex-col gap-3 pb-4">
              {runsQuery.data?.runs.map((run) => {
                const meta = STATUS_META[run.status]
                return (
                  <div
                    key={run.id}
                    className="flex flex-col gap-2 rounded-lg border p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant={meta.variant}>{meta.label}</Badge>
                        <Badge variant="outline">
                          {run.trigger === "auto" ? "自动" : "手动"}
                        </Badge>
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {formatTime(run.startedAt)} ·{" "}
                        {formatDuration(run.startedAt, run.finishedAt)}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                      <span>新增 {run.counts.added}</span>
                      <span>更新 {run.counts.updated}</span>
                      <span>跳过 {run.counts.skipped}</span>
                      {run.counts.archived > 0 ? (
                        <span>回收 {run.counts.archived}</span>
                      ) : null}
                      {run.counts.failed > 0 ? (
                        <span className="text-destructive">
                          失败 {run.counts.failed}
                        </span>
                      ) : null}
                      <span>
                        已传 {formatBytes(run.counts.bytesTransferred)}
                      </span>
                    </div>

                    {run.message ? (
                      <div className="text-xs">{run.message}</div>
                    ) : null}

                    {run.targetResults.length > 0 ? (
                      <div className="flex flex-col gap-1.5 border-t pt-2">
                        {run.targetResults.map((target) => (
                          <div
                            key={`${run.id}:${target.targetId}`}
                            className="flex flex-col gap-1 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span className="inline-flex min-w-0 items-center gap-1 font-medium">
                                <HostDisplay
                                  hostId={target.hostId}
                                  name={target.hostName}
                                />
                                <span className="shrink-0 text-muted-foreground">
                                  ·
                                </span>
                                <span className="truncate font-mono font-normal text-muted-foreground">
                                  {target.targetPath}
                                </span>
                              </span>
                              <span className="shrink-0 text-muted-foreground">
                                {target.message}
                              </span>
                            </div>
                            {target.errors.length > 0 ? (
                              <div className="rounded bg-destructive/10 p-1.5 text-destructive">
                                {target.errors.slice(0, 5).map((err) => (
                                  <div key={err} className="break-all">
                                    {err}
                                  </div>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          )}
        </ScrollArea>
      </DialogContent>
    </Dialog>
  )
}
