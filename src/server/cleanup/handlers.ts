import os from "node:os"
import { revealInFinder } from "@server/common/file-actions"
import {
  createDomainApp,
  respondPublicError,
  respondTaskOutcome,
} from "@server/common/hono"
import { PublicOperationError } from "@server/common/public-error"
import type { FreewindFsIndexClient } from "@server/fs-index/client"
import type { TaskRuntime } from "@server/tasks/runtime"
import {
  type CleanupExecuteResult,
  TASK_REQUEST_ID_HEADER,
} from "@shared/api-contract"
import { cleanupRoutes } from "@shared/api-contract/routes/cleanup"
import { CleanupExecuteResultSchema } from "@shared/api-contract/schemas/cleanup"
import { cleanupTaskTarget } from "@shared/task-targets"
import { isAllowedCleanupTarget } from "./rules"
import { measureCleanupSizes, scanCleanup } from "./service"
import { CLEANUP_EXECUTE_KIND } from "./task"

export const createCleanupApp = (
  runtime: TaskRuntime,
  injectedFsIndex?: FreewindFsIndexClient
) =>
  createDomainApp()
    .openapi(cleanupRoutes.scan, async (c) => {
      const query = c.req.valid("query")
      try {
        const result = await scanCleanup({
          mode: query.mode,
          fsIndex: injectedFsIndex,
        })
        return c.json(result, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(cleanupRoutes.sizes, async (c) => {
      const body = c.req.valid("json")
      try {
        const entries = await measureCleanupSizes(body.paths, {
          force: body.force,
        })
        return c.json({ entries }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(cleanupRoutes.execute, async (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      try {
        const outcome = await runtime.runner.submit<CleanupExecuteResult>({
          kind: CLEANUP_EXECUTE_KIND,
          target: cleanupTaskTarget(),
          payload: {
            paths: body.paths,
            mode: body.mode,
          },
          requestId: headers[TASK_REQUEST_ID_HEADER],
          toCompletedResponse: (result) => {
            const parsed = CleanupExecuteResultSchema.safeParse(result.result)
            if (!parsed.success) {
              throw new Error("清理结果不符合契约，无法作为完成结果返回")
            }
            return { status: 200, body: parsed.data }
          },
        })
        return respondTaskOutcome(c, outcome, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(cleanupRoutes.reveal, async (c) => {
      const body = c.req.valid("json")
      try {
        const check = isAllowedCleanupTarget(body.path, os.homedir())
        if (!check.allowed) {
          throw new PublicOperationError(403, check.reason)
        }
        const message = await revealInFinder(check.normalized)
        return c.json({ message }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
