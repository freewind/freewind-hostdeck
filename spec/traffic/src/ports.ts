/**
 * 流量监控页（Traffic）系统能力与外部 Ports（SSOT）。
 *
 * 将 macOS 采样命令、域级后台任务队列、进程信号发送、剪贴板、历史返回栈、
 * 响应式断点与可观测事件收口为纯类型契约。
 */

import type {
  KillProcessesBody,
  KillProcessesResponse,
  ParsedNettopRow,
  SnapshotMutationResult,
  SnapshotSaveResult,
  TrafficSortKey,
  TrafficTaskAccepted,
} from "./protocol"

/**
 * 1. `nettop` 流量采集 Port：
 *    执行 `/usr/bin/nettop -l 1 -P -x -J bytes_in,bytes_out -n`（maxBuffer 32MiB）。
 */
export type NettopCollectorPort = {
  readonly snapshotTraffic: () => Promise<readonly ParsedNettopRow[]>
}

export type ProcessDetails = {
  readonly pid: number
  readonly parentPid: number
  readonly command: string
  readonly parentName: string
}

/**
 * 2. 进程命令行与父进程采集 Port：
 *    执行 `/bin/ps -axo pid,ppid,command`（maxBuffer 32MiB）。
 *    注意：计算存活状态 `running` 时，采集失败必须显式返回 null，不可当成空集。
 */
export type ProcessInspectorPort = {
  readonly snapshotProcesses: () => Promise<ReadonlyMap<
    number,
    ProcessDetails
  > | null>
}

/**
 * 3. 进程端口关联采集 Port：
 *    按 128 PID 一批执行 `/usr/sbin/lsof -nP -iTCP -a -p <pids>`（timeout 5000ms）。
 *    lsof 退出码 1 且无信号/无超时/stderr 为空视为部分或无匹配，正常返回 stdout。
 */
export type PortInspectorPort = {
  readonly snapshotPorts: (
    pids: readonly number[],
    onProgress?: (done: number, total: number) => void
  ) => Promise<ReadonlyMap<number, readonly number[]>>
}

/** 4. 进程终止 Port（跳过 pid <= 1 与服务自身）。 */
export type ProcessKillerPort = {
  readonly killProcesses: (
    input: KillProcessesBody
  ) => Promise<KillProcessesResponse>
}

export type TaskExecutionOutcome<T> =
  | { readonly kind: "completed"; readonly body: T }
  | { readonly kind: "accepted"; readonly body: TrafficTaskAccepted }

/**
 * 5. 快照写任务执行 Port（共用 `target = "traffic:snapshots"` 域级互斥锁）：
 *    - 保存：`POST /api/traffic/snapshots`（201 或 202）
 *    - 合并：`PUT /api/traffic/snapshots/merge`（200 或 202）
 *    - 删除：`DELETE /api/traffic/snapshots`（200 或 202）
 */
export type TrafficSnapshotTaskPort = {
  readonly saveSnapshot: (
    requestId: string
  ) => Promise<TaskExecutionOutcome<SnapshotSaveResult>>
  readonly mergeSnapshots: (
    requestId: string,
    ids: readonly string[]
  ) => Promise<TaskExecutionOutcome<SnapshotMutationResult>>
  readonly deleteSnapshots: (
    requestId: string,
    ids: readonly string[]
  ) => Promise<TaskExecutionOutcome<SnapshotMutationResult>>
}

/** 6. 剪贴板复制 Port。 */
export type TrafficClipboardPort = {
  readonly writeText: (text: string) => Promise<void>
}

/** 7. 移动端系统返回键浮层优先级栈：确认弹窗 > 窄屏快照抽屉。 */
export type TrafficOverlayKind = "confirm_dialog" | "snapshot_drawer"

export type TrafficTelemetryEvent =
  | {
      readonly kind: "snapshot_selected"
      readonly ids: readonly string[]
      readonly additive: boolean
    }
  | { readonly kind: "ignore_proxy_changed"; readonly enabled: boolean }
  | {
      readonly kind: "sort_changed"
      readonly sortKey: TrafficSortKey
      readonly descending: boolean
    }
  | {
      readonly kind: "snapshot_write_requested"
      readonly action: "save" | "merge" | "delete"
      readonly requestId: string
    }
  | {
      readonly kind: "kill_requested"
      readonly label: string
      readonly pids: readonly number[]
    }

export type TrafficTelemetryPort = {
  readonly emit: (event: TrafficTelemetryEvent) => void
}
