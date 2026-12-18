import {
  createDomainApp,
  respondCommonError,
  respondTaskOutcome,
} from "@server/common/hono"
import { PublicOperationError } from "@server/common/public-error"
import type { TaskRuntime } from "@server/tasks/runtime"
import type { ActionResponse, PiDaemonRpcMethod } from "@shared/api-contract"
import { TASK_REQUEST_ID_HEADER } from "@shared/api-contract"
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

/** 按方法名校验并整理 RPC 参数：只允许固定形状，不接受任意载荷透传。 */
export const normalizePiDaemonRpcArgs = (
  method: PiDaemonRpcMethod,
  args: readonly unknown[]
): unknown[] => {
  const nonEmptyString = (value: unknown, field: string): string => {
    if (typeof value !== "string" || value.trim() === "") {
      throw new PublicOperationError(
        400,
        `${method} 需要非空字符串参数 ${field}`
      )
    }
    return value.trim()
  }
  switch (method) {
    case "setSessionName": {
      if (args.length !== 1) {
        throw new PublicOperationError(
          400,
          "setSessionName 需要一个会话名称参数"
        )
      }
      const name = nonEmptyString(args[0], "name")
      if (name.length > 200) {
        throw new PublicOperationError(400, "会话名称不能超过 200 个字符")
      }
      return [name]
    }
    case "setModel": {
      if (args.length !== 2) {
        throw new PublicOperationError(
          400,
          "setModel 需要 provider 与 modelId 两个参数"
        )
      }
      return [
        nonEmptyString(args[0], "provider"),
        nonEmptyString(args[1], "modelId"),
      ]
    }
    case "setThinkingLevel": {
      if (args.length !== 1) {
        throw new PublicOperationError(
          400,
          "setThinkingLevel 需要一个思考档位参数"
        )
      }
      return [nonEmptyString(args[0], "level")]
    }
    case "compact": {
      if (args.length === 0) return []
      if (args.length === 1 && typeof args[0] === "string") {
        return [args[0].trim()]
      }
      throw new PublicOperationError(400, "compact 只接受可选的字符串指令参数")
    }
    default: {
      if (args.length > 0) {
        throw new PublicOperationError(400, `${method} 不接受参数`)
      }
      return []
    }
  }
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
      const { method, args } = c.req.valid("json")
      try {
        const normalized = normalizePiDaemonRpcArgs(method, args)
        return c.json(await client.rpc(id, method, normalized), 200)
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
