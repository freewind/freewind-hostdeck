import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@freewind-ui/primitives/alert-dialog"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { Progress } from "@freewind-ui/primitives/progress"
import { Spinner } from "@freewind-ui/primitives/spinner"
import {
  type FileConflictPolicy,
  TASK_KINDS,
  type TaskRecord,
} from "@shared/api-contract"
import { cancelTask, fetchTasks } from "@shared/client-api"
import { describeError, formatBytes } from "@shared/format"
import { LOCAL_HOST_ID } from "@shared/hosts"
import { resolveTaskSpeedText } from "@shared/transfer-speed"
import { useQuery } from "@tanstack/react-query"
import { taskKindLabel } from "@web/features/tasks/labels"
import { ArrowRight, Copy, FolderInput, Square, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"

export type PendingDropRequest = {
  sourceHostId: string
  sourceHostName: string
  destHostId: string
  destHostName: string
  paths: string[]
  destPath: string
  x: number
  y: number
}

/**
 * 拖拽放下后的浮层操作菜单：明确让用户选择「复制到这里」或「移动到这里」。
 */
export const DropActionMenu = ({
  request,
  onSelect,
  onClose,
}: {
  request: PendingDropRequest | null
  onSelect: (mode: "copy" | "move") => void
  onClose: () => void
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!request) return
    const handlePointerDown = (event: MouseEvent) => {
      if (
        menuRef.current &&
        event.target instanceof Node &&
        !menuRef.current.contains(event.target)
      ) {
        onClose()
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }
    window.addEventListener("mousedown", handlePointerDown)
    window.addEventListener("keydown", handleKeyDown)
    return () => {
      window.removeEventListener("mousedown", handlePointerDown)
      window.removeEventListener("keydown", handleKeyDown)
    }
  }, [request, onClose])

  if (!request) return null

  const crossHost = request.sourceHostId !== request.destHostId
  const left =
    typeof window !== "undefined"
      ? Math.min(request.x, window.innerWidth - 260)
      : request.x
  const top =
    typeof window !== "undefined"
      ? Math.min(request.y, window.innerHeight - 180)
      : request.y

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label="拖放操作菜单"
      style={{ left: Math.max(8, left), top: Math.max(8, top) }}
      className="fixed z-50 w-60 rounded-lg border bg-popover p-1.5 text-popover-foreground shadow-lg"
    >
      <div className="border-b px-2 py-1.5 text-[11px] text-muted-foreground">
        <div className="flex items-center gap-1 font-medium text-foreground">
          <span className="truncate">{request.sourceHostName}</span>
          {crossHost ? (
            <>
              <ArrowRight className="size-3 shrink-0 text-muted-foreground" />
              <span className="truncate">{request.destHostName}</span>
            </>
          ) : null}
        </div>
        <div className="mt-0.5 truncate" title={request.destPath}>
          {request.paths.length} 项 → {request.destPath}
        </div>
      </div>

      <div className="mt-1 flex flex-col gap-0.5">
        <button
          type="button"
          role="menuitem"
          onClick={() => onSelect("copy")}
          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent hover:text-accent-foreground"
        >
          <Copy className="size-3.5 text-muted-foreground" />
          <span>复制到这里</span>
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => onSelect("move")}
          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent hover:text-accent-foreground"
        >
          <FolderInput className="size-3.5 text-muted-foreground" />
          <span>移动到这里</span>
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={onClose}
          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-muted-foreground hover:bg-accent hover:text-accent-foreground"
        >
          <X className="size-3.5" />
          <span>取消</span>
        </button>
      </div>
    </div>
  )
}

export type PendingConflictState = {
  mode: "copy" | "move"
  sourceHostId: string
  sourceHostName: string
  destHostId: string
  destHostName: string
  paths: string[]
  destPath: string
  conflictNames: string[]
}

/**
 * 同名冲突询问弹窗：让用户明确选择覆盖、跳过或保留两份（自动重命名）。
 */
