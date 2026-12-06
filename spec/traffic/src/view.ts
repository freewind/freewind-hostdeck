/**
 * 流量监控页（Traffic）无副作用视图派生函数（SSOT）。
 *
 * 所有展示态、双频率轮询间隔、代理忽略过滤、汇总数字、分组排序、
 * 域级锁禁用与确认弹窗内容统一由此推导。
 */

import {
  computeTrafficTotals,
  filterIgnoredProxyGroups,
  isRealtimeSelection,
  sortTrafficGroups,
  statusPollMs,
  TRAFFIC_LIMITS,
  type TrafficGroup,
  type TrafficSnapshot,
  type TrafficSortKey,
  type TrafficTotals,
} from "./protocol"
import type { TrafficState } from "./types"

export type TrafficView = {
  readonly polling: {
    readonly statusIntervalMs: number
    readonly groupsIntervalMs: number | null
  }
  readonly PageHeaderRegion: {
    readonly loading: boolean
  }
  readonly SnapshotDrawerTrigger: {
    readonly visible: boolean
  }
  readonly SnapshotDrawerSheet: {
    readonly open: boolean
  }
  readonly SnapshotSidebar: {
    readonly visibleInline: boolean
  }
  readonly RateSummaryBar: {
    readonly downloadRate: number
    readonly uploadRate: number
    readonly totalsStatus: "failed" | "loading" | "ready"
    readonly totals: TrafficTotals
    readonly scopeText: string
    readonly isRealtime: boolean
    readonly selectedSnapshotCount: number
  }
  readonly SaveSnapshotButton: {
    readonly visible: boolean
    readonly busy: boolean
    readonly disabled: boolean
  }
  readonly SelectionActionBar: {
    readonly visible: boolean
    readonly selectedCountLabel: string
    readonly mergeDisabled: boolean
    readonly deleteDisabled: boolean
    readonly writeBusy: boolean
  }
  readonly SnapshotEmptyState: {
    readonly visible: boolean
  }
  readonly ProcessTableRegion: {
    readonly resetKey: string
  }
  readonly ProcessTableEmpty: {
    readonly mode: "failed" | "empty" | "none"
  }
  readonly ProcessDetailTable: {
    readonly visible: boolean
    readonly sortKey: TrafficSortKey
    readonly descending: boolean
    readonly rows: readonly TrafficGroup[]
    readonly hiddenProxyCount: number
  }
  readonly PageFooterRegion: {
    readonly processCountText: string
    readonly hiddenProxySuffix: string
    readonly rightScopeText: string
  }
  readonly ConfirmActionDialog: {
    readonly open: boolean
    readonly busy: boolean
    readonly title: string | null
    readonly confirmText: string | null
    readonly cancelDisabled: boolean
  }
  readonly snapshotWriteBusy: boolean
  readonly killBusy: boolean
  readonly detailUnavailable: boolean
}

const deriveScopeText = (
  isRealtime: boolean,
  selectedSnapshots: readonly TrafficSnapshot[]
): string => {
  if (isRealtime) return "实时（当前正在跑的进程）"
  if (selectedSnapshots.length > 1) {
    return `快照合计（${selectedSnapshots.length} 份：${selectedSnapshots
      .map((item) => item.rangeText)
      .join("；")}）`
  }
  const first = selectedSnapshots[0]
  return first ? `快照 ${first.rangeText}` : "未选择快照"
}

const deriveConfirmTitleAndText = (
  state: TrafficState
): { readonly title: string | null; readonly confirmText: string | null } => {
  if (state.confirmFlow.kind === "idle") {
    return { title: null, confirmText: null }
  }
  const { action } = state.confirmFlow
  switch (action.kind) {
    case "delete_snapshot":
      return { title: "删除这份快照？", confirmText: "删除" }
    case "delete_selected":
      return {
        title: `删除选中的 ${action.snapshotIds.length} 份快照？`,
        confirmText: "删除所选",
      }
    case "merge_selected":
      return {
        title: `把选中的 ${action.snapshotIds.length} 份快照合并成一份？`,
        confirmText: "合并",
      }
    case "kill_processes":
      return {
        title: `结束 ${action.label} 的 ${action.pids.length} 个进程？`,
        confirmText: "结束进程",
      }
  }
}

