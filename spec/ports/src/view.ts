/**
 * 端口管理页（Ports）无副作用视图派生函数（SSOT）。
 *
 * 所有展示态、轮询间隔、两阶段筛选与聚合管线、快捷视图实时计数、
 * 表格排序与终止二次确认弹窗状态统一由此推导。
 */

import {
  activeFilterSummary,
  buildPortGroups,
  computePortTotals,
  computePortViewCounts,
  filterBindingsByScopeAndProtocol,
  filterPortGroups,
  PORT_VIEWS,
  type PortGroup,
  type PortSortKey,
  type PortTotals,
  type PortView,
  portsPollMs,
  searchPortGroups,
  sortPortGroups,
} from "./protocol"
import type { PortsState } from "./types"

export type PortsView = {
  readonly polling: {
    readonly autoRefresh: boolean
    readonly intervalMs: number | null
  }
  readonly PageHeaderRegion: {
    readonly loading: boolean
  }
  readonly ViewSelectControl: {
    readonly visible: boolean
    readonly currentView: PortView
  }
  readonly QuickViewsSidebar: {
    readonly visible: boolean
    readonly currentView: PortView
    readonly viewCounts: Readonly<Record<PortView, number>>
  }
  readonly FilterBarRegion: {
    readonly inline: boolean
    readonly mobileCollapsedOpen: boolean
    readonly mobileSummaryText: string
  }
  readonly SummaryStatsBar: {
    readonly totals: PortTotals
  }
  readonly PortEmptyState: {
    readonly visible: boolean
  }
  readonly PortGroupTable: {
    readonly visible: boolean
    readonly sortKey: PortSortKey
    readonly descending: boolean
    readonly rows: readonly PortGroup[]
    readonly count: number
  }
  readonly PageFooterRegion: {
    readonly viewLabel: string
    readonly portCount: number
    readonly bindingCount: number
    readonly autoRefreshText: string
  }
  readonly KillConfirmDialog: {
    readonly open: boolean
    readonly busy: boolean
    readonly cancelDisabled: boolean
    readonly title: string | null
    readonly description: string | null
    readonly confirmText: string | null
  }
  readonly killBusy: boolean
}

export const derivePortsView = (state: PortsState): PortsView => {
  // 两阶段筛选管线（与 `usePorts.ts` 完全一致）：
  // 1) 套接字层过滤 scope & protocol -> 2) 按端口聚合 -> 3) 关键词搜索 -> 4) 视图与暴露面过滤
  const scopedBindings = filterBindingsByScopeAndProtocol(
    state.bindings,
    state.scope,
    state.protocol
  )
  const allGroups = buildPortGroups(scopedBindings)
  const searchedGroups = searchPortGroups(allGroups, state.search)
  const filteredGroups = filterPortGroups(
    searchedGroups,
    state.view,
    state.exposure
  )
  const sortedGroups = sortPortGroups(
    filteredGroups,
    state.sortKey,
    state.sortDescending
  )

  const viewCounts = computePortViewCounts(searchedGroups, state.exposure)
  const totals = computePortTotals(filteredGroups)
  const viewLabel =
    PORT_VIEWS.find((item) => item.key === state.view)?.label ?? state.view

  const killBusy = state.killFlow.kind === "submitting"
  const dialogOpen = state.killFlow.kind !== "idle"
  const dialogTitle =
    state.killFlow.kind === "idle"
      ? null
      : `结束端口 ${state.killFlow.port} 上的 ${state.killFlow.pids.length} 个进程？`
  const dialogDescription =
    state.killFlow.kind === "idle"
      ? null
      : `进程：${state.killFlow.processNames.join(", ")}；PID：${state.killFlow.pids.join(", ")}。进程被结束后不可恢复。`

  return {
    polling: {
      autoRefresh: state.autoRefresh,
      intervalMs: portsPollMs(state.autoRefresh),
    },
    PageHeaderRegion: {
      loading: state.bindingsLoading,
    },
    ViewSelectControl: {
      visible: !state.isDesktop,
      currentView: state.view,
    },
    QuickViewsSidebar: {
      visible: state.isDesktop,
      currentView: state.view,
      viewCounts,
    },
    FilterBarRegion: {
      inline: state.isDesktop,
      mobileCollapsedOpen: !state.isDesktop && state.mobileFilterOpen,
      mobileSummaryText: activeFilterSummary(
        state.protocol,
        state.scope,
        state.exposure
      ),
    },
    SummaryStatsBar: {
      totals,
    },
    PortEmptyState: {
      visible: sortedGroups.length === 0,
    },
    PortGroupTable: {
      visible: sortedGroups.length > 0,
      sortKey: state.sortKey,
      descending: state.sortDescending,
      rows: sortedGroups,
      count: sortedGroups.length,
    },
    PageFooterRegion: {
      viewLabel,
      portCount: filteredGroups.length,
      bindingCount: totals.bindings,
      autoRefreshText: state.autoRefresh
        ? "自动刷新（每 5 秒）"
        : "自动刷新已关闭",
    },
    KillConfirmDialog: {
      open: dialogOpen,
      busy: killBusy,
      cancelDisabled: killBusy,
      title: dialogTitle,
      description: dialogDescription,
      confirmText: dialogOpen ? "结束进程" : null,
    },
    killBusy,
  }
}
