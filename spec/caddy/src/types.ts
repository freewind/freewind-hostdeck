/**
 * Caddy 网关页面状态机类型定义：Tab / TaskStatus / Overlay / State / Event（SSOT）。
 *
 * 约定：
 * - 不在 State 中重复存储可派生的布尔值（如 ruleBusy、applyBusy、canApply），统一由 deriveCaddyView 推导。
 * - 所有对话框与二次确认弹窗纳入互斥的 CaddyOverlay 联合类型。
 */

import type {
  CaddyRule,
  CaddyRuleInput,
  CaddyRulesResponse,
  CaddyVersionSummary,
} from "./protocol"

export type CaddyTab = "rules" | "preview" | "versions"

export const CADDY_TABS: readonly CaddyTab[] = [
  "rules",
  "preview",
  "versions",
] as const

export type CaddyLoadStatus = "idle" | "loading" | "ready" | "error"

/** 快速数据库写动作（只改 caddy_rule，不碰 Caddyfile）。 */
export type CaddyRuleMutationStatus =
  | { readonly kind: "idle" }
  | { readonly kind: "creating" }
  | { readonly kind: "updating"; readonly ruleId: string }
  | {
      readonly kind: "toggling"
      readonly ruleId: string
      readonly targetEnabled: boolean
    }
  | { readonly kind: "deleting"; readonly ruleId: string }
  | { readonly kind: "importing" }

/**
 * 写配置文件并 reload 的受控任务状态（对应 caddy_config_apply，单锁 caddy:config）。
 * - submitting: HTTP 请求在途，尚未收到 200 或 202
 * - running_task: 收到 202 已受理，等待后台任务终结（受理不等于已生效）
 * - unknown: 请求超时/连接中断或任务核实失败，必须等待核实，禁止直接视为成功或盲重试
 */
export type CaddyApplyTaskStatus =
  | { readonly kind: "idle" }
  | {
      readonly kind: "submitting"
      readonly mode: "apply" | "restore"
      readonly requestId: string
      readonly versionId: string | null
    }
  | {
      readonly kind: "running_task"
      readonly mode: "apply" | "restore"
      readonly requestId: string
      readonly taskId: string
      readonly versionId: string | null
    }
  | {
      readonly kind: "unknown"
      readonly mode: "apply" | "restore"
      readonly requestId: string
      readonly versionId: string | null
      readonly message: string
    }

/** 互斥弹窗状态：同一时刻至多打开一个弹窗。 */
export type CaddyOverlay =
  | { readonly kind: "none" }
  | {
      readonly kind: "ruleForm"
      readonly mode: "create" | "edit"
      readonly editing: CaddyRule | null
      readonly formFailure: string | null
    }
  | {
      readonly kind: "disableRule"
      readonly target: CaddyRule
    }
  | {
      readonly kind: "deleteRule"
      readonly target: CaddyRule
    }
  | { readonly kind: "applyConfirm" }
  | {
      readonly kind: "restoreConfirm"
      readonly target: CaddyVersionSummary
    }

export type CaddyState = {
  /** PWA 联网状态；离线时全局禁用全部写入口。 */
  readonly online: boolean
  /** 当前分区（URL 参数 caddyTab）。 */
  readonly tab: CaddyTab
  readonly loadStatus: CaddyLoadStatus
  readonly loadError: string | null
  readonly fetching: boolean
  readonly data: CaddyRulesResponse | null
  readonly versionsLoadStatus: CaddyLoadStatus
  readonly versionsError: string | null
  readonly versions: readonly CaddyVersionSummary[]
  /** 规则搜索词：页面持有，切换分区不清空。 */
  readonly ruleSearch: string
  /** 外部规则折叠区展开状态，默认收起。 */
  readonly externalExpanded: boolean
  /** 列表动作、导入、应用或恢复的持续失败/未知原因。 */
  readonly actionFailure: string | null
  readonly ruleMutation: CaddyRuleMutationStatus
  readonly applyTask: CaddyApplyTaskStatus
  readonly overlay: CaddyOverlay
}

export type CaddyEvent =
  | { readonly type: "SET_ONLINE"; readonly online: boolean }
  | { readonly type: "SELECT_TAB"; readonly tab: CaddyTab }
  | { readonly type: "FETCH_RULES_START" }
  | { readonly type: "FETCH_RULES_OK"; readonly data: CaddyRulesResponse }
  | { readonly type: "FETCH_RULES_ERR"; readonly message: string }
  | { readonly type: "FETCH_VERSIONS_START" }
  | {
      readonly type: "FETCH_VERSIONS_OK"
      readonly versions: readonly CaddyVersionSummary[]
    }
  | { readonly type: "FETCH_VERSIONS_ERR"; readonly message: string }
  | { readonly type: "SET_RULE_SEARCH"; readonly search: string }
  | { readonly type: "TOGGLE_EXTERNAL_RULES"; readonly expanded?: boolean }
  | { readonly type: "CLEAR_ACTION_FAILURE" }
  | { readonly type: "OPEN_CREATE_RULE" }
  | { readonly type: "OPEN_EDIT_RULE"; readonly ruleId: string }
  | { readonly type: "SUBMIT_RULE_FORM"; readonly input: CaddyRuleInput }
  | { readonly type: "RULE_FORM_OK"; readonly data: CaddyRulesResponse }
  | { readonly type: "RULE_FORM_ERR"; readonly message: string }
  | { readonly type: "ENABLE_RULE_START"; readonly ruleId: string }
  | { readonly type: "OPEN_DISABLE_RULE"; readonly ruleId: string }
  | { readonly type: "CONFIRM_DISABLE_RULE" }
  | { readonly type: "OPEN_DELETE_RULE"; readonly ruleId: string }
  | { readonly type: "CONFIRM_DELETE_RULE" }
  | { readonly type: "IMPORT_RULES_START" }
  | { readonly type: "RULE_MUTATION_OK"; readonly data: CaddyRulesResponse }
  | { readonly type: "RULE_MUTATION_ERR"; readonly message: string }
  | { readonly type: "OPEN_APPLY_CONFIRM" }
  | { readonly type: "CONFIRM_APPLY"; readonly requestId: string }
  | { readonly type: "OPEN_RESTORE_CONFIRM"; readonly versionId: string }
  | { readonly type: "CONFIRM_RESTORE"; readonly requestId: string }
  | { readonly type: "APPLY_TASK_ACCEPTED"; readonly taskId: string }
  | {
      readonly type: "APPLY_TASK_OK"
      readonly data: CaddyRulesResponse
      readonly versions: readonly CaddyVersionSummary[]
    }
  | { readonly type: "APPLY_TASK_ERR"; readonly message: string }
  | { readonly type: "APPLY_TASK_UNKNOWN"; readonly message: string }
  | {
      readonly type: "RECONCILE_APPLY_OK"
      readonly data: CaddyRulesResponse
      readonly versions: readonly CaddyVersionSummary[]
    }
  | { readonly type: "CLOSE_OVERLAY" }
