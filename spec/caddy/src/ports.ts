/**
 * Caddy 网关模块外部系统能力抽象 Ports 与可观测性契约（SSOT）。
 */

import type {
  CaddyApplyResult,
  CaddyApplyStatus,
  CaddyRule,
  CaddyRuleImportResult,
  CaddyRuleInput,
} from "./protocol"
import type { UnixMillis, UnixSeconds } from "./storage"

export type CaddyTargets = {
  readonly configFile: string
  readonly binaryPath: string
  readonly adminUrl: string
  readonly launchdLabel: string
}

/**
 * 只读探测端口：
 * - isProcessRunning：读取 launchd user 域运行状态，读不到降级为 false。
 * - readVersion：执行 `caddy version`（3s 超时），失败降级为 null。
 * - isAdminReachable：用不带 Origin 头的 HTTP GET 请求 `<adminUrl>/config/`（2s 超时），HTTP 200 为 true。
 */
export type CaddyProbesPort = {
  readonly isProcessRunning: (label: string) => Promise<boolean>
  readonly readVersion: (binaryPath: string) => Promise<string | null>
  readonly isAdminReachable: (adminUrl: string) => Promise<boolean>
}

export type CaddyCommandResult = {
  readonly ok: boolean
  readonly timedOut: boolean
  readonly firstLine: string
}

/**
 * Caddy CLI 子进程端口：
 * - validate：`caddy validate --config <tempFile> --adapter caddyfile`（15s）
 * - reload：`caddy reload --config <configFile> --adapter caddyfile`（30s）
 */
export type CaddyCommandsPort = {
  readonly validate: (configFile: string) => Promise<CaddyCommandResult>
  readonly reload: (configFile: string) => Promise<CaddyCommandResult>
}

/**
 * Caddy 运行配置核实端口：
 * - 不带 Origin 头请求 `<adminUrl>/config/`（5s 超时）并解析 JSON，递归核实 dial/host/path。
 */
export type CaddyAdminConfigPort = {
  readonly readRunningConfig: (adminUrl: string) => Promise<unknown>
}

/**
 * Caddyfile 读写与备份端口：
 * - readConfigText：ENOENT->404、EACCES/EPERM->403，绝不回空串。
 * - writeBackup：写入 `<yyyyMMddHHmmss>-Caddyfile` 并仅保留最近 20 份。
 * - atomicWrite：同目录临时文件 + 继承原权限位 + rename。
 * - restoreFromBackup：从指定备份文件原子还原。
 */
export type CaddyFileBackupPort = {
  readonly readConfigText: (filePath: string) => Promise<string>
  readonly writeBackup: (backupDir: string, text: string) => Promise<string>
  readonly atomicWrite: (target: string, content: string) => Promise<void>
  readonly restoreFromBackup: (
    target: string,
    backupFile: string
  ) => Promise<void>
}

export type CaddyApplyRecord = {
  readonly id: string
  readonly appliedAt: UnixSeconds
  readonly status: CaddyApplyStatus
  readonly message: string
  readonly rules: readonly CaddyRule[]
  readonly generatedText: string
  readonly configFingerprint: string
  readonly runningFingerprint: string | null
}

/** SQLite 存储端口（caddy_rule 与 caddy_apply）。 */
export type CaddyStorePort = {
  readonly listRules: () => readonly CaddyRule[]
  readonly findRule: (id: string) => CaddyRule | null
  readonly createRule: (input: CaddyRuleInput) => CaddyRule
  readonly updateRule: (id: string, input: CaddyRuleInput) => CaddyRule | null
  readonly deleteRule: (id: string) => boolean
  readonly importRules: (
    inputs: readonly CaddyRuleInput[]
  ) => CaddyRuleImportResult
  readonly replaceAllRules: (rules: readonly CaddyRule[]) => void
  readonly insertApplyRecord: (record: CaddyApplyRecord) => void
  readonly listApplyRecords: () => readonly CaddyApplyRecord[]
  readonly findApplyRecord: (id: string) => CaddyApplyRecord | null
  readonly latestApplyRecord: () => CaddyApplyRecord | null
}

export type CaddyApplySubmitOutcome =
  | { readonly kind: "completed"; readonly result: CaddyApplyResult }
  | {
      readonly kind: "accepted"
      readonly taskId: string
      readonly startedAt: UnixMillis
    }
  | {
      readonly kind: "rejected"
      readonly status: 400 | 404 | 409
      readonly message: string
    }

/**
 * 统一任务运行器端口（kind = "caddy_config_apply"，target & lockTarget = "caddy:config"）。
 */
export type CaddyTaskRuntimePort = {
  readonly submitApply: (
    requestId: string,
    expectedSignature: string
  ) => Promise<CaddyApplySubmitOutcome>
  readonly submitRestore: (
    requestId: string,
    versionId: string
  ) => Promise<CaddyApplySubmitOutcome>
}

export type CaddyAuditEvent =
  | {
      readonly kind: "caddy.apply.finished"
      readonly mode: "apply" | "restore"
      readonly versionId: string
      readonly status: CaddyApplyStatus
      readonly verified: boolean
      readonly ruleCount: number
      readonly at: UnixMillis
    }
  | {
      readonly kind: "caddy.apply.restored_backup"
      readonly backupFile: string
      readonly reason: string
      readonly at: UnixMillis
    }
  | {
      readonly kind: "caddy.rules.imported"
      readonly imported: number
      readonly skipped: number
      readonly at: UnixMillis
    }

export type CaddyObservabilityPort = {
  readonly emit: (event: CaddyAuditEvent) => void
}