export const deriveTrafficView = (state: TrafficState): TrafficView => {
  const isRealtime = isRealtimeSelection(state.selectedIds)
  const selectedSnapshots = state.snapshots.filter((item) =>
    state.selectedIds.includes(item.id)
  )
  const filteredGroups = filterIgnoredProxyGroups(
    state.allGroups,
    state.ignoreProxy
  )
  const hiddenProxyCount = state.allGroups.length - filteredGroups.length
  const totals = computeTrafficTotals(filteredGroups)
  const sortedRows = sortTrafficGroups(
    filteredGroups,
    state.sortKey,
    state.sortDescending
  )

  const groupsFailed = state.groupsError !== null
  const groupsLoading = state.groupsPending
  const detailUnavailable = groupsFailed || groupsLoading

  const saveBusy =
    state.snapshotWrite.kind !== "idle" && state.snapshotWrite.action === "save"
  const snapshotWriteBusy = state.snapshotWrite.kind !== "idle"
  const killBusy =
    state.confirmFlow.kind === "submitting" &&
    state.confirmFlow.action.kind === "kill_processes"
  const dialogBusy =
    state.confirmFlow.kind === "submitting" || killBusy || snapshotWriteBusy

  const samplingIntervalSeconds =
    state.status?.intervalSeconds ?? TRAFFIC_LIMITS.fallbackIntervalSeconds
  const detailsRefreshSeconds = TRAFFIC_LIMITS.realtimeDetailsRefreshMs / 1000
  const realtimeFrequencies = `采样每 ${samplingIntervalSeconds} 秒 · 明细每 ${detailsRefreshSeconds} 秒`
  const scopeText = deriveScopeText(isRealtime, selectedSnapshots)
  const confirmMeta = deriveConfirmTitleAndText(state)

  return {
    polling: {
      statusIntervalMs: statusPollMs(state.status?.intervalSeconds),
      groupsIntervalMs: isRealtime
        ? TRAFFIC_LIMITS.realtimeDetailsRefreshMs
        : null,
    },
    PageHeaderRegion: {
      loading: state.snapshotsLoading || groupsLoading,
    },
    SnapshotDrawerTrigger: {
      visible: !state.isDesktop,
    },
    SnapshotDrawerSheet: {
      open: !state.isDesktop && state.snapshotDrawerOpen,
    },
    SnapshotSidebar: {
      visibleInline: state.isDesktop,
    },
    RateSummaryBar: {
      downloadRate: state.status?.downloadRate ?? 0,
      uploadRate: state.status?.uploadRate ?? 0,
      totalsStatus: groupsFailed
        ? "failed"
        : groupsLoading
          ? "loading"
          : "ready",
      totals,
      scopeText,
      isRealtime,
      selectedSnapshotCount: selectedSnapshots.length,
    },
    SaveSnapshotButton: {
      visible: !state.selectionMode,
      busy: saveBusy,
      disabled: snapshotWriteBusy,
    },
    SelectionActionBar: {
      visible: state.selectionMode,
      selectedCountLabel: `已选 ${selectedSnapshots.length} 份`,
      mergeDisabled: selectedSnapshots.length < 2 || snapshotWriteBusy,
      deleteDisabled: snapshotWriteBusy || selectedSnapshots.length === 0,
      writeBusy: snapshotWriteBusy,
    },
    SnapshotEmptyState: {
      visible: state.snapshots.length === 0,
    },
    ProcessTableRegion: {
      resetKey: isRealtime ? "realtime" : state.selectedIds.join(","),
    },
    ProcessTableEmpty: {
      mode: groupsFailed
        ? "failed"
        : sortedRows.length === 0
          ? "empty"
          : "none",
    },
    ProcessDetailTable: {
      visible: !groupsFailed && sortedRows.length > 0,
      sortKey: state.sortKey,
      descending: state.sortDescending,
      rows: sortedRows,
      hiddenProxyCount,
    },
    PageFooterRegion: {
      processCountText: groupsFailed
        ? "进程明细读取失败，累计与进程数不可用"
        : groupsLoading
          ? "正在读取进程明细…"
          : `共 ${totals.processCount} 个进程`,
      hiddenProxySuffix:
        state.ignoreProxy && hiddenProxyCount > 0
          ? `（已隐藏 ${hiddenProxyCount} 个代理进程）`
          : "",
      rightScopeText: isRealtime
        ? `实时视图（${realtimeFrequencies}）`
        : selectedSnapshots.length > 1
          ? `已选 ${selectedSnapshots.length} 份快照，显示合计`
          : selectedSnapshots[0]
            ? `快照区间 ${selectedSnapshots[0].rangeText}`
            : "尚未选择快照",
    },
    ConfirmActionDialog: {
      open: state.confirmFlow.kind !== "idle",
      busy: dialogBusy,
      title: confirmMeta.title,
      confirmText: confirmMeta.confirmText,
      cancelDisabled: dialogBusy,
    },
    snapshotWriteBusy,
    killBusy,
    detailUnavailable,
  }
}
