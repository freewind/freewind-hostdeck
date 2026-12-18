import {
  type AppEnv,
  createDomainApp,
  respondCommonError,
  respondPublicError,
  respondTaskOutcome,
} from "@server/common/hono"
import { kickstartRestart } from "@server/common/launchd"
import { logduck } from "@server/common/logduck/client"
import type { TaskRuntime } from "@server/tasks/runtime"
import {
  type ActionResponse,
  type ServiceDomain,
  TASK_REQUEST_ID_HEADER,
} from "@shared/api-contract"
import { systemServicesRoutes } from "@shared/api-contract/routes/system-services"
import { ActionResponseSchema } from "@shared/api-contract/schemas/common"
import type { Context } from "hono"
import { listSystemServices, readServiceLogs } from "./service"
import {
  SERVICE_ACTION_KIND,
  type ServiceActionName,
  serviceTargetOf,
} from "./task"

const submitServiceAction = async (
  c: Context<AppEnv>,
  runtime: TaskRuntime,
  options: {
    action: ServiceActionName
    target: { label: string; domain: ServiceDomain; fileName?: string }
    requestId: string
  }
) => {
  try {
    const outcome = await runtime.runner.submit<ActionResponse>({
      kind: SERVICE_ACTION_KIND,
      target: serviceTargetOf(options.target.domain, options.target.label),
      payload: { action: options.action, ...options.target },
      requestId: options.requestId,
      toCompletedResponse: (result) => {
        const parsed = ActionResponseSchema.safeParse(result.result)
        if (!parsed.success) {
          throw new Error("服务动作结果不符合契约，无法作为完成结果返回")
        }
        return { status: 200, body: parsed.data }
      },
    })
    return respondTaskOutcome(c, outcome, 200)
  } catch (error) {
    return respondPublicError(c, error)
  }
}

export const createSystemServicesApp = (runtime: TaskRuntime) =>
  createDomainApp()
    .openapi(systemServicesRoutes.listSystemServices, async (c) => {
      try {
        return c.json(await listSystemServices(), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(systemServicesRoutes.getSystemServiceLogs, async (c) => {
      const query = c.req.valid("query")
      try {
        return c.json(await readServiceLogs(query), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(systemServicesRoutes.startSystemService, (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      return submitServiceAction(c, runtime, {
        action: "start",
        target: body,
        requestId: headers[TASK_REQUEST_ID_HEADER],
      })
    })
    .openapi(systemServicesRoutes.stopSystemService, (c) => {
      const headers = c.req.valid("header")
      const query = c.req.valid("query")
      return submitServiceAction(c, runtime, {
        action: "stop",
        target: query,
        requestId: headers[TASK_REQUEST_ID_HEADER],
      })
    })
    .openapi(systemServicesRoutes.restartSystemService, (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      return submitServiceAction(c, runtime, {
        action: "restart",
        target: body,
        requestId: headers[TASK_REQUEST_ID_HEADER],
      })
    })
    .openapi(systemServicesRoutes.restartSelfSystemService, async (c) => {
      try {
        // kickstart -k 会终止当前 launchd 托管进程并重新拉起，略微延迟后再触发以避免切断当前响应。
        setTimeout(() => {
          void kickstartRestart("user", "com.freewind.hostdeck").catch(
            (error) => {
              logduck.error(
                `重启 com.freewind.hostdeck 失败：${error instanceof Error ? error.message : String(error)}`,
                { tag: "system-services" }
              )
            }
          )
        }, 150)
        return c.json({ message: "已触发重启 com.freewind.hostdeck" }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(systemServicesRoutes.loadSystemService, (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      return submitServiceAction(c, runtime, {
        action: "load",
        target: body,
        requestId: headers[TASK_REQUEST_ID_HEADER],
      })
    })
    .openapi(systemServicesRoutes.uninstallSystemService, (c) => {
      const headers = c.req.valid("header")
      const query = c.req.valid("query")
      return submitServiceAction(c, runtime, {
        action: "unload",
        target: query,
        requestId: headers[TASK_REQUEST_ID_HEADER],
      })
    })
    .openapi(systemServicesRoutes.trashSystemService, (c) => {
      const headers = c.req.valid("header")
      const query = c.req.valid("query")
      return submitServiceAction(c, runtime, {
        action: "trash",
        target: query,
        requestId: headers[TASK_REQUEST_ID_HEADER],
      })
    })
    .openapi(systemServicesRoutes.setSystemServiceEnabled, (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      return submitServiceAction(c, runtime, {
        action: body.disabled ? "disable" : "enable",
        target: {
          label: body.label,
          domain: body.domain,
          fileName: body.fileName,
        },
        requestId: headers[TASK_REQUEST_ID_HEADER],
      })
    })
    .openapi(systemServicesRoutes.revealSystemService, (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      return submitServiceAction(c, runtime, {
        action: "reveal",
        target: body,
        requestId: headers[TASK_REQUEST_ID_HEADER],
      })
    })
