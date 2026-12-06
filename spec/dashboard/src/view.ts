/**
 * 概览页（Dashboard）无副作用视图派生函数（SSOT）。
 *
 * 所有展示态、轮询间隔、内存压力、排序结果与端口摘要截断统一由此推导。
 */

import {
  clampPercentRatio,
  DASHBOARD_LIMITS,
  describeMemoryPressure,
  formatDashboardDuration,
  isSwapTight,
  type MemoryPressure,
  overviewPollMs,
  type PortInfo,
  type ProcessInfo,
  type ProcessSortKey,
  slicePortSummary,
  sortDashboardProcesses,
} from "./protocol"
import type { DashboardState } from "./types"

export type DashboardView = {
  readonly polling: {
    readonly paused: boolean
    readonly overviewIntervalMs: number | null
    readonly processesIntervalMs: number | null
    readonly portsIntervalMs: number | null
  }
  readonly PageHeaderRegion: {
    readonly loading: boolean
  }
  readonly RefreshStatusText: {
    readonly mode: "paused" | "ready" | "loading"
    readonly refreshIntervalSeconds: number | null
    readonly sampledAt: number | null
  }
  readonly PauseRefreshButton: {
    readonly paused: boolean
    readonly label: "继续刷新" | "暂停刷新"
  }
  readonly ErrorAlertBanner: {
    readonly visible: boolean
    readonly message: string | null
  }
  readonly HostInfoBar: {
    readonly loading: boolean
    readonly hostname: string | null
    readonly uptimeText: string | null
  }
  readonly MetricsSkeletonGrid: {
    readonly visible: boolean
  }
  readonly CpuMetricCard: {
    readonly visible: boolean
    readonly primaryLoad: number | null
    readonly coreCount: number
  }
  readonly MemoryMetricCard: {
    readonly visible: boolean
    readonly pressure: MemoryPressure | null
    readonly usedPercent: number
    readonly swapTight: boolean
  }
  readonly DiskMetricCard: {
    readonly visible: boolean
    readonly primaryUsedPercent: number
    readonly volumeCount: number
  }
  readonly NetworkMetricCard: {
    readonly visible: boolean
    readonly interfaceName: string | null
  }
  readonly TopProcessesTable: {
    readonly sortKey: ProcessSortKey
    readonly descending: boolean
    readonly rows: readonly ProcessInfo[]
    readonly count: number
    readonly empty: boolean
  }
  readonly ListeningPortsTable: {
    readonly summaryRows: readonly PortInfo[]
    readonly totalCount: number
    readonly truncated: boolean
    readonly empty: boolean
  }
}

export const deriveDashboardView = (state: DashboardState): DashboardView => {
  const paused = state.refreshMode === "paused"
  const overview = state.overview
  const combinedError =
    state.overviewError ?? state.processesError ?? state.portsError
  const sortedProcesses = sortDashboardProcesses(
    state.processes,
    state.processSortKey,
    state.processDescending
  )
  const summaryPorts = slicePortSummary(
    state.ports,
    DASHBOARD_LIMITS.portSummaryLimit
  )
  const primaryDisk = overview?.disk[0] ?? null

  return {
    polling: {
      paused,
      overviewIntervalMs: paused
        ? null
        : overviewPollMs(overview?.refreshIntervalSeconds),
      processesIntervalMs: paused ? null : DASHBOARD_LIMITS.processesPollMs,
      portsIntervalMs: paused ? null : DASHBOARD_LIMITS.portsPollMs,
    },
    PageHeaderRegion: {
      loading: state.overviewPending,
    },
    RefreshStatusText: {
      mode: paused ? "paused" : overview !== null ? "ready" : "loading",
      refreshIntervalSeconds: overview?.refreshIntervalSeconds ?? null,
      sampledAt: overview?.sampledAt ?? null,
    },
    PauseRefreshButton: {
      paused,
      label: paused ? "继续刷新" : "暂停刷新",
    },
    ErrorAlertBanner: {
      visible: combinedError !== null,
      message: combinedError,
    },
    HostInfoBar: {
      loading: overview === null,
      hostname: overview?.system.hostname ?? null,
      uptimeText:
        overview !== null
          ? formatDashboardDuration(overview.system.uptimeSeconds)
          : null,
    },
    MetricsSkeletonGrid: {
      visible: overview === null,
    },
    CpuMetricCard: {
      visible: overview !== null,
      primaryLoad: overview?.cpu.loadAverage[0] ?? null,
      coreCount: overview?.cpu.coreCount ?? 0,
    },
    MemoryMetricCard: {
      visible: overview !== null,
      pressure:
        overview !== null ? describeMemoryPressure(overview.memory) : null,
      usedPercent:
        overview !== null
          ? clampPercentRatio(overview.memory.used, overview.memory.total)
          : 0,
      swapTight:
        overview !== null
          ? isSwapTight(overview.memory.swapUsed, overview.memory.swapTotal)
          : false,
    },
    DiskMetricCard: {
      visible: overview !== null,
      primaryUsedPercent:
        primaryDisk !== null
          ? clampPercentRatio(primaryDisk.used, primaryDisk.total)
          : 0,
      volumeCount: overview?.disk.length ?? 0,
    },
    NetworkMetricCard: {
      visible: overview !== null,
      interfaceName: overview?.network.interfaceName ?? null,
    },
    TopProcessesTable: {
      sortKey: state.processSortKey,
      descending: state.processDescending,
      rows: sortedProcesses,
      count: sortedProcesses.length,
      empty: sortedProcesses.length === 0,
    },
    ListeningPortsTable: {
      summaryRows: summaryPorts,
      totalCount: state.ports.length,
      truncated: state.ports.length > summaryPorts.length,
      empty: state.ports.length === 0,
    },
  }
}
