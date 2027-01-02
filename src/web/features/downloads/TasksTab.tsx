import { PopConfirm } from "@freewind-ui/components/pop-confirm"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import {
  Empty,
  EmptyDescription,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Progress } from "@freewind-ui/primitives/progress"
import type { DownloadTask } from "@shared/api-contract/schemas/downloads"
import { describeError, formatBytes } from "@shared/format"
import { Activity, Ban, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { PlatformBadge, TaskStatusBadge } from "./badges"
import { useDownloadMutations } from "./queries"

const formatTime = (iso: string) =>
  new Date(iso).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  })

export const TasksTab = ({ tasks }: { tasks: DownloadTask[] }) => {
  const { cancelTask, clearFinished } = useDownloadMutations()

  const handleCancel = async (task: DownloadTask) => {
    try {
      await cancelTask.mutateAsync(task.id)
      toast.success(`已取消任务：${task.title}`)
    } catch (err) {
      toast.error(describeError(err))
    }
  }

  const handleClear = async () => {
    try {
      const res = await clearFinished.mutateAsync()
      toast.success(res.message)
    } catch (err) {
      toast.error(describeError(err))
    }
  }

  const hasFinished = tasks.some(
    (t) =>
      t.status === "completed" ||
      t.status === "failed" ||
      t.status === "cancelled"
  )

  return (
    <div className="flex flex-col gap-4">
      {hasFinished ? (
        <div className="flex justify-end">
          <PopConfirm
            title="清理已结束的任务记录？"
            description="仅清理已完成、失败、已取消的任务日志，不影响索引库与已下载文件。"
            actionLabel="清理"
            onConfirm={handleClear}
          >
            <Button variant="outline" size="sm">
              <Trash2 className="size-3.5" aria-hidden="true" />
              清理已结束
            </Button>
          </PopConfirm>
        </div>
      ) : null}

      {tasks.length === 0 ? (
        <Empty className="rounded-[var(--radius-lg)] border border-border py-12">
          <Activity
            className="size-8 text-muted-foreground"
            aria-hidden="true"
          />
          <EmptyTitle>当前没有任务</EmptyTitle>
          <EmptyDescription>
            在来源分组点击「同步索引」，或在资料库对某条资源点击下载后，任务会出现在这里。
          </EmptyDescription>
        </Empty>
      ) : (
        <div className="flex flex-col gap-3">
          {tasks.map((task) => (
            <Card key={task.id}>
              <CardHeader className="gap-2 pb-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <PlatformBadge platform={task.platform} />
                    <TaskStatusBadge status={task.status} />
                    <CardTitle className="truncate text-sm">
                      {task.title}
                    </CardTitle>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[length:var(--fw-font-sm)] text-muted-foreground">
                      {task.engine}
                    </span>
                    {task.status === "queued" || task.status === "running" ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void handleCancel(task)}
                      >
                        <Ban className="size-3.5" aria-hidden="true" />
                        取消
                      </Button>
                    ) : null}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="flex flex-col gap-2">
                {task.progress !== null ? (
                  <div className="flex flex-col gap-1">
                    <Progress value={task.progress} trackClassName="h-2" />
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[length:var(--fw-font-sm)] text-muted-foreground tabular-nums">
                      <span>{task.progress.toFixed(1)}%</span>
                      <div className="flex items-center gap-3">
                        {task.downloadedBytes !== null ? (
                          <span>
                            {formatBytes(task.downloadedBytes)}
                            {task.totalBytes
                              ? ` / ${formatBytes(task.totalBytes)}`
                              : ""}
                          </span>
                        ) : null}
                        {task.speedText ? <span>{task.speedText}</span> : null}
                        {task.etaText ? <span>ETA {task.etaText}</span> : null}
                      </div>
                    </div>
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[length:var(--fw-font-sm)] text-muted-foreground tabular-nums">
                  <span>创建：{formatTime(task.createdAt)}</span>
                  {task.finishedAt ? (
                    <span>结束：{formatTime(task.finishedAt)}</span>
                  ) : null}
                  {task.outputPath ? (
                    <span className="truncate font-mono">
                      目标：{task.outputPath}
                    </span>
                  ) : null}
                </div>

                {task.error ? (
                  <div className="rounded-[var(--radius-sm)] bg-destructive/10 px-2.5 py-1.5 text-[length:var(--fw-font-sm)] text-destructive">
                    {task.error}
                  </div>
                ) : null}

                {task.logTail ? (
                  <pre className="max-h-40 overflow-auto rounded-[var(--radius-md)] border border-border bg-subtle/40 p-2 font-mono text-[11px] leading-relaxed text-muted-foreground whitespace-pre-wrap break-all">
                    {task.logTail}
                  </pre>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
