import {
  createDomainApp,
  respondPublicError,
  respondTaskOutcome,
} from "@server/common/hono"
import type { TaskRuntime } from "@server/tasks/runtime"
import {
  type ActionResponse,
  TASK_REQUEST_ID_HEADER,
} from "@shared/api-contract"
import { diskGrowthRoutes } from "@shared/api-contract/routes/disk-growth"
import { ActionResponseSchema } from "@shared/api-contract/schemas/common"
import { DiskSnapshotDeleteResultSchema } from "@shared/api-contract/schemas/tasks"
import { fileMutationLockTarget } from "@shared/task-targets"
import { diskGrowthStore, submitScanTask } from "../service"
import { getDiskGrowthSettingsStore } from "../settings"
import {
  DISCARD_KIND,
  entryTaskTarget,
  REVEAL_KIND,
  revealEntryTarget,
  TRASH_KIND,
} from "../task"

/** 扫描要提交任务，因此需要由运行时注入；其余读接口只用共享 store。 */
export const createDiskGrowthApp = (runtime: TaskRuntime) =>
  createDomainApp()
    .openapi(diskGrowthRoutes.getSettings, (c) =>
      c.json(getDiskGrowthSettingsStore().getSettings(), 200)
    )
    .openapi(diskGrowthRoutes.updateSettings, (c) => {
      const body = c.req.valid("json")
      return c.json(getDiskGrowthSettingsStore().updateSettings(body), 200)
    })
    .openapi(diskGrowthRoutes.listScans, (c) =>
      c.json({ snapshots: diskGrowthStore().listSnapshots() }, 200)
    )
    .openapi(diskGrowthRoutes.listEntries, async (c) => {
      const query = c.req.valid("query")
      const store = diskGrowthStore()
      const baselineScanId =
        query.baselineScanId ?? store.previousScanId(query.scanId)
      const keyword = query.keyword?.trim()
      const current = keyword
        ? null
        : store.getEntry({
            scanId: query.scanId,
            previousScanId: baselineScanId,
            path: query.path,
          })
      const entries = await store.listEntries({
        scanId: query.scanId,
        baselineScanId,
        parent: query.path,
        keyword,
      })
      return c.json({ current, entries }, 200)
    })
    .openapi(diskGrowthRoutes.subtree, async (c) => {
      const query = c.req.valid("query")
      const store = diskGrowthStore()
      const baselineScanId =
        query.baselineScanId ?? store.previousScanId(query.scanId)
      const target = query.path === "" ? "/" : query.path
      return c.json(
        {
          root: await store.subtree({
            scanId: query.scanId,
            baselineScanId,
            path: target,
            depth: query.depth,
          }),
        },
        200
      )
    })
    .openapi(diskGrowthRoutes.startScan, async (c) => {
      const headers = c.req.valid("header")
      try {
        const outcome = await submitScanTask(
          runtime.runner,
          headers[TASK_REQUEST_ID_HEADER]
        )
        return respondTaskOutcome(c, outcome, 201)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(diskGrowthRoutes.revealEntry, async (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      try {
        const outcome = await runtime.runner.submit<ActionResponse>({
          kind: REVEAL_KIND,
          target: revealEntryTarget(body.path),
          payload: { path: body.path },
          requestId: headers[TASK_REQUEST_ID_HEADER],
          toCompletedResponse: (result) => {
            const parsed = ActionResponseSchema.safeParse(result.result)
            if (!parsed.success) throw new Error("结果不符合契约")
            return { status: 200, body: parsed.data }
          },
        })
        return respondTaskOutcome(c, outcome, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(diskGrowthRoutes.deleteScans, async (c) => {
      const headers = c.req.valid("header")
      const query = c.req.valid("query")
      const scanIds = query.scanIds
        .split(",")
        .map((value) => Number(value.trim()))
        .filter((value) => Number.isInteger(value) && value > 0)
      if (scanIds.length === 0) {
        return c.json({ message: "没有指定要删除的快照" }, 400)
      }
      try {
        const outcome = await runtime.runner.submit<{ removed: number }>({
          kind: DISCARD_KIND,
          target: "disk-growth:snapshots",
          payload: { scanIds },
          requestId: headers[TASK_REQUEST_ID_HEADER],
          toCompletedResponse: (result) => {
            const parsed = DiskSnapshotDeleteResultSchema.safeParse(
              result.result
            )
            if (!parsed.success) {
              throw new Error("删除快照结果不符合契约，无法作为完成结果返回")
            }
            return { status: 200, body: parsed.data }
          },
        })
        return respondTaskOutcome(c, outcome, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(diskGrowthRoutes.trashEntry, async (c) => {
      const headers = c.req.valid("header")
      const query = c.req.valid("query")
      try {
        const outcome = await runtime.runner.submit<ActionResponse>({
          kind: TRASH_KIND,
          target: entryTaskTarget([query.path]),
          lockTarget: fileMutationLockTarget(),
          payload: { path: query.path },
          requestId: headers[TASK_REQUEST_ID_HEADER],
          toCompletedResponse: (result) => {
            const parsed = ActionResponseSchema.safeParse(result.result)
            if (!parsed.success) throw new Error("结果不符合契约")
            return { status: 200, body: parsed.data }
          },
        })
        return respondTaskOutcome(c, outcome, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
