import {
  createDomainApp,
  respondCommonError,
  respondPublicError,
  respondTaskOutcome,
} from "@server/common/hono"
import type { TaskRuntime } from "@server/tasks/runtime"
import {
  type ActionResponse,
  type CaddyApplyResult,
  TASK_REQUEST_ID_HEADER,
} from "@shared/api-contract"
import { caddyRoutes } from "@shared/api-contract/routes/caddy"
import { CaddyApplyResultSchema } from "@shared/api-contract/schemas/caddy"
import { ActionResponseSchema } from "@shared/api-contract/schemas/common"
import {
  assertCaddyApplyReady,
  readCaddyRules,
  readCaddyStatus,
  readCaddyVersions,
  validateCaddyDraft,
} from "./service"
import { getCaddyStore } from "./store"
import {
  CADDY_APPLY_KIND,
  CADDY_SERVICE_KIND,
  caddyConfigTaskTarget,
  caddyServiceTaskTarget,
} from "./task"

const toApplyResponse = (
  result: unknown
): {
  status: 200
  body: CaddyApplyResult
} => {
  const parsed = CaddyApplyResultSchema.safeParse(result)
  if (!parsed.success) {
    throw new Error("应用结果不符合契约，无法作为完成结果返回")
  }
  return { status: 200, body: parsed.data }
}

const toServiceResponse = (
  result: unknown
): {
  status: 200
  body: ActionResponse
} => {
  const parsed = ActionResponseSchema.safeParse(result)
  if (!parsed.success) {
    throw new Error("Caddy 服务操作结果不符合契约")
  }
  return { status: 200, body: parsed.data }
}

export const createCaddyApp = (runtime: TaskRuntime) =>
  createDomainApp()
    .openapi(caddyRoutes.getCaddyStatus, async (c) => {
      try {
        return c.json(await readCaddyStatus(), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(caddyRoutes.getCaddyRules, async (c) => {
      try {
        return c.json(await readCaddyRules(), 200)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(caddyRoutes.validateCaddyConfig, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await validateCaddyDraft(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(caddyRoutes.listCaddyVersions, (c) =>
      c.json(readCaddyVersions(), 200)
    )
    .openapi(caddyRoutes.applyCaddyConfig, async (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      try {
        await assertCaddyApplyReady({
          rules: body.rules,
          expectedFingerprint: body.expectedFingerprint,
        })
        const outcome = await runtime.runner.submit<CaddyApplyResult>({
          kind: CADDY_APPLY_KIND,
          target: caddyConfigTaskTarget(),
          lockTarget: caddyConfigTaskTarget(),
          payload: {
            mode: "apply",
            rules: body.rules,
            expectedFingerprint: body.expectedFingerprint,
          },
          requestId: headers[TASK_REQUEST_ID_HEADER],
          toCompletedResponse: (result) => toApplyResponse(result.result),
        })
        return respondTaskOutcome(c, outcome, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(caddyRoutes.controlCaddyService, async (c) => {
      const headers = c.req.valid("header")
      const body = c.req.valid("json")
      try {
        const outcome = await runtime.runner.submit<ActionResponse>({
          kind: CADDY_SERVICE_KIND,
          target: caddyServiceTaskTarget(),
          lockTarget: caddyServiceTaskTarget(),
          payload: body,
          requestId: headers[TASK_REQUEST_ID_HEADER],
          toCompletedResponse: (result) => toServiceResponse(result.result),
        })
        return respondTaskOutcome(c, outcome, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(caddyRoutes.restoreCaddyVersion, async (c) => {
      const params = c.req.valid("param")
      const headers = c.req.valid("header")
      try {
        const store = getCaddyStore()
        const version = store.findApplyRecord(params.id)
        if (version === null) {
          return c.json({ message: "找不到要恢复的版本" }, 404)
        }
        await assertCaddyApplyReady({ rules: version.rules })
        const outcome = await runtime.runner.submit<CaddyApplyResult>({
          kind: CADDY_APPLY_KIND,
          target: caddyConfigTaskTarget(),
          lockTarget: caddyConfigTaskTarget(),
          payload: { mode: "restore", versionId: params.id },
          requestId: headers[TASK_REQUEST_ID_HEADER],
          toCompletedResponse: (result) => toApplyResponse(result.result),
        })
        return respondTaskOutcome(c, outcome, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
