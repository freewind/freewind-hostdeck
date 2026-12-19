import {
  type ActionResponse,
  type PiDaemonServiceAction,
  TASK_KINDS,
} from "@shared/api-contract"
import { controlPiDaemonService } from "@shared/client-api"
import { describeError } from "@shared/format"
import { serviceTaskTarget } from "@shared/task-targets"
import { useQueryClient } from "@tanstack/react-query"
import {
  invalidatePiDaemonAll,
  usePiDaemonProcessesQuery,
  usePiDaemonStatusQuery,
} from "@web/features/pi-daemon/queries"
import { registerTaskCompletion } from "@web/features/tasks/completion"
import { useTaskAction } from "@web/hooks/use-task-action"
import { useCallback, useEffect } from "react"
import { toast } from "sonner"

export type PiDaemonServiceActionName = PiDaemonServiceAction["action"]

/** Pi Daemon 页的数据与动作入口：远程状态由 TanStack Query 管理，服务控制走任务动作。 */
export const usePiDaemon = () => {
  const queryClient = useQueryClient()
  const statusQuery = usePiDaemonStatusQuery()
  const status = statusQuery.data ?? null
  const reachable = status?.reachable === true
  const processesQuery = usePiDaemonProcessesQuery(reachable)

  const refresh = useCallback(() => {
    invalidatePiDaemonAll(queryClient)
  }, [queryClient])

  useEffect(
    () =>
      registerTaskCompletion(TASK_KINDS.piDaemonServiceAction, async (task) => {
        if (task.status === "done") invalidatePiDaemonAll(queryClient)
      }),
    [queryClient]
  )

  const serviceAction = useTaskAction<
    ActionResponse,
    PiDaemonServiceActionName
  >({
    kind: TASK_KINDS.piDaemonServiceAction,
    target: serviceTaskTarget("user", statusQuery.data?.service.label ?? ""),
    run: (requestId, action) => controlPiDaemonService(requestId, { action }),
    onCompleted: (result) => {
      invalidatePiDaemonAll(queryClient)
      toast.success(result.message)
    },
  })

  const controlService = (
    action: PiDaemonServiceActionName
  ): Promise<boolean> => {
    if (!status) return Promise.resolve(false)
    return serviceAction.run(action)
  }

  return {
    status,
    processes: processesQuery.data?.processes ?? [],
    statusLoading: statusQuery.isLoading,
    processesLoading: reachable && processesQuery.isLoading,
    statusError: statusQuery.isError ? describeError(statusQuery.error) : null,
    processesError: processesQuery.isError
      ? describeError(processesQuery.error)
      : null,
    refreshing: statusQuery.isFetching || processesQuery.isFetching,
    updatedAt: statusQuery.dataUpdatedAt,
    refreshIntervalMs: reachable ? 10_000 : 5_000,
    refresh,
    serviceBusy: serviceAction.busy,
    controlService,
  }
}

export type PiDaemonModel = ReturnType<typeof usePiDaemon>
