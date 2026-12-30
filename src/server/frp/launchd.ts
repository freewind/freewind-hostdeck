import { existsSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { runCommand } from "@server/common/collect"
import { logduck } from "@server/common/logduck/client"
import { resolveEffectiveFrpSettings } from "@server/server-config/service"

/**
 * frpc 的宿主服务信息（macOS launchd / Linux systemd / 主机自定义配置）。
 */

const plistPathFor = (serviceName: string): string =>
  path.join(os.homedir(), "Library/LaunchAgents", `${serviceName}.plist`)

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

export type FrpcProgram = {
  /** frpc 可执行文件 */
  binaryPath: string
  /** plist 或主机配置指定的配置文件 */
  configPath: string
  /** 服务标识（launchd label 或 systemd unit） */
  serviceName: string
}

/** 从主机配置或 macOS plist 里取出 frpc 可执行文件与配置路径。 */
export const readProgram = async (): Promise<FrpcProgram> => {
  const settings = resolveEffectiveFrpSettings()
  if (settings.configPath && existsSync(settings.configPath)) {
    return {
      binaryPath: settings.binaryPath || "frpc",
      configPath: settings.configPath,
      serviceName: settings.serviceName,
    }
  }
  if (!settings.serviceName) {
    throw new Error("未配置 frpc 服务名称或配置文件路径（请在主机设置中填写）")
  }
  const plistPath = plistPathFor(settings.serviceName)
  if (process.platform !== "darwin" || !existsSync(plistPath)) {
    throw new Error(
      process.platform === "darwin"
        ? `找不到 launchd 配置：${plistPath}`
        : "未配置 frpc 配置文件路径（请在主机设置中填写 frpc.toml 路径）"
    )
  }
  const text = await runCommand("/usr/bin/plutil", [
    "-convert",
    "json",
    "-o",
    "-",
    plistPath,
  ])
  const json: unknown = JSON.parse(text)
  const argumentsList =
    isRecord(json) && Array.isArray(json.ProgramArguments)
      ? json.ProgramArguments.filter(
          (item): item is string => typeof item === "string"
        )
      : []
  const binaryPath = argumentsList[0] ?? ""
  const flagIndex = argumentsList.indexOf("-c")
  const configPath = flagIndex >= 0 ? (argumentsList[flagIndex + 1] ?? "") : ""
  if (!binaryPath || !configPath) {
    throw new Error(`${plistPath} 缺少 frpc 可执行文件或 -c 配置路径`)
  }
  return { binaryPath, configPath, serviceName: settings.serviceName }
}

export type FrpcRuntime = {
  state: "running" | "stopped"
  pid: number | null
  startedAt: number | null
}

/** ps 的 lstart 给出进程启动时刻；launchctl 不提供这个信息。 */
const readStartedAt = async (pid: number): Promise<number | null> => {
  try {
    const psBin = existsSync("/bin/ps") ? "/bin/ps" : "/usr/bin/ps"
    const text = await runCommand(psBin, ["-o", "lstart=", "-p", String(pid)])
    const at = Date.parse(text.trim())
    return Number.isFinite(at) ? Math.round(at / 1000) : null
  } catch {
    return null
  }
}

/** 读运行态；launchd 服务明确未加载时返回 stopped，其它命令故障抛出。 */
export const readRuntime = async (
  serviceName?: string
): Promise<FrpcRuntime> => {
  const label = serviceName ?? resolveEffectiveFrpSettings().serviceName
  if (!label) {
    return { state: "stopped", pid: null, startedAt: null }
  }
  if (process.platform === "linux") {
    try {
      const out = await runCommand("systemctl", [
        "show",
        label,
        "--property=ActiveState,MainPID",
      ])
      const active = /^ActiveState=active$/m.test(out)
      const pid = Number(/^MainPID=(\d+)$/m.exec(out)?.[1] ?? "")
      const validPid = Number.isInteger(pid) && pid > 0 ? pid : null
      return {
        state: active ? "running" : "stopped",
        pid: validPid,
        startedAt: validPid === null ? null : await readStartedAt(validPid),
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      logduck.error(`读取 frpc systemd 状态失败（${label}）：${detail}`, {
        tag: "frp",
      })
      throw error
    }
  }
  const domain = `gui/${process.getuid?.() ?? 0}/${label}`
  let text: string
  try {
    text = await runCommand("/bin/launchctl", ["print", domain])
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    if (/could not find service/i.test(detail)) {
      return { state: "stopped", pid: null, startedAt: null }
    }
    logduck.error(`读取 frpc launchd 状态失败（${domain}）：${detail}`, {
      tag: "frp",
    })
    throw error
  }
  const pid = Number(/^\s*pid = (\d+)$/m.exec(text)?.[1] ?? "")
  const validPid = Number.isInteger(pid) && pid > 0 ? pid : null
  return {
    state: /^\s*state = running$/m.test(text) ? "running" : "stopped",
    pid: validPid,
    startedAt: validPid === null ? null : await readStartedAt(validPid),
  }
}
