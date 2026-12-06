/**
 * 系统服务模块外部能力抽象 Ports 与可观测性契约（SSOT）。
 */

import type {
  ActionResponse,
  PlistFields,
  ServiceActionName,
  ServiceDomain,
  ServiceLogsQuery,
  ServiceLogsResponse,
  ServicesResponse,
  ServiceTarget,
  TaskAccepted,
} from "./protocol"
import type { UnixMillis } from "./storage"

export type LaunchdRuntimeSnapshot = {
  readonly loaded: boolean
  readonly running: boolean
  readonly pid: number | null
  readonly lastExitCode: number | null
}

/**
 * launchd 扫描与只读采集端口：
 * - 扫描 user / global / system 三个目录中的 `.plist`
 * - 解析失败的单条 plist 记录到 `skipped`，不中断整体列表
 * - 通过 `ps` 与 `lsof` 补充启动时间与监听端口（采集失败静默降级为空）
 */
export type LaunchdScanPort = {
  readonly listServices: () => Promise<ServicesResponse>
  readonly readPlistText: (filePath: string) => Promise<string>
  readonly readPlistFields: (filePath: string) => Promise<PlistFields>
  readonly readRuntime: (
    domain: ServiceDomain,
    label: string
  ) => Promise<LaunchdRuntimeSnapshot>
  readonly readDisabledMap: (
    domain: ServiceDomain
  ) => Promise<Readonly<Record<string, boolean>>>
}

/**
 * launchd 控制与文件定位端口：
 * - 写操作前必须核对目标域 `requiresRoot`，系统目录直接抛 403
 * - `unload` 前校验同目录是否存在同 Label 兄弟 plist，存在时跳过 `bootout` 仅移出指定文件至废纸篓
 * - `reveal` 为只读 Finder 定位，允许对系统只读服务执行
 */
export type LaunchdControlPort = {
  readonly start: (target: ServiceTarget) => Promise<string>
  readonly stop: (target: ServiceTarget) => Promise<string>
  readonly restart: (target: ServiceTarget) => Promise<string>
  readonly load: (target: ServiceTarget) => Promise<string>
  readonly unload: (target: ServiceTarget) => Promise<string>
  readonly setEnabled: (
    target: ServiceTarget & { readonly disabled: boolean }
  ) => Promise<string>
  readonly reveal: (target: ServiceTarget) => Promise<string>
}

/**
 * 服务日志只读端口：
 * - 路径只从服务端解析到的 plist `StandardErrorPath` / `StandardOutPath` 读取
 * - 末尾读取上限 256 KiB 并截取最后 `lines` 行
 */
export type ServiceLogsPort = {
  readonly readServiceLogs: (
    query: ServiceLogsQuery
  ) => Promise<ServiceLogsResponse>
}

export type ServiceActionSubmitOutcome =
  | { readonly kind: "completed"; readonly response: ActionResponse }
  | { readonly kind: "accepted"; readonly task: TaskAccepted }
  | {
      readonly kind: "conflict"
      readonly message: string
      readonly executionStatus: "not_started" | "failed" | "unknown"
    }

/**
 * 统一任务运行器端口：
 * - kind = "service_action"，target = "service:${domain}/${label}"，通过 `requestId` 保证幂等
 */
export type ServiceTaskRuntimePort = {
  readonly submitServiceAction: (options: {
    readonly requestId: string
    readonly action: ServiceActionName
    readonly target: ServiceTarget
    readonly disabled?: boolean
  }) => Promise<ServiceActionSubmitOutcome>
}

export type ServiceClipboardPort = {
  readonly writeText: (text: string) => Promise<boolean>
}

export type ServiceAuditEvent =
  | {
      readonly kind: "system_services.list.loaded"
      readonly total: number
      readonly skippedCount: number
      readonly at: UnixMillis
    }
  | {
      readonly kind: "system_services.action.submitted"
      readonly requestId: string
      readonly action: ServiceActionName
      readonly domain: ServiceDomain
      readonly label: string
      readonly fileName?: string
      readonly at: UnixMillis
    }
  | {
      readonly kind: "system_services.action.completed"
      readonly action: ServiceActionName
      readonly domain: ServiceDomain
      readonly label: string
      readonly fileName?: string
      readonly at: UnixMillis
    }
  | {
      readonly kind: "system_services.action.unknown"
      readonly requestId: string
      readonly action: ServiceActionName
      readonly domain: ServiceDomain
      readonly label: string
      readonly reason: string
      readonly at: UnixMillis
    }

export type ServiceObservabilityPort = {
  readonly emit: (event: ServiceAuditEvent) => void
}
