/**
 * 进程管理页（Processes）无副作用视图派生函数（SSOT）。
 *
 * 所有展示态、轮询间隔、筛选排序、勾选合计、资源详情卡、详情抽屉与终止确认弹窗
 * 统一由此纯函数从权威状态推导。
 */

import {
  averageCoreUsage,
  computePeakMemoryBytes,
  filterProcesses,
  formatProcessDuration,
  PROCESSES_LIMITS,
  type ProcessEntry,
  type ProcessSortKey,
  sortProcesses,
  toPercent,
} from "./protocol"
import type { ProcessesState } from "./types"

export type ProcessesView = {
  readonly polling: {
    readonly autoRefresh: boolean
    readonly intervalMs: number | null
  }
  readonly PageHeaderRegion: {
    readonly loading: boolean
  }
  readonly AutoRefreshToggle: {
    readonly pressed: boolean
    readonly label: "自动刷新" | "已暂停"
  }
  readonly ResourceSummaryBar: {
    readonly loading: boolean
    readonly cpuAveragePercent: number | null
    readonly memoryUsedPercent: number | null
    readonly primaryDiskPercent: number | null
    readonly secondsSinceUpdate: number
    readonly totalCount: number
    readonly filteredCount: number
    readonly threadCount: number
    readonly fetching: boolean
    readonly error: string | null
  }
  readonly ResourcesCollapsibleTrigger: {
    readonly open: boolean
    readonly label: "收起资源详情" | "资源详情"
  }
  readonly ResourcesCollapsiblePanel: {
    readonly open: boolean
  }
  readonly ResourcesSkeletonGrid: {
    readonly visible: boolean
  }
  readonly ProcessOverviewCards: {
    readonly visible: boolean
    readonly cpuTotalPercent: number
    readonly memoryWarning: boolean
    readonly primaryDiskUsedPercent: number
    readonly extraDiskCount: number
    readonly downloadBarPercent: number
    readonly uploadBarPercent: number
    readonly uptimeText: string | null
  }
  readonly ProcessTable: {
    readonly sortKey: ProcessSortKey
    readonly descending: boolean
    readonly rows: readonly ProcessEntry[]
    readonly peakMemoryBytes: number
    readonly hotPids: readonly number[]
    readonly allVisibleChecked: boolean
    readonly emptyVisible: boolean
  }
  readonly BatchActionBar: {
    readonly visible: boolean
    readonly checkedCount: number
    readonly totalCpu: number
    readonly totalMemoryBytes: number
  }
  readonly ProcessDetailSheet: {
    readonly open: boolean
    readonly selected: ProcessEntry | null
    readonly parent: ProcessEntry | null
    readonly children: readonly ProcessEntry[]
    readonly ownedByCurrentUser: boolean
    readonly permissionNotice: string | null
  }
  readonly TerminateConfirmDialog: {
    readonly open: boolean
    readonly killBusy: boolean
    readonly confirmDisabled: boolean
    readonly signal: "SIGTERM" | "SIGKILL" | null
    readonly title: string | null
    readonly confirmLabel: "强制结束" | "结束进程" | null
    readonly targetPids: readonly number[]
  }
}

