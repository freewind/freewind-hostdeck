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
import { AlertCircle } from "lucide-react"
import { useScheduleRunDetailQuery } from "./queries"

export const RUN_STATUS_META = {
  running: {
    label: "运行中",
    variant: "secondary" as const,
    className: "text-blue-700 dark:text-blue-400",
  },
  succeeded: {
    label: "成功",
    variant: "secondary" as const,
    className: "text-emerald-700 dark:text-emerald-400",
  },
  failed: {
    label: "失败",
    variant: "destructive" as const,
    className: "",
  },
  timed_out: {
    label: "超时",
    variant: "destructive" as const,
    className: "",
  },
  skipped: {
    label: "已跳过",
    variant: "outline" as const,
    className: "text-amber-700 dark:text-amber-400",
  },
}

export const formatDurationMs = (ms: number | null): string => {
  if (ms === null) return "—"
  if (ms < 1000) return `${ms} ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`
  const m = Math.floor(ms / 60_000)
  const s = Math.round((ms % 60_000) / 1000)
  return `${m} 分 ${s} 秒`
}

export const formatTimestamp = (ms: number | null): string =>
  ms === null
    ? "—"
    : new Date(ms).toLocaleString("zh-CN", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      })

type RunDetailDialogProps = {
  runId: string | null
  onOpenChange: (open: boolean) => void
}

export const RunDetailDialog = ({
  runId,
  onOpenChange,
}: RunDetailDialogProps) => {
  const query = useScheduleRunDetailQuery(runId)
  const detail = query.data
  const statusMeta = detail ? RUN_STATUS_META[detail.status] : null

  return (
    <Dialog open={Boolean(runId)} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            <span>{detail?.jobName ?? "运行详情"}</span>
            {statusMeta ? (
              <Badge
                variant={statusMeta.variant}
                className={statusMeta.className}
              >
                {statusMeta.label}
              </Badge>
            ) : null}
          </DialogTitle>
          <DialogDescription>
            {detail
              ? `${detail.triggerSource === "manual" ? "手动触发" : "定时触发"} · 开始于 ${formatTimestamp(detail.startedAt)} · 耗时 ${formatDurationMs(detail.durationMs)} · 退出码 ${detail.exitCode ?? "—"}`
              : "查看命令标准输出与错误日志"}
          </DialogDescription>
        </DialogHeader>

        {query.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
            <Spinner />
            <span>正在加载日志…</span>
          </div>
        ) : query.isError ? (
          <Alert variant="destructive">
            <AlertCircle aria-hidden="true" />
            <AlertDescription>
              {query.error instanceof Error
                ? query.error.message
                : "加载运行记录失败"}
            </AlertDescription>
          </Alert>
        ) : detail ? (
          <div className="space-y-3">
            {detail.errorMessage ? (
              <Alert variant="destructive">
                <AlertCircle aria-hidden="true" />
                <AlertDescription>{detail.errorMessage}</AlertDescription>
              </Alert>
            ) : null}

            {detail.truncated ? (
              <div className="text-xs text-amber-700 dark:text-amber-400">
                提示：输出超过 256 KiB，仅保留前半部分。
              </div>
            ) : null}

            <div className="space-y-1.5">
              <div className="text-xs font-medium text-muted-foreground">
                标准输出（stdout）
              </div>
              <ScrollArea className="max-h-56 rounded-md border bg-subtle/40 p-2.5">
                <pre className="whitespace-pre-wrap break-all font-mono text-xs">
                  {detail.stdout || "（无输出）"}
                </pre>
              </ScrollArea>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-medium text-muted-foreground">
                错误输出（stderr）
              </div>
              <ScrollArea className="max-h-56 rounded-md border bg-subtle/40 p-2.5">
                <pre className="whitespace-pre-wrap break-all font-mono text-xs text-destructive">
                  {detail.stderr || "（无错误输出）"}
                </pre>
              </ScrollArea>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
