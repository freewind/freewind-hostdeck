import {
  createDomainApp,
  respondCommonError,
  respondPublicError,
  respondTaskOutcome,
} from "@server/common/hono"
import type { TaskRuntime } from "@server/tasks/runtime"
import {
  type ActionResponse,
  TASK_REQUEST_ID_HEADER,
} from "@shared/api-contract"
import { frpRoutes } from "@shared/api-contract/routes/frp"
import { ActionResponseSchema } from "@shared/api-contract/schemas/common"
import { probeFrpProxy, readFrpConfig } from "./service"
import {
  FRP_SAVE_KIND,
  FRP_SERVICE_KIND,
  frpConfigTaskTarget,
  frpServiceTaskTarget,
} from "./task"

export const createFrpApp = (runtime: TaskRuntime) =>
  createDomainApp()
    .openapi(frpRoutes.getFrpConfig, async (c) => {
      try {
        return c.json(await readFrpConfig(), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(frpRoutes.saveFrpConfig, async (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      try {
        const outcome = await runtime.runner.submit<ActionResponse>({
          kind: FRP_SAVE_KIND,
          target: frpConfigTaskTarget(),
          payload: body,
          requestId: headers[TASK_REQUEST_ID_HEADER],
          toCompletedResponse: (result) => {
            const parsed = ActionResponseSchema.safeParse(result.result)
            if (!parsed.success) {
              throw new Error("保存结果不符合契约，无法作为完成结果返回")
            }
            return { status: 200, body: parsed.data }
          },
        })
        return respondTaskOutcome(c, outcome, 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(frpRoutes.probeFrpProxy, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await probeFrpProxy(body), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(frpRoutes.controlFrpService, async (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      try {
        const outcome = await runtime.runner.submit<ActionResponse>({
          kind: FRP_SERVICE_KIND,
          target: frpServiceTaskTarget(),
          lockTarget: frpServiceTaskTarget(),
          payload: body,
          requestId: headers[TASK_REQUEST_ID_HEADER],
          toCompletedResponse: (result) => {
            const parsed = ActionResponseSchema.safeParse(result.result)
            if (!parsed.success) {
              throw new Error("FRP 服务操作结果不符合契约")
            }
            return { status: 200, body: parsed.data }
          },
        })
        return respondTaskOutcome(c, outcome, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
