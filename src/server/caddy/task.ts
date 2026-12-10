import { PublicOperationError } from "@server/common/public-error"
import {
  type ActionResponse,
  TASK_KINDS,
  type TaskProgress,
} from "@shared/api-contract"
import {
  CaddyApplyInputSchema,
  CaddyServiceActionSchema,
} from "@shared/api-contract/schemas/caddy"
import { caddyConfigTaskTarget, serviceTaskTarget } from "@shared/task-targets"
import { z } from "zod"
import {
  applyCaddyRules,
  type CaddyApplyOptions,
  type CaddyApplyOutcome,
  CaddyUnknownResultError,
} from "./apply"
import { controlCaddyService, defaultCaddyTargets } from "./service"
import { getCaddyStore } from "./store"

export const CADDY_APPLY_KIND = TASK_KINDS.caddyConfigApply
export const CADDY_SERVICE_KIND = TASK_KINDS.caddyServiceAction

export { caddyConfigTaskTarget }

export const caddyServiceTaskTarget = (): string =>
  serviceTaskTarget("user", defaultCaddyTargets().launchdLabel)

export const CaddyApplyPayloadSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("apply"),
    rules: CaddyApplyInputSchema.shape.rules,
    expectedFingerprint: z.string().min(1),
  }),
  z.object({ mode: z.literal("restore"), versionId: z.string().min(1) }),
])

export type CaddyApplyPayload = z.infer<typeof CaddyApplyPayloadSchema>

export type CaddyApplyDeps = Omit<
  CaddyApplyOptions,
  "rules" | "expectedFingerprint" | "report"
>

export type CaddyApplyTaskOutcome = CaddyApplyOutcome & { error: string | null }

export const runCaddyApplyTask = async (options: {
  payload: unknown
  report: (progress: TaskProgress) => void
  deps?: CaddyApplyDeps
}): Promise<CaddyApplyTaskOutcome> => {
  const parsed = CaddyApplyPayloadSchema.safeParse(options.payload)
  if (!parsed.success) throw new Error("Caddy 应用载荷非法")
  const deps = options.deps ?? {}

  let targetRules = parsed.data.mode === "apply" ? parsed.data.rules : undefined
  let expectedFingerprint =
    parsed.data.mode === "apply" ? parsed.data.expectedFingerprint : undefined

  if (parsed.data.mode === "restore") {
    const store = deps.store ?? getCaddyStore()
    const version = store.findApplyRecord(parsed.data.versionId)
    if (version === null) {
      throw new PublicOperationError(404, "找不到要恢复的版本")
    }
    targetRules = version.rules
    expectedFingerprint = undefined
  }

  try {
    const outcome = await applyCaddyRules({
      ...deps,
      rules: targetRules ?? [],
      expectedFingerprint,
      report: options.report,
    })
    return {
      result: outcome.result,
      message: outcome.message,
      status: outcome.status,
      error: outcome.status === "unknown" ? outcome.message : null,
    }
  } catch (error) {
    if (error instanceof CaddyUnknownResultError) {
      return {
        result: error.outcome.result,
        message: error.outcome.message,
        status: "unknown",
        error: error.outcome.message,
      }
    }
    throw error
  }
}

export const runCaddyServiceTask = async (options: {
  payload: unknown
  report: (progress: TaskProgress) => void
}): Promise<{ result: ActionResponse; message: string }> => {
  const parsed = CaddyServiceActionSchema.safeParse(options.payload)
  if (!parsed.success) throw new Error("Caddy 服务操作载荷非法")
  const targets = defaultCaddyTargets()
  options.report({
    done: 0,
    total: 1,
    bytesDone: null,
    bytesTotal: null,
    stage:
      parsed.data.action === "start"
        ? "正在启动 Caddy 服务"
        : parsed.data.action === "stop"
          ? "正在停止 Caddy 服务"
          : "正在重启 Caddy 服务",
    currentTarget: targets.launchdLabel,
  })
  const message = await controlCaddyService(parsed.data.action, targets)
  options.report({
    done: 1,
    total: 1,
    bytesDone: null,
    bytesTotal: null,
    stage: "完成",
    currentTarget: targets.launchdLabel,
  })
  return { result: { message }, message }
}
