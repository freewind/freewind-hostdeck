/**
 * 磁盘增长页面纯函数视图投影 `deriveDiskGrowthView(state)`（SSOT）。
 */

import {
  computeMergePlan,
  computeSpanDays,
  resolveSelectionRange,
} from "./protocol"
import type { DiskGrowthState } from "./types"

export type DiskGrowthView = {
  readonly PageHeaderRegion: {
    readonly loading: boolean
  }
  readonly ViewModeSwitch: {
    readonly activeView: DiskGrowthState["view"]
    readonly sortKey: DiskGrowthState["sortKey"]
    readonly descending: boolean
  }
  readonly MobileSnapshotDrawerTrigger: {
    readonly visible: boolean
  }
  readonly MobileSnapshotDrawer: {
    readonly open: boolean
  }
  readonly DesktopSnapshotSidebar: {
    readonly visible: boolean
  }
  readonly TriggerScanButton: {
    readonly busy: boolean
    readonly disabled: boolean
  }
  readonly RangeSummaryBar: {
    readonly selectedCount: number
    readonly scanId: number | null
    readonly baselineScanId: number | null
    readonly spanDays: number
  }
  readonly ScanProgressBanner: {
    readonly visible: boolean
    readonly stage: string | null
  }
  readonly MultiSelectToolbar: {
    readonly visible: boolean
    readonly checkedCount: number
    readonly canMerge: boolean
    readonly mergeDeleteCount: number
  }
  readonly GrowthTreeTable: {
    readonly visible: boolean
    readonly expandedCount: number
  }
  readonly SearchResultTableRegion: {
    readonly visible: boolean
    readonly keyword: string
  }
  readonly IcicleChartPanel: {
    readonly visible: boolean
    readonly focusPath: string
    readonly canGoUp: boolean
  }
  readonly DeleteSnapshotConfirmModal: {
    readonly open: boolean
    readonly targetId: number | null
    readonly submitting: boolean
    readonly confirmDisabled: boolean
    readonly canDismiss: boolean
  }
  readonly MergeSnapshotsConfirmModal: {
    readonly open: boolean
    readonly keepId: number | null
    readonly deleteCount: number
    readonly submitting: boolean
    readonly confirmDisabled: boolean
    readonly canDismiss: boolean
  }
  readonly TrashEntryConfirmModal: {
    readonly open: boolean
    readonly targetPath: string | null
    readonly submitting: boolean
    readonly confirmDisabled: boolean
    readonly canDismiss: boolean
  }
}

export const deriveDiskGrowthView = (
  state: DiskGrowthState
): DiskGrowthView => {
  const range = resolveSelectionRange(state.snapshots, state.selection)
  const spanDays = computeSpanDays(
    state.snapshots,
    range.scanId,
    range.baselineScanId
  )
  const mergePlan = state.multiSelect
    ? computeMergePlan(state.snapshots, state.checked)
    : null
  const isSearching = state.keyword.trim().length > 0
  const isIcicle = state.view === "icicle"

  const isDeleteSnap = state.overlay.kind === "confirmDeleteSnapshot"
  const isMergeSnap = state.overlay.kind === "confirmMergeSnapshots"
  const isTrashEntry = state.overlay.kind === "confirmTrashEntry"

  return {
    PageHeaderRegion: {
      loading: state.snapshotsLoading,
    },
    ViewModeSwitch: {
      activeView: state.view,
      sortKey: state.sortKey,
      descending: state.descending,
    },
    MobileSnapshotDrawerTrigger: {
      visible: !state.isDesktop,
    },
    MobileSnapshotDrawer: {
      open: !state.isDesktop && state.mobileSnapshotDrawerOpen,
    },
    DesktopSnapshotSidebar: {
      visible: state.isDesktop,
    },
    TriggerScanButton: {
      busy: state.scanBusy,
      disabled: state.scanBusy,
    },
    RangeSummaryBar: {
      selectedCount: range.ids.length,
      scanId: range.scanId,
      baselineScanId: range.baselineScanId,
      spanDays,
    },
    ScanProgressBanner: {
      visible: state.activeScanTask !== null,
      stage: state.activeScanTask?.stage ?? null,
    },
    MultiSelectToolbar: {
      visible: state.multiSelect,
      checkedCount: state.checked.length,
      canMerge: mergePlan !== null,
      mergeDeleteCount: mergePlan?.deleteIds.length ?? 0,
    },
    GrowthTreeTable: {
      visible: !isIcicle && !isSearching,
      expandedCount: state.expanded.length,
    },
    SearchResultTableRegion: {
      visible: !isIcicle && isSearching,
      keyword: state.keyword.trim(),
    },
    IcicleChartPanel: {
      visible: isIcicle,
      focusPath: state.focusPath === "" ? "/" : state.focusPath,
      canGoUp: state.focusStack.length > 0,
    },
    DeleteSnapshotConfirmModal: {
      open: isDeleteSnap,
      targetId: isDeleteSnap ? state.overlay.id : null,
      submitting: isDeleteSnap && state.overlay.submitting,
      confirmDisabled:
        !isDeleteSnap ||
        state.overlay.submitting ||
        state.scanBusy ||
        state.deleteScansBusy,
      canDismiss: isDeleteSnap && !state.overlay.submitting,
    },
    MergeSnapshotsConfirmModal: {
      open: isMergeSnap,
      keepId: isMergeSnap ? state.overlay.keepId : null,
      deleteCount: isMergeSnap ? state.overlay.deleteIds.length : 0,
      submitting: isMergeSnap && state.overlay.submitting,
      confirmDisabled:
        !isMergeSnap ||
        state.overlay.submitting ||
        state.scanBusy ||
        state.deleteScansBusy,
      canDismiss: isMergeSnap && !state.overlay.submitting,
    },
    TrashEntryConfirmModal: {
      open: isTrashEntry,
      targetPath: isTrashEntry ? state.overlay.path : null,
      submitting: isTrashEntry && state.overlay.submitting,
      confirmDisabled:
        !isTrashEntry || state.overlay.submitting || state.trashBusy,
      canDismiss: isTrashEntry && !state.overlay.submitting,
    },
  }
}
