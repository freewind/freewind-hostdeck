import {
  type AppEnv,
  createDomainApp,
  respondCommonError,
  respondTaskOutcome,
} from "@server/common/hono"
import { killProcesses } from "@server/common/kill"
import type { TaskRuntime } from "@server/tasks/runtime"
import { TASK_REQUEST_ID_HEADER } from "@shared/api-contract"
import { trafficRoutes } from "@shared/api-contract/routes/traffic"
import {
  SnapshotMutationResultSchema,
  SnapshotSaveResultSchema,
} from "@shared/api-contract/schemas/traffic"
import type { Context } from "hono"
import type { z } from "zod"
import {
  getTrafficStatus,
  groupsForSnapshots,
  listSnapshots,
  realtimeGroups,
} from "./service"
import {
  TRAFFIC_DELETE_KIND,
  TRAFFIC_MERGE_KIND,
  TRAFFIC_SAVE_KIND,
  trafficTaskTarget,
} from "./task"

const submitSnapshotTask = async <TBody, TStatus extends 200 | 201>(
  c: Context<AppEnv>,
  runtime: TaskRuntime,
  options: {
    kind: string
    payload: unknown
    requestId: string
    schema: z.ZodType<TBody>
    completedStatus: TStatus
  }
) => {
  try {
    const outcome = await runtime.runner.submit<TBody>({
      kind: options.kind,
      target: trafficTaskTarget(),
      payload: options.payload,
      requestId: options.requestId,
      toCompletedResponse: (result) => {
        const parsed = options.schema.safeParse(result.result)
        if (!parsed.success) {
          throw new Error("快照操作结果不符合契约，无法作为完成结果返回")
        }
        return { status: options.completedStatus, body: parsed.data }
      },
    })
    return respondTaskOutcome(c, outcome, options.completedStatus)
  } catch (error) {
    return respondCommonError(c, error)
  }
}

export const createTrafficApp = (runtime: TaskRuntime) =>
  createDomainApp()
    .openapi(trafficRoutes.getTrafficStatus, (c) =>
      c.json(getTrafficStatus(), 200)
    )
    .openapi(trafficRoutes.listTrafficSnapshots, async (c) => {
      try {
        return c.json({ snapshots: await listSnapshots() }, 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(trafficRoutes.listTrafficGroups, async (c) => {
      const query = c.req.valid("query")
      try {
        const result =
          query.realtime === "1"
            ? await realtimeGroups()
            : await groupsForSnapshots(query.ids ?? [])
        return c.json(result, 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(trafficRoutes.createTrafficSnapshot, async (c) => {
      const headers = c.req.valid("header")
      return submitSnapshotTask(c, runtime, {
        kind: TRAFFIC_SAVE_KIND,
        payload: { savedBy: "manual" },
        requestId: headers[TASK_REQUEST_ID_HEADER],
        schema: SnapshotSaveResultSchema,
        completedStatus: 201,
      })
    })
    .openapi(trafficRoutes.mergeTrafficSnapshots, async (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      return submitSnapshotTask(c, runtime, {
        kind: TRAFFIC_MERGE_KIND,
        payload: { ids: body.ids },
        requestId: headers[TASK_REQUEST_ID_HEADER],
        schema: SnapshotMutationResultSchema,
        completedStatus: 200,
      })
    })
    .openapi(trafficRoutes.deleteTrafficSnapshots, async (c) => {
      const headers = c.req.valid("header")
      const query = c.req.valid("query")
      return submitSnapshotTask(c, runtime, {
        kind: TRAFFIC_DELETE_KIND,
        payload: { ids: query.ids },
        requestId: headers[TASK_REQUEST_ID_HEADER],
        schema: SnapshotMutationResultSchema,
        completedStatus: 200,
      })
    })
    .openapi(trafficRoutes.killTrafficProcesses, (c) => {
      const body = c.req.valid("json")
      return c.json(killProcesses(body.pids, body.force ?? false), 200)
    })
