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
    .openapi(fsIndexRoutes.getDetails, (c) => c.json(store.getDetails(), 200))
    .openapi(fsIndexRoutes.incrementalCheck, async (c) =>
      c.json(await store.checkIncremental(), 200)
    )
    .openapi(fsIndexRoutes.browse, async (c) => {
      const query = c.req.valid("query")
      try {
        return c.json(await store.browse(query), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(fsIndexRoutes.getSettings, (c) => c.json(store.getSettings(), 200))
    .openapi(fsIndexRoutes.updateSettings, (c) => {
      const body = c.req.valid("json")
      return c.json(store.updateSettings(body), 200)
    })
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
    .openapi(fsIndexRoutes.refresh, (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(store.refreshPaths(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(fsIndexRoutes.delete, (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(store.deleteEntry(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(fsIndexRoutes.search, (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(store.httpSearch(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(fsIndexRoutes.merge, (c) => {
      try {
        return c.json(store.mergeIntoBase(), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
}
