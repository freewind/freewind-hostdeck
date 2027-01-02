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
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import type { MediaExportJob } from "@shared/api-contract"
import { getMediaExportJobScreenshotUrl } from "@shared/client-api"
import { Loader2, Square } from "lucide-react"

export const formatBytes = (bytes: number | null | undefined): string => {
  if (!bytes || bytes <= 0) return "-"
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
  }
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${Math.round(bytes / 1024)} KB`
}

export const formatDuration = (sec: number | null | undefined): string => {
  if (!sec || sec <= 0) return "-"
  const total = Math.round(sec)
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, "0")}`
}

export const formatTime = (ts: number): string => {
  const d = new Date(ts)
  return d.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })
}

export const JOB_KIND_LABELS: Record<MediaExportJob["kind"], string> = {
  soda_scan: "汽水歌单扫描",
  soda_export: "汽水音乐导出",
  douyin_scan: "抖音收藏扫描",
  douyin_export: "抖音视频导出",
}

export const JOB_STATUS_BADGES: Record<
  MediaExportJob["status"],
  {
    label: string
    variant: "default" | "secondary" | "destructive" | "outline"
  }
> = {
  running: { label: "执行中", variant: "default" },
  completed: { label: "已完成", variant: "secondary" },
  failed: { label: "失败", variant: "destructive" },
  cancelled: { label: "已取消", variant: "outline" },
}

export const ActiveJobCard = ({
  job,
  cancelling,
  onCancel,
}: {
  job: MediaExportJob
  cancelling: boolean
  onCancel: (id: string) => void
}) => {
  const progressPercent =
    job.progressTotal > 0
      ? Math.min(
          100,
          Math.round((job.progressCurrent / job.progressTotal) * 100)
        )
      : null

  return (
    <Card className="border-primary/40">
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Loader2 className="size-4 animate-spin text-primary" />
            <CardTitle className="text-base">
              {JOB_KIND_LABELS[job.kind]}
            </CardTitle>
            <Badge variant="default">执行中</Badge>
          </div>
          <Button
            variant="destructive"
            size="sm"
            disabled={cancelling}
            onClick={() => onCancel(job.id)}
          >
            <Square className="size-3.5" />
            取消任务
          </Button>
        </div>
        <CardDescription>{job.message}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {progressPercent !== null ? (
          <div className="h-2 w-full overflow-hidden rounded-full bg-subtle">
            <div
              className="h-full bg-primary transition-all"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        ) : null}
        {job.logs.length > 0 ? (
          <pre className="max-h-40 overflow-auto rounded-md bg-subtle p-2 text-xs leading-relaxed">
            {job.logs.slice(-20).join("\n")}
          </pre>
        ) : null}
      </CardContent>
    </Card>
  )
}

export const JobHistoryCard = ({
  jobs,
  loading,
}: {
  jobs: MediaExportJob[]
  loading: boolean
}) => (
  <Card>
    <CardHeader className="pb-3">
      <CardTitle className="text-base">历史任务</CardTitle>
      <CardDescription>
        后台独立执行，刷新网页或切后台不会中断任务
      </CardDescription>
    </CardHeader>
    <CardContent className="flex flex-col gap-3">
      {loading ? (
        <Skeleton className="h-24 w-full" />
      ) : jobs.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>暂无任务记录</EmptyTitle>
            <EmptyDescription>
              发起扫描或导出后，这里会保留执行日志和结果。
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        jobs.map((job) => {
          const badge = JOB_STATUS_BADGES[job.status]
          return (
            <div key={job.id} className="rounded-lg border p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-medium">
                    {JOB_KIND_LABELS[job.kind]}
                  </span>
                  <Badge variant={badge.variant}>{badge.label}</Badge>
                  {job.progressTotal > 0 ? (
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {job.progressCurrent}/{job.progressTotal}
                    </span>
                  ) : null}
                </div>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {formatTime(job.startedAt)}
                  {job.finishedAt ? ` → ${formatTime(job.finishedAt)}` : ""}
                </span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {job.message}
              </p>
              {job.hasScreenshot ? (
                <div className="mt-2">
                  <a
                    href={getMediaExportJobScreenshotUrl(job.id)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-block overflow-hidden rounded border"
                  >
                    <img
                      src={getMediaExportJobScreenshotUrl(job.id)}
                      alt="异常现场截图"
                      className="max-h-64 w-auto object-contain"
                    />
                  </a>
                </div>
              ) : null}
              {job.logs.length > 0 ? (
                <pre className="mt-2 max-h-36 overflow-auto rounded bg-subtle p-2 text-xs">
                  {job.logs.slice(-15).join("\n")}
                </pre>
              ) : null}
            </div>
          )
        })
      )}
    </CardContent>
  </Card>
)
