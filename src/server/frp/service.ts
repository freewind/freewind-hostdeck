import net from "node:net"
import {
  bootoutPlist,
  bootstrapPlist,
  kickstart,
  kickstartRestart,
  readRuntime as readLaunchdRuntime,
  setEnabled,
} from "@server/common/launchd"
import { resolveEffectiveFrpSettings } from "@server/server-config/service"
import { resolveServicePlist } from "@server/system-services/service"
import { actOnSystemdService } from "@server/system-services/systemd"
import type {
  FrpConfig,
  FrpConfigInput,
  FrpProbe,
  FrpProbeBody,
  FrpServer,
  FrpServiceAction,
} from "@shared/api-contract"
import { configSignature, parseFrpcConfig } from "@shared/frp-format"
import { readConfigText, writeConfigText } from "./config-file"
import { readProgram, readRuntime } from "./launchd"

/** 探测超时：连不通时不能让页面一直转。 */
const PROBE_TIMEOUT_MS = 3000

/** 读配置：真实文件内容 + launchd 里的运行状态。 */
export const readFrpConfig = async (): Promise<FrpConfig> => {
  const { binaryPath, configPath, serviceName } = await readProgram()
  const [text, runtime] = await Promise.all([
    readConfigText(configPath),
    readRuntime(serviceName),
  ])
  let persisted: ReturnType<typeof parseFrpcConfig>
  try {
    persisted = parseFrpcConfig(text)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(`解析 frpc 配置文件失败（${configPath}）：${reason}`, {
      cause: error,
    })
  }
  const server: FrpServer = {
    ...persisted.server,
    configPath,
    binaryPath,
    launchdLabel: serviceName,
    ...runtime,
  }
  return {
    server,
    proxies: persisted.proxies,
    savedSignature: configSignature(persisted),
  }
}

/** 写配置：写回后 frpc 需重载才会生效，这里只负责落盘。 */
export const saveFrpConfig = async (input: FrpConfigInput): Promise<string> => {
  const { configPath } = await readProgram()
  const original = await readConfigText(configPath)
  await writeConfigText(configPath, input, original)
  return `已写入 ${configPath}（${input.proxies.length} 条隧道）`
}

/** 探测一条隧道：由服务端发起 TCP 连接，浏览器建不了裸连接。 */
export const probeFrpProxy = (target: FrpProbeBody): Promise<FrpProbe> =>
  new Promise((resolve) => {
    const address = `${target.serverAddr}:${target.remotePort}`
    const startedAt = Date.now()
    const socket = net.connect({
      host: target.serverAddr,
      port: target.remotePort,
    })
    let settled = false
    const finish = (reachable: boolean, message: string): void => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve({
        reachable,
        latencyMs: reachable ? Date.now() - startedAt : 0,
        message,
        checkedAt: Math.floor(Date.now() / 1000),
      })
    }

    socket.setTimeout(PROBE_TIMEOUT_MS)
    socket.once("connect", () => finish(true, `${address} 可连接`))
    socket.once("timeout", () =>
      finish(false, `${address} 连接超时（${PROBE_TIMEOUT_MS / 1000} 秒）`)
    )
    socket.once("error", (error: NodeJS.ErrnoException) =>
      finish(false, `${address} ${error.code ?? error.message}`)
    )
  })

/** 一键启动、停止或重启整个 frpc 服务进程。 */
export const controlFrpService = async (
  action: FrpServiceAction["action"]
): Promise<string> => {
  const label = resolveEffectiveFrpSettings().serviceName
  if (process.platform === "linux") {
    return actOnSystemdService(action, { domain: "user", label })
  }

  const { filePath } = await resolveServicePlist({ domain: "user", label })
  const runtime = await readLaunchdRuntime("user", label)

  if (action === "start") {
    if (!runtime.loaded) {
      await bootstrapPlist("user", filePath)
    }
    await setEnabled("user", label, true)
    await kickstart("user", label)
    return `已启动 FRP 服务（${label}）`
  }

  if (action === "stop") {
    if (!runtime.loaded) {
      return `FRP 服务当前未运行（${label}）`
    }
    // KeepAlive 为 true 时 kill 会被 launchd 立即拉起，使用 bootout 才能真正停止而不删 plist。
    await bootoutPlist("user", filePath)
    return `已停止 FRP 服务（${label}）`
  }

  if (!runtime.loaded) {
    await bootstrapPlist("user", filePath)
    await setEnabled("user", label, true)
    await kickstart("user", label)
  } else {
    await kickstartRestart("user", label)
  }
  return `已重启 FRP 服务（${label}）`
}