export const FileConflictDialog = ({
  state,
  onChoose,
  onCancel,
}: {
  state: PendingConflictState | null
  onChoose: (policy: Exclude<FileConflictPolicy, "fail">) => void
  onCancel: () => void
}) => {
  const verb = state?.mode === "move" ? "移动" : "复制"
  return (
    <AlertDialog
      open={Boolean(state)}
      onOpenChange={(open) => {
        if (!open) onCancel()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            目标目录已存在 {state?.conflictNames.length ?? 0} 个同名条目
          </AlertDialogTitle>
          <AlertDialogDescription>
            {state
              ? `即将从「${state.sourceHostName}」${verb}到「${state.destHostName}」的 ${state.destPath}。请选择同名项的处理方式：`
              : ""}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {state ? (
          <div className="max-h-40 overflow-auto rounded-md border bg-muted/40 p-2 font-mono text-xs">
            {state.conflictNames.map((name) => (
              <div key={name} className="truncate py-0.5">
                {name}
              </div>
            ))}
          </div>
        ) : null}

        <AlertDialogFooter className="flex-wrap gap-2 sm:justify-end">
          <AlertDialogCancel onClick={onCancel}>取消</AlertDialogCancel>
          <Button
            type="button"
            variant="outline"
            onClick={() => onChoose("skip")}
          >
            跳过已存在（续传）
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => onChoose("rename")}
          >
            保留两份
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={() => onChoose("overwrite")}
          >
            覆盖同名项
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

const FILE_TRANSFER_TASK_KINDS = [
  TASK_KINDS.fileCrossHostTransfer,
  TASK_KINDS.fileCopy,
  TASK_KINDS.fileMove,
].join(",")

const calcRatio = (task: TaskRecord): number | null => {
  const p = task.progress
  if (!p) return null
  if (p.bytesTotal !== null && p.bytesTotal > 0) {
    return Math.min(100, ((p.bytesDone ?? 0) / p.bytesTotal) * 100)
  }
  if (p.total !== null && p.total > 0) {
    return Math.min(100, (p.done / p.total) * 100)
  }
  return null
}

/**
 * 文件页内联后台传输进度条：展示主控端正在进行的跨主机/本地传输任务，支持一键停止。
 */
export const FileTransferTasksBar = ({
  onTaskSettled,
}: {
  onTaskSettled: () => void
}) => {
  const [stoppingIds, setStoppingIds] = useState<Set<string>>(new Set())
  const seenRunningRef = useRef<Set<string>>(new Set())

  const query = useQuery({
    queryKey: ["files", "local-transfer-tasks"],
    queryFn: () =>
      fetchTasks(
        {
          status: "active",
          kinds: FILE_TRANSFER_TASK_KINDS,
          pageSize: 10,
        },
        { hostId: LOCAL_HOST_ID }
      ),
    refetchInterval: (q) => {
      const count = q.state.data?.tasks.length ?? 0
      return count > 0 ? 1000 : 4000
    },
    retry: false,
  })

  const runningTasks = query.data?.tasks ?? []

  useEffect(() => {
    const currentIds = new Set(runningTasks.map((t) => t.id))
    let settledAny = false
    for (const prevId of seenRunningRef.current) {
      if (!currentIds.has(prevId)) {
        settledAny = true
      }
    }
    seenRunningRef.current = currentIds
    if (settledAny) {
      onTaskSettled()
    }
  }, [runningTasks, onTaskSettled])

  if (runningTasks.length === 0) return null

  const handleStop = async (taskId: string) => {
    setStoppingIds((prev) => new Set(prev).add(taskId))
    try {
      const res = await cancelTask(taskId, { hostId: LOCAL_HOST_ID })
      toast.info(res.message)
      void query.refetch()
    } catch (error) {
      toast.error(describeError(error))
    } finally {
      setStoppingIds((prev) => {
        const next = new Set(prev)
        next.delete(taskId)
        return next
      })
    }
  }

  return (
    <div className="flex shrink-0 flex-col gap-1.5 border-b bg-primary/5 px-3 py-2">
      {runningTasks.map((task) => {
        const p = task.progress
        const ratio = calcRatio(task)
        const isStopping = stoppingIds.has(task.id)
        const speedText = p
          ? resolveTaskSpeedText({
              status: task.status,
              stage: p.stage,
              bytesPerSecond: p.bytesPerSecond,
              updatedAtSeconds: task.updatedAt,
            })
          : null
        return (
          <div
            key={task.id}
            className="flex flex-col gap-1 rounded-md border bg-background/90 px-2.5 py-2 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <Spinner
                  decorative
                  className="size-3.5 shrink-0 text-primary"
                />
                <span className="font-medium">{taskKindLabel(task.kind)}</span>
                {p?.stage ? (
                  <Badge variant="secondary" className="text-[10px]">
                    {p.stage}
                  </Badge>
                ) : null}
                {p ? (
                  <span className="text-muted-foreground tabular-nums">
                    {p.total !== null
                      ? `${p.done}/${p.total} 文件`
                      : `${p.done} 项`}
                    {p.bytesDone !== null && p.bytesDone > 0
                      ? p.bytesTotal !== null && p.bytesTotal > 0
                        ? ` · ${formatBytes(p.bytesDone)} / ${formatBytes(p.bytesTotal)}`
                        : ` · ${formatBytes(p.bytesDone)}`
                      : ""}
                  </span>
                ) : null}
                {speedText ? (
                  <span className="shrink-0 font-medium text-primary tabular-nums">
                    {speedText}
                  </span>
                ) : null}
              </div>

              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isStopping}
                onClick={() => void handleStop(task.id)}
              >
                <Square className="size-3" />
                {isStopping ? "停止中…" : "停止"}
              </Button>
            </div>

            <Progress value={ratio} className="h-1.5" />

            <div
              className="truncate font-mono text-[11px] text-muted-foreground"
              title={p?.currentTarget ?? task.target}
            >
              {p?.currentTarget ?? task.target}
            </div>
          </div>
        )
      })}
    </div>
  )
}
