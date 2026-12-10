import {
  createDomainApp,
  respondPublicError,
  respondTaskOutcome,
} from "@server/common/hono"
import { resolveExistingDirectory } from "@server/files/service"
import type { TaskRuntime } from "@server/tasks/runtime"
import {
  type FsIndexRebuildResult,
  TASK_REQUEST_ID_HEADER,
} from "@shared/api-contract"
import { fsIndexRoutes } from "@shared/api-contract/routes/fs-index"
import { FsIndexRebuildResultSchema } from "@shared/api-contract/schemas/fs-index"
import { fsIndexRebuildTaskTarget } from "@shared/task-targets"
import { type FsIndexStore, getFsIndexStore } from "./store"
import { FS_INDEX_REBUILD_KIND } from "./task"

export const createFsIndexApp = (
  runtime: TaskRuntime,
  injectedStore?: FsIndexStore
) => {
  const store = injectedStore ?? getFsIndexStore()

  return createDomainApp()
    .openapi(fsIndexRoutes.getStatus, (c) => c.json(store.getStatus(), 200))
    .openapi(fsIndexRoutes.rebuild, async (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      try {
        let targetPath: string | undefined
        if (body.scope === "directory") {
          targetPath = await resolveExistingDirectory(body.path ?? "")
        }

        const outcome = await runtime.runner.submit<FsIndexRebuildResult>({
          kind: FS_INDEX_REBUILD_KIND,
          target: fsIndexRebuildTaskTarget(body.scope, targetPath),
          payload: {
            scope: body.scope,
            ...(targetPath ? { path: targetPath } : {}),
          },
          requestId: headers[TASK_REQUEST_ID_HEADER],
          toCompletedResponse: (result) => {
            const parsed = FsIndexRebuildResultSchema.safeParse(result.result)
            if (!parsed.success) {
              throw new Error("索引重建结果不符合契约，无法作为完成结果返回")
            }
            return { status: 200, body: parsed.data }
          },
        })
        return respondTaskOutcome(c, outcome, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
}
