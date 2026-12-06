/**
 * Pi 模块外部能力抽象 Ports 与可观测审计事件（SSOT）。
 *
 * 事实依据：
 * - `src/server/pi/config.ts`
 * - `src/server/pi/benchmark.ts`
 * - `src/server/pi/lab.ts`
 * - `src/server/pi/handlers.ts`
 */

import type {
  PiBenchmarkRecord,
  PiLabMode,
  PiLabRunSummary,
  PiProviderEntry,
  PiThinkingLevel,
} from "./protocol"
import type { PiSettingsDocument } from "./storage"

/** Pi 配置文件读写 Port（进程内串行锁 + sha256 乐观并发 + 原子写 + 脱敏）。 */
export type PiConfigFilePort = {
  readonly listModels: () => Promise<{
    readonly providers: readonly PiProviderEntry[]
    readonly signature: string
    readonly updatedAt: number
  }>
  readonly addProvider: (input: {
    readonly providerId: string
    readonly signature: string
    readonly provider: Record<string, unknown>
  }) => Promise<{ readonly providerId: string; readonly hasApiKey: boolean }>
  readonly updateProvider: (input: {
    readonly providerId: string
    readonly nextProviderId: string
    readonly signature: string
    readonly clearApiKey: boolean
    readonly provider: Record<string, unknown>
  }) => Promise<{ readonly providerId: string; readonly hasApiKey: boolean }>
  readonly deleteProvider: (input: {
    readonly providerId: string
    readonly signature: string
  }) => Promise<void>
  readonly readProviderApiKey: (
    providerId: string
  ) => Promise<{ readonly apiKey: string | null }>
  readonly getSettings: () => Promise<{
    readonly settings: PiSettingsDocument
    readonly signature: string
    readonly updatedAt: number
  }>
  readonly saveSettings: (input: {
    readonly signature: string
    readonly modelsSignature: string
    readonly settings: PiSettingsDocument
    readonly clearFields: readonly string[]
    readonly clearSubfields: readonly string[]
  }) => Promise<{
    readonly settings: PiSettingsDocument
    readonly signature: string
    readonly updatedAt: number
  }>
}

/** Pi SDK 运行时 Port（禁用模型网络拉取、拒绝 `!` 凭据命令、支持中止信号）。 */
export type PiModelRuntimePort = {
  readonly createRuntime: (options: {
    readonly allowModelNetwork: false
    readonly refreshOnCreate: false
  }) => Promise<{
    readonly hasModel: (providerId: string, modelId: string) => boolean
  }>
}

/** 后台任务运行器 Port：提交测速（按 provider/model 加锁）与 Lab 运行。 */
export type PiTaskRunnerPort = {
  readonly submitBenchmark: (input: {
    readonly requestId: string
    readonly providerId: string
    readonly modelId: string
    readonly thinkingLevel: PiThinkingLevel
    readonly timeoutMs: number
    readonly prompt: string
  }) => Promise<
    | { readonly kind: "completed"; readonly record: PiBenchmarkRecord }
    | { readonly kind: "accepted"; readonly taskId: string }
  >
  readonly submitLab: (input: {
    readonly requestId: string
    readonly mode: PiLabMode
    readonly providerId: string
    readonly modelId: string
    readonly sessionId?: string
    readonly prompt: string
    readonly systemPrompt: string
    readonly thinking: PiThinkingLevel
    readonly maxTokens: number
  }) => Promise<
    | { readonly kind: "completed"; readonly run: PiLabRunSummary }
    | { readonly kind: "accepted"; readonly taskId: string }
  >
  readonly cancelLabRun: (runId: string) => Promise<void>
  readonly clearLabSession: (sessionId: string) => Promise<void>
}

export type PiAuditEvent =
  | {
      readonly kind: "credential_command_rejected"
      readonly source: "models.json"
    }
  | {
      readonly kind: "default_reference_conflict"
      readonly providerId: string
      readonly reason: "default_provider" | "default_model"
    }
  | {
      readonly kind: "benchmark_stale_unknown"
      readonly requestId: string
      readonly elapsedMs: number
    }
  | {
      readonly kind: "lab_run_cancelled_unknown"
      readonly runId: string
    }
