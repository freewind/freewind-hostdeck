import {
  collectListeningPorts,
  collectMachineOverview,
  collectTopProcesses,
} from "@server/common/collect"
import { createDomainApp } from "@server/common/hono"
import { logduck } from "@server/common/logduck/client"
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
        const overview = await logduck.span(
          "dashboard.overview",
          300,
          async (ctx) => {
            ctx.count("ps_calls", 1)
            return collectMachineOverview()
          },
          // 3 秒轮询：预算内不打 info，只在超出或出错时提醒。
          { onlyWhenSlow: true }
        )
        return c.json(
          {
            ...overview,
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
        const processes = await logduck.span(
          "dashboard.processes",
          300,
          async (ctx) => {
            const list = await collectTopProcesses(query.limit)
            ctx.count("items", list.length)
            return list
          },
          { onlyWhenSlow: true }
        )
        return c.json({ processes }, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(dashboardRoutes.listListeningPorts, async (c) => {
      try {
        const ports = await logduck.span(
          "dashboard.ports",
          300,
          async (ctx) => {
            const list = await collectListeningPorts()
            ctx.count("items", list.length)
            return list
          },
          { onlyWhenSlow: true }
        )
        return c.json({ ports }, 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
