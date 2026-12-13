import {
  type FsIndexRebuildResult,
  TASK_KINDS,
  type TaskRecord,
} from "@shared/api-contract"
import { FsIndexRebuildResultSchema } from "@shared/api-contract/schemas/fs-index"
import { rebuildFsIndex } from "@shared/client-api"
import { fsIndexRebuildTaskTarget } from "@shared/task-targets"
import { useQueryClient } from "@tanstack/react-query"
import { ActionButton } from "@web/components/custom/ActionButton"
import {
  markTaskNotified,
  registerTaskCompletion,
} from "@web/features/tasks/completion"
import { useTaskAction } from "@web/hooks/use-task-action"
import { RefreshCw } from "lucide-react"
import { useEffect } from "react"
import { toast } from "sonner"
import { fsIndexKeys } from "./queries"

const notifyRequiresFullScan = (reason: string | null) => {
  const detail = reason?.trim() || "当前索引无法执行增量更新"
  toast.error("增量更新失败，需要手动全量重建", {
    description: `${detail}（常见原因：索引由旧版本建立、扫描配置已变更，或当前索引缺少增量基线）。请前往「文件索引」页手动全量重建。`,
    duration: 8000,
  })
}

const formatIncrementalProgress = (task: TaskRecord | null): string => {
  const progress = task?.progress
  if (!progress) return "更新中…"
  if (progress.total !== null && progress.total > 0) {
    const percent = Math.min(
      100,
      Math.round((progress.done / progress.total) * 100)
    )
    return `${progress.stage} ${percent}%`
  }
  if (progress.done > 0) {
    return `${progress.stage} ${progress.done.toLocaleString()}`
  }
  return `${progress.stage}…`
}

/** 顶栏「更新索引」按钮：仅触发增量更新，失败或需全量时只提醒用户，不自动全量扫描。 */
export const HeaderIndexUpdateButton = () => {
  const queryClient = useQueryClient()

  useEffect(
    () =>
      registerTaskCompletion(TASK_KINDS.fsIndexRebuild, (task) => {
        if (task.status !== "done") return
        const parsed = FsIndexRebuildResultSchema.safeParse(task.result)
        if (parsed.success && parsed.data.mode === "requires_full_scan") {
          if (markTaskNotified(task.id)) {
            notifyRequiresFullScan(parsed.data.fallbackReason)
          }
          return
        }
        void queryClient.invalidateQueries({ queryKey: fsIndexKeys.all })
        void queryClient.invalidateQueries({ queryKey: ["finder"] })
        void queryClient.invalidateQueries({ queryKey: ["disk-growth"] })
      }),
    [queryClient]
  )

  const action = useTaskAction<FsIndexRebuildResult, undefined>({
    kind: TASK_KINDS.fsIndexRebuild,
    target: fsIndexRebuildTaskTarget("incremental"),
    run: (requestId) => rebuildFsIndex(requestId, { scope: "incremental" }),
    onCompleted: (result) => {
      if (result.mode === "requires_full_scan") {
        notifyRequiresFullScan(result.fallbackReason)
        return
      }
      void queryClient.invalidateQueries({ queryKey: fsIndexKeys.all })
      void queryClient.invalidateQueries({ queryKey: ["finder"] })
      void queryClient.invalidateQueries({ queryKey: ["disk-growth"] })
      toast.success(
        `增量更新完成（${result.dirCount.toLocaleString()} 目录 / ${result.fileCount.toLocaleString()} 文件，耗时 ${result.elapsedMs} ms）`
      )
    },
  })

  const progressLabel = formatIncrementalProgress(action.task)
  const targetDetail = action.task?.progress?.currentTarget

  return (
    <ActionButton
      variant="outline"
      size="sm"
      className="shrink-0"
      busy={action.busy}
      busyLabel={progressLabel}
      aria-label="更新索引"
      title={
        action.busy
          ? targetDetail
            ? `${progressLabel}：${targetDetail}`
            : progressLabel
          : "增量更新全盘文件索引"
      }
      onClick={() => void action.run(undefined)}
    >
      <RefreshCw aria-hidden="true" />
      更新索引
    </ActionButton>
  )
}
