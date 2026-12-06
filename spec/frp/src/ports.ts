/**
 * FRP 模块外部系统能力抽象 Ports 与可观测性契约（SSOT）。
 */

import type {
  ActionResponse,
  FrpConfigInput,
  FrpProbe,
  FrpProbeBody,
  FrpRuntimeState,
  TaskAccepted,
} from "./protocol"
import type { UnixMillis, UnixSeconds } from "./storage"

export type FrpcProgram = {
  readonly binaryPath: string
  readonly configPath: string
}

export type FrpcRuntime = {
  readonly state: FrpRuntimeState
  readonly pid: number | null
  readonly startedAt: UnixSeconds | null
}

/**
 * launchd 侧只读端口：
 * - readProgram：读取 ~/Library/LaunchAgents/com.pengli.frpc-xianyu.plist 并用 plutil 提取 ProgramArguments 中的可执行文件与 -c 路径；缺失则抛错。
 * - readRuntime：通过 launchctl print gui/<uid>/com.pengli.frpc-xianyu 与 ps -o lstart= -p <pid> 读取运行态；未加载/未启动按 stopped 处理。
 */
export type FrpLaunchdPort = {
  readonly readProgram: () => Promise<FrpcProgram>
  readonly readRuntime: () => Promise<FrpcRuntime>
}

/**
 * 配置文件读写端口：
 * - readConfigText：读取真实 TOML 文件文本，不存在时抛错。
 * - writeConfigText：以原文本解析结果作底稿合并未建模键后写回文件；不自动重载 frpc。
 */
export type FrpConfigFilePort = {
  readonly readConfigText: (filePath: string) => Promise<string>
  readonly writeConfigText: (
    filePath: string,
    input: FrpConfigInput,
    originalText: string
  ) => Promise<void>
}

/**
 * 服务端 TCP 探测端口：
 * - 在超时（3000ms）内尝试与 serverAddr:remotePort 建立裸 TCP 连接；
 * - 无论成功、超时还是连接错误都返回结构化 FrpProbe，不把不可达视为 500 异常。
 */
export type FrpTcpProbePort = {
  readonly probe: (target: FrpProbeBody) => Promise<FrpProbe>
}

export type FrpSaveSubmitOutcome =
  | { readonly kind: "completed"; readonly response: ActionResponse }
  | { readonly kind: "accepted"; readonly task: TaskAccepted }
  | {
      readonly kind: "conflict"
      readonly message: string
      readonly executionStatus: "not_started"
    }

/**
 * 统一任务运行器端口：
 * - 使用 kind = "frp_config_save"、target = "frp:config" 与幂等 requestId 提交落盘任务。
 */
export type FrpTaskRuntimePort = {
  readonly submitSaveConfig: (
    requestId: string,
    input: FrpConfigInput
  ) => Promise<FrpSaveSubmitOutcome>
}

export type FrpClipboardPort = {
  readonly writeText: (text: string) => Promise<boolean>
}

export type FrpAuditEvent =
  | {
      readonly kind: "frp.config.save.submitted"
      readonly requestId: string
      readonly proxyCount: number
      readonly at: UnixMillis
    }
  | {
      readonly kind: "frp.config.save.completed"
      readonly configPath: string
      readonly proxyCount: number
      readonly at: UnixMillis
    }
  | {
      readonly kind: "frp.config.save.unknown"
      readonly requestId: string
      readonly reason: string
      readonly at: UnixMillis
    }
  | {
      readonly kind: "frp.proxy.probed"
      readonly proxyName: string
      readonly remotePort: number
      readonly reachable: boolean
      readonly latencyMs: number
      readonly at: UnixMillis
    }

export type FrpObservabilityPort = {
  readonly emit: (event: FrpAuditEvent) => void
}
