/**
 * 进程管理页（Processes）状态机核心状态与事件类型（SSOT）。
 */

import type {
  KillResult,
  KillSummaryFeedback,
  MachineOverview,
  ProcessEntry,
  ProcessScope,
  ProcessSortKey,
} from "./protocol"

/**
 * 进程终止危险操作的三态互斥流程：
 * - `idle`：无待确认或执行中的终止请求
 * - `confirming`：二次确认弹窗打开，等待用户确认或取消
 * - `submitting`：已发送 `POST /api/processes/kill`，弹窗关闭但防重入锁激活（`killBusy = true`）
 */
export type TerminateFlow =
  | { readonly kind: "idle" }
  | {
      readonly kind: "confirming"
      readonly items: readonly ProcessEntry[]
      readonly force: boolean
    }
  | {
      readonly kind: "submitting"
      readonly items: readonly ProcessEntry[]
      readonly force: boolean
    }

export type TerminateFlowMode = TerminateFlow["kind"]

export type ProcessesState = {
  /** 首屏加载态：首次拉取未返回前为 true。 */
  readonly listLoading: boolean
  /** 后台或手动采样请求进行中标志。 */
  readonly listFetching: boolean
  readonly processes: readonly ProcessEntry[]
  readonly overview: MachineOverview | null
  readonly currentUser: string
  readonly listError: string | null
  /** 最近一次列表更新时间戳（毫秒），未更新时为 0。 */
  readonly updatedAtMs: number
  /** 前端秒级时钟（毫秒），用于计算「上次更新 N 秒前」与进程运行时长。 */
  readonly nowMs: number
  /** 范围筛选。 */
  readonly scope: ProcessScope
  /** 搜索关键词。 */
  readonly search: string
  /** 自动刷新开关（默认 true，间隔 2 秒）。 */
  readonly autoRefresh: boolean
  /** 顶部完整资源卡片展开开关（默认 false）。 */
  readonly resourcesOpen: boolean
  /** 表格排序列与方向（默认按 CPU 降序）。 */
  readonly sortKey: ProcessSortKey
  readonly sortDescending: boolean
  /** 用户勾选的 PID 列表（跨组件共享）。 */
  readonly checkedPids: readonly number[]
  /** 详情抽屉目标 PID（null 表示关闭）。 */
  readonly selectedPid: number | null
  /** 终止进程危险流状态（按 mode 分表）。 */
  readonly terminateFlow: TerminateFlow
  /** 最近一次终止操作的结构化反馈摘要（便于断言与 toast 投影）。 */
  readonly lastKillFeedback: KillSummaryFeedback | null
  /** 最近一次终止网络级异常文案。 */
  readonly lastKillError: string | null
  /** 主动请求重采样的单调序号。 */
  readonly refreshRequestSeq: number
}

export type ProcessesEvent =
  | { readonly type: "LIST_FETCH_START" }
  | {
      readonly type: "LIST_OK"
      readonly processes: readonly ProcessEntry[]
      readonly overview: MachineOverview
      readonly currentUser: string
      readonly updatedAtMs: number
    }
  | { readonly type: "LIST_ERR"; readonly message: string }
  | { readonly type: "TICK_CLOCK"; readonly nowMs: number }
  | { readonly type: "SET_SCOPE"; readonly scope: ProcessScope }
  | { readonly type: "SET_SEARCH"; readonly search: string }
  | { readonly type: "SET_AUTO_REFRESH"; readonly enabled: boolean }
  | { readonly type: "TOGGLE_AUTO_REFRESH" }
  | { readonly type: "REQUEST_REFRESH" }
  | { readonly type: "SET_RESOURCES_OPEN"; readonly open: boolean }
  | { readonly type: "TOGGLE_RESOURCES_OPEN" }
  | { readonly type: "SET_SORT"; readonly key: ProcessSortKey }
  | {
      readonly type: "TOGGLE_CHECKED"
      readonly pid: number
      readonly checked: boolean
    }
  | { readonly type: "SET_CHECKED_ALL_VISIBLE"; readonly checked: boolean }
  | { readonly type: "CLEAR_CHECKED" }
  | { readonly type: "SELECT_PROCESS"; readonly pid: number | null }
  | {
      readonly type: "REQUEST_TERMINATE"
      readonly pids: readonly number[]
      readonly force: boolean
    }
  | { readonly type: "CANCEL_TERMINATE" }
  | { readonly type: "CONFIRM_TERMINATE" }
  | { readonly type: "KILL_OK"; readonly results: readonly KillResult[] }
  | { readonly type: "KILL_ERR"; readonly message: string }
