import { resolveEffectiveFrpSettings } from "@server/server-config/service"
import { type ActionResponse, TASK_KINDS } from "@shared/api-contract"
import {
  FrpConfigInputSchema,
  FrpServiceActionSchema,
} from "@shared/api-contract/schemas/frp"
import { frpConfigTaskTarget, serviceTaskTarget } from "@shared/task-targets"
import { controlFrpService, saveFrpConfig } from "./service"

export const FRP_SAVE_KIND = TASK_KINDS.frpConfigSave
export const FRP_SERVICE_KIND = TASK_KINDS.frpServiceAction

export const frpServiceTaskTarget = (): string =>
  serviceTaskTarget("user", resolveEffectiveFrpSettings().serviceName)

export { frpConfigTaskTarget }

/** 执行器入参：只接受已解析过的配置结构，不接受模块、命令或 shell 片段。 */
export const SaveFrpPayloadSchema = FrpConfigInputSchema

export const runSaveFrpTask = async (options: {
  payload: unknown
  report: (progress: {
    done: number
    total: number | null
    bytesDone: number | null
    bytesTotal: number | null
    stage: string
    currentTarget: string | null
  }) => void
}): Promise<{ result: ActionResponse; message: string }> => {
  const parsed = SaveFrpPayloadSchema.safeParse(options.payload)
  if (!parsed.success) throw new Error("FRP 配置载荷非法")
  options.report({
    done: 0,
    total: 1,
    bytesDone: null,
    bytesTotal: null,
    stage: "写入配置",
    currentTarget: null,
  })
  const message = await saveFrpConfig(parsed.data)
  options.report({
    done: 1,
    total: 1,
    bytesDone: null,
    bytesTotal: null,
    stage: "完成",
    currentTarget: null,
  })
  return { result: { message }, message }
}

export const runFrpServiceTask = async (options: {
  payload: unknown
  report: (progress: {
    done: number
    total: number | null
    bytesDone: number | null
    bytesTotal: number | null
    stage: string
    currentTarget: string | null
  }) => void
}): Promise<{ result: ActionResponse; message: string }> => {
  const parsed = FrpServiceActionSchema.safeParse(options.payload)
  if (!parsed.success) throw new Error("FRP 服务动作载荷非法")
  const label = resolveEffectiveFrpSettings().serviceName
  options.report({
    done: 0,
    total: 1,
    bytesDone: null,
    bytesTotal: null,
    stage:
      parsed.data.action === "start"
        ? "正在启动 FRP 服务"
        : parsed.data.action === "stop"
          ? "正在停止 FRP 服务"
          : "正在重启 FRP 服务",
    currentTarget: label,
  })
  const message = await controlFrpService(parsed.data.action)
  options.report({
    done: 1,
    total: 1,
    bytesDone: null,
    bytesTotal: null,
    stage: "完成",
    currentTarget: label,
  })
  return { result: { message }, message }
}
