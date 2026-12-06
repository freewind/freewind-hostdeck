/**
 * Tasks 模块外部能力抽象 Ports（SSOT）。
 *
 * 将 SQLite 任务存储、受控子进程执行器、数据库恢复维护屏障、
 * 前端只读查询、localStorage 待核实存储、按 kind 完成回调注册表、
 * PWA 恢复/历史栈/更新保护及可观测埋点收口为纯类型契约。
 */

import type {
  TaskKind,
  TaskListQueryDto,
  TaskListResponseDto,
  TaskProgressDto,
  TaskRecordDto,
  WorkerJobDto,
} from "./protocol"
import type {
  DbTaskRecordRow,
  PendingRequestRecord,
  TaskStatus,
  TerminalTaskStatus,
  UnixSeconds,
} from "./storage"

export type TaskFinishInput = {
  readonly status: TerminalTaskStatus
  readonly result: unknown
  readonly message: string | null
  readonly error: string | null
  readonly finishedAt: UnixSeconds
  readonly errorStatus?: number
}

/** 服务端任务存储 Port（父进程独占写，对齐 src/server/common/tasks/store.ts）。 */
export type TaskStorePort = {
  readonly insert: (row: {
    readonly id: string
    readonly requestId: string | null
    readonly requestFingerprint: string | null
    readonly kind: string
    readonly target: string
    readonly lockTarget?: string
    readonly startedAt: UnixSeconds
    readonly ownerPid?: number
  }) => void
  readonly get: (id: string) => DbTaskRecordRow | null
  readonly findByRequestId: (requestId: string) => DbTaskRecordRow | null
  readonly findActive: (lockTarget: string) => DbTaskRecordRow | null
  readonly list: (filter: {
    readonly statuses: readonly TaskStatus[]
    readonly kinds?: readonly string[]
    readonly requestId?: string
    readonly limit: number
    readonly offset: number
  }) => { readonly rows: readonly DbTaskRecordRow[]; readonly total: number }
  readonly updateProgress: (
    id: string,
    progressJson: string,
    updatedAt: UnixSeconds
  ) => boolean
  readonly finish: (id: string, finish: TaskFinishInput) => boolean
  readonly markInterrupted: (
    updatedAt: UnixSeconds,
    isAlive?: (pid: number) => boolean
  ) => number
  readonly pruneFinished: (keep: number) => void
}

export type WorkerRunOutcome = {
  readonly result: unknown
  readonly message: string | null
  readonly error?: string | null
  readonly status: "done" | "partial" | "unknown"
}

/**
 * 后台受控子进程宿主 Port（对齐 src/server/common/tasks/worker-host.ts）：
 * - 并发上限由 maxConcurrency=4 串行排队；
 * - 未能启动（child.pid === undefined）归类 failed；
 * - 异常退出、无结果、协议畸形或收到 AbortSignal（SIGTERM -> 2000ms -> SIGKILL）一律归类 unknown。
 */
export type TaskWorkerHostPort = {
  readonly execute: (
    job: WorkerJobDto,
    context: {
      readonly onProgress: (progress: TaskProgressDto) => void
      readonly aborted: () => boolean
      readonly onAbort: (handler: () => void) => () => void
    }
  ) => Promise<WorkerRunOutcome>
}

/** 子进程启动前的数据库恢复维护屏障 Port（对齐 src/server/task-worker.ts）。 */
export type DatabaseMaintenanceBarrierPort = {
  readonly assertRestoreBarrierOpen: () => void
  readonly registerDatabaseUser: (name: "task-worker") => {
    readonly unregister: () => void
  }
}

/** 客户端只读任务查询 Port（对齐 src/shared/client-api/tasks.ts）。 */
export type TaskApiPort = {
  readonly fetchTasks: (query: TaskListQueryDto) => Promise<TaskListResponseDto>
  readonly fetchActiveTasks: () => Promise<TaskListResponseDto>
  readonly fetchTask: (id: string) => Promise<TaskRecordDto>
  readonly fetchTaskByRequestId: (
    requestId: string
  ) => Promise<TaskRecordDto | null>
}

/** 客户端 localStorage 待核实记录 Port（对齐 pending-requests.ts）。 */
export type PendingRequestStoragePort = {
  readonly list: () => readonly PendingRequestRecord[]
  /** 写入失败必须抛错以阻断写请求发送。 */
  readonly remember: (
    request: PendingRequestRecord
  ) => readonly PendingRequestRecord[]
  readonly forget: (match: {
    readonly requestId?: string
    readonly taskId?: string
  }) => readonly PendingRequestRecord[]
  readonly clear: () => void
  readonly subscribeStorage: (listener: () => void) => () => void
}

/** 各业务域按 kind 注册完成回调与终态提示去重 Port（对齐 completion.ts）。 */
export type TaskCompletionRegistryPort = {
  readonly register: (
    kind: TaskKind,
    handler: (task: TaskRecordDto) => void | Promise<void>
  ) => void
  readonly run: (task: TaskRecordDto) => Promise<void>
  readonly markNotified: (taskId: string) => boolean
  readonly notifyTerminal: (task: TaskRecordDto) => void
}

/**
 * PWA 生命周期、浮层返回栈与更新保护 Port（对齐 use-pwa-status.ts / use-history-overlay.ts）：
 * - 在存在进行中写请求、mutation 或未决待核实记录时，必须阻止 Service Worker SKIP_WAITING 刷新。
 * - 窄屏打开任务 Sheet 时压入历史栈条目，系统返回优先关闭浮层而非退出页面。
 */
export type TaskLifecyclePort = {
  readonly subscribeOnline: (listener: (online: boolean) => void) => () => void
  readonly subscribeVisibility: (
    listener: (visible: boolean) => void
  ) => () => void
  readonly pushHistoryOverlay: (overlayId: string) => void
  readonly popHistoryOverlay: (overlayId: string) => void
  readonly isPwaUpdateBlocked: () => boolean
}

export type TaskTelemetryEvent =
  | {
      readonly kind: "task_registered"
      readonly taskId: string
      readonly taskKind: string
      readonly lockTarget: string
    }
  | {
      readonly kind: "task_threshold_accepted"
      readonly taskId: string
      readonly taskKind: string
    }
  | {
      readonly kind: "task_terminal"
      readonly taskId: string
      readonly status: TerminalTaskStatus
    }
  | {
      readonly kind: "tasks_recovered_interrupted"
      readonly count: number
    }
  | {
      readonly kind: "client_recovery_checked"
      readonly pendingCount: number
      readonly unresolvedCount: number
    }
  | {
      readonly kind: "task_row_corrupted_skipped"
      readonly taskId: string
    }

export type TaskTelemetryPort = {
  readonly emit: (event: TaskTelemetryEvent) => void
}