export const deriveProcessesView = (state: ProcessesState): ProcessesView => {
  const filtered = filterProcesses(
    state.processes,
    state.scope,
    state.search,
    state.currentUser
  )
  const sortedRows = sortProcesses(
    filtered,
    state.sortKey,
    state.sortDescending
  )
  const peakMemoryBytes = computePeakMemoryBytes(state.processes)
  const threadCount = state.processes.reduce(
    (sum, item) => sum + (item.threads ?? 0),
    0
  )

  const checkedSet = new Set(state.checkedPids)
  const checkedProcesses = state.processes.filter((item) =>
    checkedSet.has(item.pid)
  )
  const allVisibleChecked =
    sortedRows.length > 0 &&
    sortedRows.every((item) => checkedSet.has(item.pid))

  const selected =
    state.selectedPid === null
      ? null
      : (state.processes.find((item) => item.pid === state.selectedPid) ?? null)
  const parent =
    selected === null
      ? null
      : (state.processes.find((item) => item.pid === selected.ppid) ?? null)
  const children =
    selected === null
      ? []
      : state.processes.filter((item) => item.ppid === selected.pid)
  const ownedByCurrentUser =
    selected !== null && selected.user === state.currentUser

  const overview = state.overview
  const cpuTotalPercent =
    overview !== null ? averageCoreUsage(overview.cpu.coreUsage) : 0
  const memoryRatio =
    overview !== null && overview.memory.total > 0
      ? overview.memory.used / overview.memory.total
      : 0
  const primaryDisk = overview?.disk[0] ?? null
  const primaryDiskPercent =
    primaryDisk !== null && primaryDisk.total > 0
      ? toPercent(primaryDisk.used / primaryDisk.total)
      : 0

  const confirming =
    state.terminateFlow.kind === "confirming" ? state.terminateFlow : null
  const killBusy = state.terminateFlow.kind === "submitting"

  const confirmTitle =
    confirming === null
      ? null
      : confirming.items.length === 1
        ? `结束 ${confirming.items[0]?.name ?? ""}？`
        : `结束所选的 ${confirming.items.length} 个进程？`

  return {
    polling: {
      autoRefresh: state.autoRefresh,
      intervalMs: state.autoRefresh ? PROCESSES_LIMITS.refreshIntervalMs : null,
    },
    PageHeaderRegion: {
      loading: state.listLoading,
    },
    AutoRefreshToggle: {
      pressed: state.autoRefresh,
      label: state.autoRefresh ? "自动刷新" : "已暂停",
    },
    ResourceSummaryBar: {
      loading: overview === null,
      cpuAveragePercent: overview !== null ? cpuTotalPercent : null,
      memoryUsedPercent: overview !== null ? toPercent(memoryRatio) : null,
      primaryDiskPercent: primaryDisk !== null ? primaryDiskPercent : null,
      secondsSinceUpdate: Math.max(
        0,
        Math.round((state.nowMs - state.updatedAtMs) / 1000)
      ),
      totalCount: state.processes.length,
      filteredCount: filtered.length,
      threadCount,
      fetching: state.listFetching,
      error: state.listError,
    },
    ResourcesCollapsibleTrigger: {
      open: state.resourcesOpen,
      label: state.resourcesOpen ? "收起资源详情" : "资源详情",
    },
    ResourcesCollapsiblePanel: {
      open: state.resourcesOpen,
    },
    ResourcesSkeletonGrid: {
      visible: state.resourcesOpen && overview === null,
    },
    ProcessOverviewCards: {
      visible: state.resourcesOpen && overview !== null,
      cpuTotalPercent,
      memoryWarning:
        overview !== null && memoryRatio >= PROCESSES_LIMITS.memoryWarningRatio,
      primaryDiskUsedPercent: primaryDiskPercent,
      extraDiskCount:
        overview !== null && overview.disk.length > 1
          ? overview.disk.length - 1
          : 0,
      downloadBarPercent:
        overview !== null
          ? toPercent(
              overview.network.downloadRate /
                PROCESSES_LIMITS.networkFullScaleBytesPerSec
            )
          : 0,
      uploadBarPercent:
        overview !== null
          ? toPercent(
              overview.network.uploadRate /
                PROCESSES_LIMITS.networkFullScaleBytesPerSec
            )
          : 0,
      uptimeText:
        overview !== null
          ? formatProcessDuration(overview.system.uptimeSeconds)
          : null,
    },
    ProcessTable: {
      sortKey: state.sortKey,
      descending: state.sortDescending,
      rows: sortedRows,
      peakMemoryBytes,
      hotPids: sortedRows
        .filter((item) => item.cpu >= PROCESSES_LIMITS.hotCpuThreshold)
        .map((item) => item.pid),
      allVisibleChecked,
      emptyVisible: sortedRows.length === 0 && !state.listLoading,
    },
    BatchActionBar: {
      visible: checkedProcesses.length > 0,
      checkedCount: checkedProcesses.length,
      totalCpu: checkedProcesses.reduce((sum, item) => sum + item.cpu, 0),
      totalMemoryBytes: checkedProcesses.reduce(
        (sum, item) => sum + item.memoryBytes,
        0
      ),
    },
    ProcessDetailSheet: {
      open: selected !== null,
      selected,
      parent,
      children,
      ownedByCurrentUser,
      permissionNotice:
        selected === null
          ? null
          : ownedByCurrentUser
            ? "结束前请确认进程不需要保存数据"
            : "系统进程，需要管理员权限",
    },
    TerminateConfirmDialog: {
      open: confirming !== null,
      killBusy,
      confirmDisabled: killBusy,
      signal:
        confirming !== null ? (confirming.force ? "SIGKILL" : "SIGTERM") : null,
      title: confirmTitle,
      confirmLabel:
        confirming !== null
          ? confirming.force
            ? "强制结束"
            : "结束进程"
          : null,
      targetPids: confirming ? confirming.items.map((item) => item.pid) : [],
    },
  }
}
