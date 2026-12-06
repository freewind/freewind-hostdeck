/**
 * Tasks 模块纯函数状态机类型定义（SSOT）。
 * 严禁使用 interface / enum / any。
 */

import type { TaskKind, TaskRecordDto } from "./protocol"
import type { PendingRequestRecord, UnixMillis, UnixSeconds } from "./storage"

/** 任务中心抽屉模式（与 useHistoryOverlay 联动）。 */
export type TaskSheetMode = "closed" | "open"

export type TasksOverlay =
  | { readonly kind: "none" }
  | { readonly kind: "task_center_sheet"; readonly historyPushed: boolean }

export type InFlightAction = {
  readonly requestId: string
  readonly kind: TaskKind
  readonly target: string
  readonly startedAt: UnixMillis
}

export type TaskNotification = {
  readonly taskId: string
  readonly level: "success" | "warning" | "error"
  readonly message: string
}

export type TasksState = {
  readonly sheetMode: TaskSheetMode
  readonly overlay: TasksOverlay
  readonly authenticated: boolean
  readonly online: boolean
  readonly visible: boolean
  readonly activeTasks: readonly TaskRecordDto[]
  readonly recentTasks: readonly TaskRecordDto[]
  readonly recentStatus: "idle" | "loading" | "ready" | "error"
  readonly recentError: string | null
  /** 已持久化到 localStorage 的待核实请求（不含业务载荷，不做离线重放）。 */
  readonly pendingRequests: readonly PendingRequestRecord[]
  /** 当前正在发送中的写请求（防并发重入）。 */
  readonly inFlightAction: InFlightAction | null
  /** 202 受理后正在跟踪的后台任务标识。 */
  readonly watchingTaskId: string | null
  /** 恢复核实查询状态（对应 useTaskRecovery.verifying）。 */
  readonly recoveryStatus: "idle" | "verifying"
  /** 无法确认结果的待核实操作数量（404 / 查询失败 / status=unknown）。 */
  readonly unresolvedCount: number
  /** 已弹过终态通知的 taskId 队列（上限 500，保证单任务只提示一次）。 */
  readonly notifiedTaskIds: readonly string[]
  readonly lastNotification: TaskNotification | null
  /** 已触发业务域完成回调次数（仅 done / partial / failed 触发，unknown 不触发）。 */
  readonly completionCallbacksRun: number
}

export type TasksEvent =
  | { readonly type: "OPEN_SHEET" }
  | { readonly type: "CLOSE_SHEET" }
  | { readonly type: "HISTORY_POP_OVERLAY" }
  | { readonly type: "SET_AUTHENTICATED"; readonly authenticated: boolean }
  | { readonly type: "SET_ONLINE"; readonly online: boolean }
  | { readonly type: "SET_VISIBILITY"; readonly visible: boolean }
  | {
      readonly type: "SYNC_ACTIVE_TASKS"
      readonly tasks: readonly TaskRecordDto[]
    }
  | { readonly type: "RECENT_LOAD_START" }
  | {
      readonly type: "SYNC_RECENT_TASKS_OK"
      readonly tasks: readonly TaskRecordDto[]
    }
  | { readonly type: "SYNC_RECENT_TASKS_ERR"; readonly message: string }
  | {
      readonly type: "BEGIN_ACTION"
      readonly requestId: string
      readonly kind: TaskKind
      readonly target: string
      readonly startedAt: UnixMillis
      /** 模拟 localStorage 写入失败：失败时必须在发送前中止，不入 pendingRequests。 */
      readonly storageWritable?: boolean
    }
  | { readonly type: "ACTION_COMPLETED_FAST"; readonly requestId: string }
  | {
      readonly type: "ACTION_ACCEPTED"
      readonly requestId: string
      readonly taskId: string
      readonly kind: TaskKind
      readonly target: string
      readonly startedAt: UnixSeconds
    }
  | {
      readonly type: "ACTION_REJECTED_BEFORE_START"
      readonly requestId: string
    }
  | { readonly type: "ACTION_RESULT_UNKNOWN"; readonly requestId: string }
  | { readonly type: "START_RECOVERY" }
  | {
      readonly type: "RECOVERY_SYNC_TASK"
      readonly requestId: string
      readonly task: TaskRecordDto
    }
  | { readonly type: "RECOVERY_FINISH"; readonly unresolved: number }
  | { readonly type: "TASK_DETAIL_UPDATED"; readonly task: TaskRecordDto }
