/**
 * FlClash 外部能力抽象 Ports（SSOT）。
 *
 * 将外部控制器 HTTP 传输、宿主文件系统/SQLite 读取、本应用规则集落盘、
 * 剪贴板与诊断日志收口成与框架无关的纯类型契约。
 */

import type {
  FlClashConnection,
  FlClashMode,
  FlClashProxy,
  FlClashRuleSet,
} from "./protocol"
import type { PersistedRuleEntry } from "./storage"

export type ControllerTarget = {
  readonly baseUrl: string
  readonly secret: string | null
  readonly source: "env" | "runtime_config"
}

export type ProxyDelayResult = {
  readonly name: string
  readonly delay: number | null
  readonly error: string | null
}

/**
 * Mihomo 外部控制器抽象 Port：
 * - 所有地址必须校验为回环（127.0.0.1 / [::1]），严禁将 secret 发往非回环主机。
 * - 写操作禁止自动重放与盲重试；超时按「结果未知」提示用户重新刷新核实。
 */
export type MihomoControllerPort = {
  readonly resolveTarget: () => Promise<ControllerTarget>
  readonly getVersion: () => Promise<{
    readonly version: string
    readonly meta: boolean
  }>
  readonly getConfigs: () => Promise<{
    readonly mode: string | null
    readonly tunEnabled: boolean | null
  }>
  readonly sampleTraffic: () => Promise<{
    readonly uploadRate: number | null
    readonly downloadRate: number | null
    readonly uploadTotal: number | null
    readonly downloadTotal: number | null
  }>
  readonly getProxies: () => Promise<readonly FlClashProxy[]>
  readonly getConnections: () => Promise<{
    readonly total: number
    readonly truncated: boolean
    readonly limit: number
    readonly connections: readonly FlClashConnection[]
  }>
  readonly setMode: (mode: FlClashMode) => Promise<void>
  readonly selectProxy: (group: string, target: string) => Promise<void>
  readonly testProxyDelay: (
    name: string,
    options?: { readonly url?: string; readonly timeoutMs?: number }
  ) => Promise<ProxyDelayResult>
  readonly closeConnection: (id: string) => Promise<void>
  readonly closeAllConnections: () => Promise<void>
}

export type HostProfileMeta = {
  readonly id: string
  readonly name: string
  readonly url: string | null
  readonly updatedAt: number | null
  readonly filePath: string
}

/**
 * FlClash 宿主只读抽象 Port：
 * - 所有操作严格只读，不修改 FlClash 目录与数据库；
 * - 读取运行时 config.yaml 时提供脱敏版本（secret 替换为 "***"）供前端展示。
 */
export type FlClashHostPort = {
  readonly readRuntimeConfigText: () => Promise<{
    readonly path: string
    readonly content: string
    readonly sanitizedContent: string
    readonly size: number
    readonly truncated: boolean
  }>
  readonly listHostProfiles: () => Promise<readonly HostProfileMeta[]>
  readonly readProfileFileText: (id: string) => Promise<{
    readonly path: string
    readonly name: string
    readonly content: string
    readonly size: number
    readonly truncated: boolean
  }>
}

export type RuleSetUpsertInput = {
  readonly slug: string
  readonly name: string
  readonly description: string
  readonly defaultTarget: string
  readonly rules: readonly PersistedRuleEntry[]
}

/**
 * 本应用可复用规则集存储 Port：
 * - 写库与导出 YAML 保持同步；删除规则集时同时清理对应导出文件。
 */
export type RuleSetStoragePort = {
  readonly list: () => readonly FlClashRuleSet[]
  readonly get: (slug: string) => FlClashRuleSet | null
  readonly upsert: (input: RuleSetUpsertInput) => Promise<FlClashRuleSet>
  readonly remove: (slug: string) => Promise<boolean>
}

export type ClipboardPort = {
  readonly writeText: (text: string) => Promise<void>
}

export type FlClashTelemetryEvent =
  | {
      readonly kind: "controller_discovery_failed"
      readonly tried: readonly string[]
    }
  | { readonly kind: "mode_switched"; readonly mode: FlClashMode }
  | {
      readonly kind: "proxy_selected"
      readonly group: string
      readonly member: string
    }
  | { readonly kind: "connection_closed"; readonly scope: "single" | "all" }
  | {
      readonly kind: "rule_set_saved"
      readonly slug: string
      readonly count: number
    }
  | { readonly kind: "rule_set_deleted"; readonly slug: string }

export type TelemetryPort = {
  readonly emit: (event: FlClashTelemetryEvent) => void
}
