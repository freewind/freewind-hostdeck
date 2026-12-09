import {
  collectListeningPorts,
  collectMachineOverview,
  collectTopProcesses,
} from "@server/common/collect"
import { createDomainApp } from "@server/common/hono"
import { dashboardRoutes } from "@shared/api-contract/routes/dashboard"
import { describeError } from "@shared/format"

/**
 * 概览页自动刷新的秒数。
 *
 * 只有这一处定义：随 dashboardOverview 响应返回，前端轮询与页面文案都读它，
 * 不在前端另写一份。
 */
export const OVERVIEW_REFRESH_INTERVAL_SECONDS = 3

export const createDashboardApp = () =>
  createDomainApp()
    .openapi(dashboardRoutes.dashboardOverview, async (c) => {
      try {
        return c.json(
          {
            ...(await collectMachineOverview()),
            refreshIntervalSeconds: OVERVIEW_REFRESH_INTERVAL_SECONDS,
          },
          200
        )
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(dashboardRoutes.listTopProcesses, async (c) => {
      try {
        const query = c.req.valid("query")
        return c.json(
          { processes: await collectTopProcesses(query.limit) },
          200
        )
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(dashboardRoutes.listListeningPorts, async (c) => {
      try {
        return c.json({ ports: await collectListeningPorts() }, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
