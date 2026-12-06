/**
 * 系统服务页面纯函数状态机类型定义：State / Overlay / Event（SSOT）。
 *
 * 约定：
 * - 全部使用 `type`，禁止 `interface`。
 * - 不存储可派生字段（如 stats、filtered、duplicateCount、isPending、confirmIsDuplicateLabel）。
 * - 危险确认弹窗（confirmAction）与右侧排障抽屉（inspected）分离建模：
 *   允许在抽屉内部点击「停止/重启/卸载/禁用」打开确认对话框；卸载当前抽屉服务成功后自动关闭抽屉。
 */

import type {
  InspectorTab,
  ScopeFilter,
  ServiceAction,
  ServiceActionName,
  ServiceDomain,
  ServiceLogStream,
  ServiceLogsResponse,
  ServiceSortBy,
  SkippedPlist,
  StateFilter,
  SystemService,
} from "./protocol"

export type LoadStatus = "idle" | "loading" | "ready" | "error"

export type InspectedServiceTarget = {
  readonly filePath: string
  readonly label: string
  readonly domain: ServiceDomain
  readonly tab: InspectorTab
}

export type ServiceLogsPaneState = {
  readonly stream: ServiceLogStream
  readonly filter: string
  readonly status: LoadStatus
  readonly data: ServiceLogsResponse | null
  readonly error: string | null
}

export type ServiceActionStatus =
  | { readonly kind: "idle" }
  | {
      readonly kind: "submitting"
      readonly requestId: string
      readonly action: ServiceActionName
      readonly label: string
      readonly domain: ServiceDomain
      readonly filePath: string
    }
  | {
      readonly kind: "running_task"
      readonly requestId: string
      readonly taskId: string
      readonly action: ServiceActionName
      readonly label: string
      readonly domain: ServiceDomain
      readonly filePath: string
    }
  | {
      readonly kind: "unknown"
      readonly requestId: string
      readonly action: ServiceActionName
      readonly label: string
      readonly domain: ServiceDomain
      readonly filePath: string
      readonly message: string
    }

export type SystemServicesOverlay =
  | { readonly kind: "none" }
  | {
      readonly kind: "confirmAction"
      readonly action: ServiceAction
      readonly label: string
      readonly domain: ServiceDomain
      readonly filePath: string
      readonly submitting: boolean
    }

export type SystemServicesState = {
  readonly loadStatus: LoadStatus
  readonly fetching: boolean
  readonly loadError: string | null
  readonly services: readonly SystemService[]
  readonly skipped: readonly SkippedPlist[]
  readonly keyword: string
  readonly stateFilter: StateFilter
  readonly scopeFilter: ScopeFilter
  readonly sortBy: ServiceSortBy
  readonly inspected: InspectedServiceTarget | null
  readonly logs: ServiceLogsPaneState
  readonly actionStatus: ServiceActionStatus
  readonly lastActionError: string | null
  readonly lastActionMessage: string | null
  readonly overlay: SystemServicesOverlay
}

export type SystemServicesEvent =
  | { readonly type: "FETCH_SERVICES_START" }
  | {
      readonly type: "FETCH_SERVICES_OK"
      readonly services: readonly SystemService[]
      readonly skipped: readonly SkippedPlist[]
    }
  | { readonly type: "FETCH_SERVICES_ERR"; readonly message: string }
  | { readonly type: "SET_KEYWORD"; readonly keyword: string }
  | { readonly type: "SET_STATE_FILTER"; readonly filter: StateFilter }
  | { readonly type: "SET_SCOPE_FILTER"; readonly filter: ScopeFilter }
  | { readonly type: "SET_SORT_BY"; readonly sortBy: ServiceSortBy }
  | {
      readonly type: "OPEN_INSPECTOR"
      readonly filePath: string
      readonly tab?: InspectorTab
    }
  | { readonly type: "SET_INSPECTOR_TAB"; readonly tab: InspectorTab }
  | { readonly type: "CLOSE_INSPECTOR" }
  | { readonly type: "SET_LOGS_STREAM"; readonly stream: ServiceLogStream }
  | { readonly type: "SET_LOGS_FILTER"; readonly filter: string }
  | { readonly type: "FETCH_LOGS_START" }
  | { readonly type: "FETCH_LOGS_OK"; readonly response: ServiceLogsResponse }
  | { readonly type: "FETCH_LOGS_ERR"; readonly message: string }
  | {
      readonly type: "REQUEST_SERVICE_ACTION"
      readonly action: ServiceAction
      readonly filePath: string
      readonly requestId?: string
    }
  | {
      readonly type: "REQUEST_REVEAL"
      readonly filePath: string
      readonly requestId: string
    }
  | { readonly type: "CONFIRM_ACTION"; readonly requestId: string }
  | { readonly type: "CANCEL_CONFIRM" }
  | { readonly type: "ACTION_OK"; readonly message: string }
  | { readonly type: "ACTION_ACCEPTED"; readonly taskId: string }
  | { readonly type: "ACTION_ERR"; readonly message: string }
  | { readonly type: "ACTION_UNKNOWN"; readonly message: string }
  | { readonly type: "RECONCILE_TASK_OK"; readonly message: string }
  | { readonly type: "RECONCILE_TASK_ERR"; readonly message: string }
