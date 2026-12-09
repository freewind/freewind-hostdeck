import {
  createDomainApp,
  respondCommonError,
  respondPublicError,
  respondTaskOutcome,
} from "@server/common/hono"
import type { TaskRuntime } from "@server/tasks/runtime"
import {
  type CaddyApplyResult,
  TASK_REQUEST_ID_HEADER,
} from "@shared/api-contract"
import { caddyRoutes } from "@shared/api-contract/routes/caddy"
import { CaddyApplyResultSchema } from "@shared/api-contract/schemas/caddy"
import {
  assertCaddyApplyReady,
  createCaddyRule,
  deleteCaddyRule,
  importCaddyRulesFromFile,
  readCaddyRules,
  readCaddyStatus,
  readCaddyVersions,
  updateCaddyRule,
} from "./service"
import { getCaddyStore } from "./store"
import { CADDY_APPLY_KIND, caddyConfigTaskTarget } from "./task"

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

/**
 * 规则写入只改数据库、是快速本地写，不走任务运行时；
 * 应用与恢复要改真实配置文件、必须进统一运行器（同目标互斥、可查询）。
 */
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
    .openapi(caddyRoutes.createCaddyRule, (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(createCaddyRule(body), 201)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(caddyRoutes.updateCaddyRule, (c) => {
      const params = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json(updateCaddyRule(params.id, body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(caddyRoutes.deleteCaddyRule, (c) => {
      const params = c.req.valid("param")
      try {
        deleteCaddyRule(params.id)
        return c.body(null, 204)
      } catch (error) {
        return respondCommonError(c, error)
      }
    })
    .openapi(caddyRoutes.importCaddyRules, async (c) => {
      try {
        return c.json(await importCaddyRulesFromFile(), 200)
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
        await assertCaddyApplyReady(
          undefined,
          undefined,
          undefined,
          body.expectedSignature
        )
        const outcome = await runtime.runner.submit<CaddyApplyResult>({
          kind: CADDY_APPLY_KIND,
          target: caddyConfigTaskTarget(),
          lockTarget: caddyConfigTaskTarget(),
          payload: {
            mode: "apply",
            expectedSignature: body.expectedSignature,
          },
          requestId: headers[TASK_REQUEST_ID_HEADER],
          toCompletedResponse: (result) => toApplyResponse(result.result),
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
        if (store.findApplyRecord(params.id) === null) {
          return c.json({ message: "找不到要恢复的版本" }, 404)
        }
        await assertCaddyApplyReady(undefined, undefined, store)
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
