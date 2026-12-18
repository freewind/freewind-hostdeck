import {
  createDomainApp,
  respondCommonError,
  respondTaskOutcome,
} from "@server/common/hono"
import type { TaskRuntime } from "@server/tasks/runtime"
import {
  type ActionResponse,
  TASK_REQUEST_ID_HEADER,
} from "@shared/api-contract"
import { piDaemonRoutes } from "@shared/api-contract/routes/pi-daemon"
import { ActionResponseSchema } from "@shared/api-contract/schemas/common"
import { describeError } from "@shared/format"
import {
  createPiDaemonClient,
  type PiDaemonClient,
  type PiDaemonTarget,
} from "./client"
import { readPiDaemonServiceState } from "./service"
import { PI_DAEMON_SERVICE_KIND, piDaemonServiceTaskTarget } from "./task"

export type PiDaemonAppDeps = {
  /** 仅测试使用：替换 pi-daemon HTTP 客户端。 */
  client?: PiDaemonClient
  /** 仅测试使用：替换 launchd 状态读取。 */
  readServiceState?: typeof readPiDaemonServiceState
}

export const createPiDaemonApp = (
  runtime: TaskRuntime,
  deps: PiDaemonAppDeps = {}
) => {
  const client = deps.client ?? createPiDaemonClient()
  const readServiceState = deps.readServiceState ?? readPiDaemonServiceState

  return createDomainApp()
    .openapi(piDaemonRoutes.getPiDaemonStatus, async (c) => {
      try {
        const service = await readServiceState()
        let target: PiDaemonTarget
        try {
          target = client.getTarget()
        } catch (error) {
          // 地址配置非法也属于状态的一部分：仍返回服务状态与明确原因。
          return c.json(
            {
              baseUrl: client.configuredUrl(),
              port: 0,
              reachable: false,
              error: describeError(error),
              health: null,
              service,
            },
            200
          )
        }
        const probe = await client.health(target)
        return c.json(
          {
            baseUrl: target.baseUrl,
            port: target.port,
            reachable: probe.health !== null,
            error: probe.error,
            health: probe.health,
            service,
          },
          200
        )
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(piDaemonRoutes.listPiDaemonProcesses, async (c) => {
      try {
        return c.json(await client.listProcesses(), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(piDaemonRoutes.getPiDaemonProcess, async (c) => {
      const { id } = c.req.valid("param")
      try {
        return c.json(await client.getProcess(id), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(piDaemonRoutes.rpcPiDaemonProcess, async (c) => {
      const { id } = c.req.valid("param")
      const { method } = c.req.valid("json")
      try {
        return c.json(await client.rpc(id, method), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(piDaemonRoutes.abortPiDaemonProcess, async (c) => {
      const { id } = c.req.valid("param")
      try {
        return c.json({ message: await client.abortProcess(id) }, 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(piDaemonRoutes.stopPiDaemonProcess, async (c) => {
      const { id } = c.req.valid("param")
      try {
        return c.json({ message: await client.stopProcess(id) }, 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(piDaemonRoutes.controlPiDaemonService, async (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      try {
        const outcome = await runtime.runner.submit<ActionResponse>({
          kind: PI_DAEMON_SERVICE_KIND,
          target: piDaemonServiceTaskTarget(),
          lockTarget: piDaemonServiceTaskTarget(),
          payload: body,
          requestId: headers[TASK_REQUEST_ID_HEADER],
          toCompletedResponse: (result) => {
            const parsed = ActionResponseSchema.safeParse(result.result)
            if (!parsed.success) {
              throw new Error("pi-daemon 服务操作结果不符合契约")
            }
            return { status: 200, body: parsed.data }
          },
        })
        return respondTaskOutcome(c, outcome, 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
}
