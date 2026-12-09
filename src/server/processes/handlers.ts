import os from "node:os"
import { collectMachineOverview } from "@server/common/collect"
import { createDomainApp } from "@server/common/hono"
import { killProcesses } from "@server/common/kill"
import { processesRoutes } from "@shared/api-contract/routes/processes"
import { describeError } from "@shared/format"
import { collectProcesses } from "./collect"

export const createProcessesApp = () =>
  createDomainApp()
    .openapi(processesRoutes.listProcesses, async (c) => {
      try {
        const [processes, overview] = await Promise.all([
          collectProcesses(),
          collectMachineOverview(),
        ])
        return c.json(
          { processes, overview, currentUser: os.userInfo().username },
          200
        )
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(processesRoutes.killProcesses, async (c) => {
      const body = c.req.valid("json")
      return c.json(killProcesses(body.pids, body.force ?? false), 200)
    })
