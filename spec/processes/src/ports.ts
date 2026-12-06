/**
 * 进程管理页（Processes）系统能力抽象 Ports（SSOT）。
 *
 * 将 macOS 进程采样命令、信号发送、剪贴板、历史返回栈与可观测埋点
 * 收口为与平台和框架无关的纯类型契约。
 */

import type {
  KillProcessesResponse,
  MachineOverview,
  ProcessEntry,
  ProcessScope,
  ProcessSortKey,
} from "./protocol"

/**
 * 本机全量进程与资源概览采集 Port（只读，不产生写入副作用）：
 * - 全量进程：`/bin/ps -axo pid=,ppid=,user=,pcpu=,rss=,stat=,etime=,args=`
 *   与 `/bin/ps -axo pid=,comm=`（1500ms 缓存，结果按 CPU 降序）
 * - 线程数：`/bin/ps -axM -o pid=`（5000ms 缓存，逐行按 PID 聚合计数）
 * - 监听端口：复用 `collectListeningPorts()`（`lsof -nP -iTCP -sTCP:LISTEN -Fpcn`，5000ms 缓存，反转成 `pid -> 升序端口[]`）
 * - 整机概览：复用 `collectMachineOverview()`，保证卡片与进程列表来自同一次请求
 * - 当前登录用户：`os.userInfo().username`，用于「我的进程 / 系统进程」范围过滤与权限提示
 */
export type ProcessesCollectorPort = {
  readonly collectProcesses: () => Promise<readonly ProcessEntry[]>
  readonly collectMachineOverview: () => Promise<MachineOverview>
  readonly getCurrentUser: () => string
}

/**
 * 进程信号发送 Port（受控危险写操作）：
 * - 服务自身 `process.pid` 与 `pid <= 1` 直接跳过，回传 `succeeded: false` 与「该进程受保护，不能结束」
 * - 其余目标按 `force ? "SIGKILL" : "SIGTERM"` 调用 `process.kill(pid, signal)`
 * - 权限不足（EPERM）或进程已不存在（ESRCH）等错误按进程逐条回传，不向调用方抛异常中断批次
 */
export type ProcessSignalPort = {
  readonly killProcesses: (
    pids: readonly number[],
    force: boolean
  ) => KillProcessesResponse
}

/** 剪贴板写入 Port：行操作菜单「复制 PID」。 */
export type ProcessesClipboardPort = {
  readonly writeText: (text: string) => Promise<void>
}

/**
 * 窄屏 / PWA 浮层返回管理 Port：
 * 详情抽屉（ProcessDetailSheet）与终止确认弹窗（TerminateConfirmDialog）
 * 接入统一 history overlay，系统返回键优先关闭最顶层浮层而非直接离开页面。
 */
export type ProcessesHistoryOverlayPort = {
  readonly pushOverlay: (id: "detail_sheet" | "terminate_dialog") => void
  readonly popOverlay: (id: "detail_sheet" | "terminate_dialog") => void
}

export type ProcessesTelemetryEvent =
  | { readonly kind: "scope_changed"; readonly scope: ProcessScope }
  | { readonly kind: "auto_refresh_toggled"; readonly enabled: boolean }
  | { readonly kind: "manual_refresh_requested" }
  | {
      readonly kind: "sort_changed"
      readonly sortKey: ProcessSortKey
      readonly descending: boolean
    }
  | {
      readonly kind: "terminate_requested"
      readonly pids: readonly number[]
      readonly force: boolean
    }
  | {
      readonly kind: "terminate_completed"
      readonly force: boolean
      readonly succeededCount: number
      readonly failedCount: number
    }
  | { readonly kind: "terminate_failed"; readonly message: string }
  | { readonly kind: "list_load_failed"; readonly message: string }

export type ProcessesTelemetryPort = {
  readonly emit: (event: ProcessesTelemetryEvent) => void
}
