import { PI_DAEMON_LAUNCHD_LABEL } from "@server/env"
import { type ActionResponse, TASK_KINDS } from "@shared/api-contract"
import { PiDaemonServiceActionSchema } from "@shared/api-contract/schemas/pi-daemon"
import { serviceTaskTarget } from "@shared/task-targets"
import { controlPiDaemonService } from "./service"

export const PI_DAEMON_SERVICE_KIND = TASK_KINDS.piDaemonServiceAction

/** 与系统服务共用锁语义：同一 launchd label 同一时刻只做一个动作。 */
export const piDaemonServiceTaskTarget = (): string =>
  serviceTaskTarget("user", PI_DAEMON_LAUNCHD_LABEL)

const actionStage = (action: "start" | "stop" | "restart"): string => {
  if (action === "start") return "正在启动 pi-daemon 服务"
  if (action === "stop") return "正在停止 pi-daemon 服务"
  return "正在重启 pi-daemon 服务"
}

export const runPiDaemonServiceTask = async (options: {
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
  const parsed = PiDaemonServiceActionSchema.safeParse(options.payload)
  if (!parsed.success) throw new Error("pi-daemon 服务动作载荷非法")
  options.report({
    done: 0,
    total: 1,
    bytesDone: null,
    bytesTotal: null,
    stage: actionStage(parsed.data.action),
    currentTarget: PI_DAEMON_LAUNCHD_LABEL,
  })
  const message = await controlPiDaemonService(parsed.data.action)
  options.report({
    done: 1,
    total: 1,
    bytesDone: null,
    bytesTotal: null,
    stage: "完成",
    currentTarget: PI_DAEMON_LAUNCHD_LABEL,
  })
  return { result: { message }, message }
}
