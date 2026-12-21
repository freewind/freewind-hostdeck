import {
  createDomainApp,
  respondCommonError,
  respondPublicError,
} from "@server/common/hono"
import { PublicOperationError } from "@server/common/public-error"
import { schedulesRoutes } from "@shared/api-contract/routes/schedules"
import {
  computeNextRuns,
  describeScheduleZh,
  parseCronExpression,
} from "@shared/schedule"
import { runShellCommand, ScheduleRunner } from "./runner"
import { ScheduleScheduler } from "./scheduler"
import {
  getScheduleStore,
  type ScheduleStore,
  ScheduleValidationError,
} from "./store"
import { listSystemSchedules, writeSystemCrontab } from "./system"

export type SchedulesRuntime = {
  store: ScheduleStore
  runner: ScheduleRunner
  scheduler: ScheduleScheduler
}

export const createSchedulesRuntime = (
  store: ScheduleStore = getScheduleStore()
): SchedulesRuntime => {
  const runner = new ScheduleRunner(store)
  const scheduler = new ScheduleScheduler(store, runner)
  return { store, runner, scheduler }
}

const mapValidationError = (error: unknown): unknown =>
  error instanceof ScheduleValidationError
    ? new PublicOperationError(400, error.message)
    : error

export const createSchedulesApp = (
  runtime: SchedulesRuntime = createSchedulesRuntime()
) =>
  createDomainApp()
    .openapi(schedulesRoutes.listSchedules, (c) => {
      try {
        return c.json(
          {
            jobs: runtime.store.listJobs(),
            schedulerActive: runtime.scheduler.isRunning(),
            now: Date.now(),
          },
          200
        )
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(schedulesRoutes.createSchedule, (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(runtime.store.createJob(body), 201)
      } catch (error) {
        return respondPublicError(c, mapValidationError(error))
      }
    })
    .openapi(schedulesRoutes.previewSchedule, (c) => {
      const body = c.req.valid("json")
      if (body.triggerType === "cron") {
        const expr = body.cronExpr ?? ""
        const parsed = parseCronExpression(expr)
        if (!parsed.ok) {
          return c.json(
            {
              valid: false,
              description: "",
              error: parsed.error,
              nextRuns: [],
            },
            200
          )
        }
        return c.json(
          {
            valid: true,
            description: describeScheduleZh({
              triggerType: "cron",
              cronExpr: parsed.cron.raw,
            }),
            error: null,
            nextRuns: computeNextRuns(
              { triggerType: "cron", cronExpr: parsed.cron.raw },
              body.count
            ),
          },
          200
        )
      }
      const intervalSeconds = body.intervalSeconds ?? null
      if (
        intervalSeconds === null ||
        !Number.isInteger(intervalSeconds) ||
        intervalSeconds < 10
      ) {
        return c.json(
          {
            valid: false,
            description: "",
            error: "固定间隔秒数必须是不小于 10 的整数",
            nextRuns: [],
          },
          200
        )
      }
      return c.json(
        {
          valid: true,
          description: describeScheduleZh({
            triggerType: "interval",
            intervalSeconds,
          }),
          error: null,
          nextRuns: computeNextRuns(
            { triggerType: "interval", intervalSeconds },
            body.count
          ),
        },
        200
      )
    })
    .openapi(schedulesRoutes.listRecentScheduleRuns, (c) => {
      const query = c.req.valid("query")
      try {
        return c.json({ runs: runtime.store.listRecentRuns(query.limit) }, 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(schedulesRoutes.getScheduleRunDetail, (c) => {
      const { runId } = c.req.valid("param")
      try {
        const detail = runtime.store.getRunDetail(runId)
        if (!detail) {
          return c.json({ message: `找不到运行记录：${runId}` }, 404)
        }
        return c.json(detail, 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(schedulesRoutes.listSystemSchedules, async (c) => {
      try {
        return c.json(await listSystemSchedules(), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(schedulesRoutes.updateSystemCrontab, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await writeSystemCrontab(body.raw), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(schedulesRoutes.runSystemCrontabCommand, async (c) => {
      const body = c.req.valid("json")
      try {
        const result = await runShellCommand({
          command: body.command,
          timeoutSeconds: body.timeoutSeconds,
        })
        return c.json(
          {
            command: body.command,
            exitCode: result.exitCode,
            timedOut: result.timedOut,
            durationMs: result.durationMs,
            stdout: result.stdout,
            stderr:
              result.errorMessage && !result.stderr
                ? result.errorMessage
                : result.stderr,
            truncated: result.truncated,
          },
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(schedulesRoutes.getSchedule, (c) => {
      const { id } = c.req.valid("param")
      try {
        const job = runtime.store.getJob(id)
        if (!job) {
          return c.json({ message: `找不到定时任务：${id}` }, 404)
        }
        return c.json(job, 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(schedulesRoutes.updateSchedule, (c) => {
      const { id } = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        const updated = runtime.store.updateJob(id, body)
        if (!updated) {
          return c.json({ message: `找不到定时任务：${id}` }, 404)
        }
        return c.json(updated, 200)
      } catch (error) {
        return respondPublicError(c, mapValidationError(error))
      }
    })
    .openapi(schedulesRoutes.deleteSchedule, (c) => {
      const { id } = c.req.valid("param")
      try {
        const deleted = runtime.store.deleteJob(id)
        if (!deleted) {
          return c.json({ message: `找不到定时任务：${id}` }, 404)
        }
        return c.body(null, 204)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(schedulesRoutes.runScheduleNow, (c) => {
      const { id } = c.req.valid("param")
      try {
        const job = runtime.store.getJob(id)
        if (!job) {
          return c.json({ message: `找不到定时任务：${id}` }, 404)
        }
        const run = runtime.runner.triggerJob(job, "manual")
        return c.json({ run }, 202)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(schedulesRoutes.listScheduleRuns, (c) => {
      const { id } = c.req.valid("param")
      const query = c.req.valid("query")
      try {
        const job = runtime.store.getJob(id)
        if (!job) {
          return c.json({ message: `找不到定时任务：${id}` }, 404)
        }
        return c.json(
          { runs: runtime.store.listRunsForJob(id, query.limit) },
          200
        )
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
