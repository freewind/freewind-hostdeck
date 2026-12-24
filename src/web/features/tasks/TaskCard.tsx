import { Button } from "@freewind-ui/primitives/button"
import { Progress } from "@freewind-ui/primitives/progress"
import { TASK_KINDS, type TaskRecord } from "@shared/api-contract"
import { cancelTask } from "@shared/client-api"
import { describeError, formatBytes, formatTimestamp } from "@shared/format"
import { TASK_ELAPSED_PREFIX } from "@shared/task-policy"
import { resolveTaskSpeedText } from "@shared/transfer-speed"
import { Square } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { useClockSeconds } from "./clock"
import { taskKindLabel, taskStatusLabel } from "./labels"
import { TaskResult } from "./TaskResult"

/**
 * 已用时间只说明等了多久，不是进度。进度数字完全来自任务上报，
 * 只有进行中的任务才需要每秒走动这个时钟。
 */
const progressText = (task: TaskRecord): string | null => {
  const progress = task.progress
  if (!progress) return null
  const parts: string[] = []
  if (progress.done > 0 || progress.total !== null) {
    parts.push(
      progress.total === null
        ? `已处理 ${progress.done}`
        : `已处理 ${progress.done}/${progress.total}`
    )
  }
  if (progress.bytesDone !== null && progress.bytesDone > 0) {
    const verb =
      task.kind === TASK_KINDS.cleanupExecute
        ? "已释放"
        : task.kind === TASK_KINDS.fileDelete || progress.stage === "删除中"
          ? "已删除"
          : task.kind === TASK_KINDS.fileCopy ||
              task.kind === TASK_KINDS.fileMove
            ? "已复制到临时副本"
            : task.kind === TASK_KINDS.fileCrossHostTransfer
              ? "已传输"
              : "已写入"
    parts.push(
      progress.bytesTotal === null
        ? `${verb} ${formatBytes(progress.bytesDone)}`
        : `${verb} ${formatBytes(progress.bytesDone)} / ${formatBytes(progress.bytesTotal)}`
    )
  }
  if (parts.length === 0) return progress.stage
  return `${progress.stage}：${parts.join("，")}`
}

/** 只有在总量已知时才给百分比；总量未知显示不确定态，不伪造比例。 */
const progressRatio = (task: TaskRecord): number | null => {
  const progress = task.progress
  if (!progress) return null
  if (progress.total !== null && progress.total > 0) {
    return Math.min(100, (progress.done / progress.total) * 100)
  }
  if (progress.bytesTotal !== null && progress.bytesTotal > 0) {
    return Math.min(
      100,
      ((progress.bytesDone ?? 0) / progress.bytesTotal) * 100
    )
  }
  return null
}

/**
 * 一张任务卡：状态、真实进度数字、已用时间与结果。
 *
 * 进度数字只来自任务上报；没有上报时显示已用时间，并明确它只是等待时长。
 * 结果未知时给出核实入口，不提供盲目重试。
 */
export const TaskCard = ({
  task,
  onVerify,
}: {
  task: TaskRecord
  onVerify?: (task: TaskRecord) => void
}) => {
  const [stopping, setStopping] = useState(false)
  const running = task.status === "running"
  const now = useClockSeconds(running)
  const finishedAt = task.finishedAt ?? now
  const elapsedSeconds = Math.max(0, Math.round(finishedAt - task.startedAt))
  const ratio = progressRatio(task)
  const detail = progressText(task)
  const speedText = task.progress
    ? resolveTaskSpeedText({
        status: task.status,
        stage: task.progress.stage,
        bytesPerSecond: task.progress.bytesPerSecond,
        updatedAtSeconds: task.updatedAt,
        nowSeconds: now,
      })
    : null
  const updatedAt = task.updatedAt

  const handleStop = async () => {
    if (stopping) return
    setStopping(true)
    try {
      const res = await cancelTask(task.id)
      toast.info(res.message)
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      setStopping(false)
    }
  }

  return (
    <div
      data-slot="task-card"
      className="flex flex-col gap-1.5 rounded-md border p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-medium">{taskKindLabel(task.kind)}</span>
          <span className="text-muted-foreground">
            {taskStatusLabel(task.status)}
          </span>
        </div>
        {running ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={stopping}
            onClick={() => void handleStop()}
          >
            <Square className="size-3" />
            {stopping ? "停止中…" : "停止"}
          </Button>
        ) : null}
      </div>
      <div className="truncate text-muted-foreground" title={task.target}>
        {task.target}
      </div>
      {running ? (
        ratio === null ? (
          <Progress value={null} />
        ) : (
          <Progress value={ratio} />
        )
      ) : null}
      <div className="flex flex-wrap gap-x-3 text-muted-foreground">
        {speedText ? (
          <span className="font-medium text-primary tabular-nums">
            {speedText}
          </span>
        ) : null}
        <span>
          {TASK_ELAPSED_PREFIX} {elapsedSeconds} 秒
        </span>
        <span>更新于 {formatTimestamp(updatedAt)}</span>
      </div>
      <TaskResult task={task} />
      {detail ? <div className="break-all">{detail}</div> : null}
      {task.message ? <div className="break-all">{task.message}</div> : null}
      {task.error ? (
        <div className="text-destructive break-all">{task.error}</div>
      ) : null}
      {task.status === "unknown" ? (
        <div className="text-destructive">
          这次操作的结果无法确认，请重新读取目标后再决定是否重试。
          {onVerify ? (
            <button
              type="button"
              className="ml-1 underline"
              onClick={() => onVerify(task)}
            >
              重新核实
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
