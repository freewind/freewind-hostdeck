import { existsSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  bootoutPlist,
  bootstrapPlist,
  kickstart,
  kickstartRestart,
  readRuntime,
  setEnabled,
} from "@server/common/launchd"
import { PI_DAEMON_LAUNCHD_LABEL } from "@server/env"
import { resolveServicePlist } from "@server/system-services/service"
import type { PiDaemonServiceState } from "@shared/api-contract"

/** pi-daemon 的 launchd plist 固定位于当前用户 LaunchAgents 目录。 */
export const piDaemonPlistPath = (): string =>
  path.join(
    os.homedir(),
    "Library",
    "LaunchAgents",
    `${PI_DAEMON_LAUNCHD_LABEL}.plist`
  )

/** 读取 pi-daemon 服务状态：plist 是否存在与 launchd 运行态分开报告。 */
export const readPiDaemonServiceState =
  async (): Promise<PiDaemonServiceState> => {
    const plistPath = piDaemonPlistPath()
    const runtime = await readRuntime("user", PI_DAEMON_LAUNCHD_LABEL)
    return {
      label: PI_DAEMON_LAUNCHD_LABEL,
      plistPath,
      plistExists: existsSync(plistPath),
      loaded: runtime.loaded,
      running: runtime.running,
      pid: runtime.pid,
      lastExitCode: runtime.lastExitCode,
    }
  }

/**
 * 启动、停止或重启 pi-daemon 服务。
 * 它的 plist 开启了 KeepAlive，停止必须 bootout 而不能只 terminate，
 * 否则 launchd 会立刻把它重新拉起。
 */
export const controlPiDaemonService = async (
  action: "start" | "stop" | "restart"
): Promise<string> => {
  const { filePath } = await resolveServicePlist({
    domain: "user",
    label: PI_DAEMON_LAUNCHD_LABEL,
  })
  const runtime = await readRuntime("user", PI_DAEMON_LAUNCHD_LABEL)

  if (action === "start") {
    if (!runtime.loaded) await bootstrapPlist("user", filePath)
    await setEnabled("user", PI_DAEMON_LAUNCHD_LABEL, true)
    await kickstart("user", PI_DAEMON_LAUNCHD_LABEL)
    return `已启动 pi-daemon 服务（${PI_DAEMON_LAUNCHD_LABEL}）`
  }

  if (action === "stop") {
    if (!runtime.loaded) {
      return `pi-daemon 服务当前未运行（${PI_DAEMON_LAUNCHD_LABEL}）`
    }
    await bootoutPlist("user", filePath)
    return `已停止 pi-daemon 服务（${PI_DAEMON_LAUNCHD_LABEL}）`
  }

  if (!runtime.loaded) {
    await bootstrapPlist("user", filePath)
    await setEnabled("user", PI_DAEMON_LAUNCHD_LABEL, true)
    await kickstart("user", PI_DAEMON_LAUNCHD_LABEL)
  } else {
    await kickstartRestart("user", PI_DAEMON_LAUNCHD_LABEL)
  }
  return `已重启 pi-daemon 服务（${PI_DAEMON_LAUNCHD_LABEL}）`
}
