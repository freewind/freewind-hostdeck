import { TASK_KINDS, type TaskProgress } from "@shared/api-contract"
import { CleanupExecuteBodySchema } from "@shared/api-contract/schemas/cleanup"
import { executeCleanup } from "./service"

export const CLEANUP_EXECUTE_KIND = TASK_KINDS.cleanupExecute

export const CleanupExecutePayloadSchema = CleanupExecuteBodySchema

export const runCleanupExecuteTask = async (options: {
  payload: unknown
  report: (progress: TaskProgress) => void
}) => {
  const parsed = CleanupExecutePayloadSchema.safeParse(options.payload)
  if (!parsed.success) {
    throw new Error("清理任务载荷非法")
  }
  return executeCleanup({
    paths: parsed.data.paths,
    mode: parsed.data.mode,
    report: options.report,
  })
}
