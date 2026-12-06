/**
 * 系统服务页面无副作用视图派生（SSOT）。
 *
 * 从权威 SystemServicesState 投影统计计数、筛选排序列表、重复 Label 标识、
 * 右侧排障抽屉状态、日志过滤内容以及精准卸载确认文案。
 */

import {
  computeDuplicateLabelCounts,
  computeServiceStats,
  filterAndSortServices,
  filterLogLines,
  type InspectorTab,
  plistFileName,
  type ServiceAction,
  type ServiceLogStream,
  type ServiceStats,
  type SystemService,
  serviceLabelKey,
  shortServiceName,
} from "./protocol"
import { isServiceActionBusy } from "./systemServicesMachine"
import type { SystemServicesState } from "./types"

export type SystemServicesView = {
  readonly stats: ServiceStats
  readonly filtered: readonly SystemService[]
  readonly duplicateCounts: Readonly<Record<string, number>>
  readonly isPending: boolean
  readonly PageHeaderRegion: {
    readonly loading: boolean
  }
  readonly ServicesCountText: {
    readonly text: string
  }
  readonly RefreshServicesButton: {
    readonly disabled: boolean
  }
  readonly LoadErrorAlert: {
    readonly visible: boolean
    readonly message: string | null
  }
  readonly SkippedPlistAlert: {
    readonly visible: boolean
    readonly count: number
  }
  readonly ServiceWorkbenchList: {
    readonly loading: boolean
    readonly empty: boolean
    readonly selectedFilePath: string | null
    readonly actionsDisabled: boolean
  }
  readonly ServiceInspectorSheet: {
    readonly open: boolean
    readonly filePath: string | null
    readonly label: string | null
    readonly fileName: string | null
    readonly tab: InspectorTab
    readonly duplicateCount: number
    readonly duplicateAlertVisible: boolean
    readonly readOnly: boolean
    readonly actionsDisabled: boolean
    readonly displayedLogContent: string
    readonly logStream: ServiceLogStream
    readonly logsCopyDisabled: boolean
    readonly plistCopyDisabled: boolean
  }
  readonly ConfirmActionDialog: {
    readonly open: boolean
    readonly action: ServiceAction | null
    readonly fileName: string | null
    readonly filePath: string | null
    readonly isDuplicateLabel: boolean
    readonly title: string
    readonly confirmLabel: string
    readonly busy: boolean
    readonly canDismiss: boolean
  }
}

const CONFIRM_TITLES: Readonly<
  Record<ServiceAction, { readonly title: string; readonly confirm: string }>
> = {
  start: { title: "启动服务", confirm: "确认启动" },
  stop: { title: "停止服务", confirm: "确认停止" },
  restart: { title: "重启服务", confirm: "确认重启" },
  load: { title: "重新加载服务", confirm: "确认加载" },
  unload: { title: "卸载并移到废纸篓", confirm: "确认卸载" },
  disable: { title: "禁用服务", confirm: "确认禁用" },
  enable: { title: "启用服务", confirm: "确认启用" },
}

export const deriveSystemServicesView = (
  state: SystemServicesState
): SystemServicesView => {
  const stats = computeServiceStats(state.services)
  const filtered = filterAndSortServices(state.services, {
    keyword: state.keyword,
    stateFilter: state.stateFilter,
    scopeFilter: state.scopeFilter,
    sortBy: state.sortBy,
  })
  const duplicateCounts = computeDuplicateLabelCounts(state.services)
  const isPending = isServiceActionBusy(state)

  const inspectedService = state.inspected
    ? (state.services.find(
        (item) => item.filePath === state.inspected?.filePath
      ) ?? null)
    : null
  const inspectedDupCount = inspectedService
    ? (duplicateCounts[
        serviceLabelKey(inspectedService.domain, inspectedService.label)
      ] ?? 1)
    : 1
  const displayedLogContent = filterLogLines(
    state.logs.data?.content ?? "",
    state.logs.filter
  )

  const confirmOverlay =
    state.overlay.kind === "confirmAction" ? state.overlay : null
  const confirmTarget = confirmOverlay
    ? (state.services.find(
        (item) => item.filePath === confirmOverlay.filePath
      ) ?? null)
    : null
  const confirmDupCount = confirmTarget
    ? (duplicateCounts[
        serviceLabelKey(confirmTarget.domain, confirmTarget.label)
      ] ?? 1)
    : 1
  const confirmIsDuplicateLabel =
    confirmOverlay !== null && confirmTarget !== null && confirmDupCount > 1
  const confirmFileName = confirmOverlay
    ? plistFileName(confirmOverlay.filePath)
    : null

  const confirmTitle = confirmOverlay
    ? confirmOverlay.action === "unload" && confirmIsDuplicateLabel
      ? `移除重复 plist「${confirmFileName}」？`
      : `${CONFIRM_TITLES[confirmOverlay.action].title}「${shortServiceName(confirmOverlay.label)}」？`
    : ""
  const confirmLabel = confirmOverlay
    ? confirmOverlay.action === "unload" && confirmIsDuplicateLabel
      ? "确认移入废纸篓"
      : CONFIRM_TITLES[confirmOverlay.action].confirm
    : ""

  return {
    stats,
    filtered,
    duplicateCounts,
    isPending,
    PageHeaderRegion: {
      loading: state.loadStatus === "loading",
    },
    ServicesCountText: {
      text: `显示 ${filtered.length} / ${stats.total} 个 launchd 服务`,
    },
    RefreshServicesButton: {
      disabled: state.fetching,
    },
    LoadErrorAlert: {
      visible: state.loadError !== null,
      message: state.loadError,
    },
    SkippedPlistAlert: {
      visible: state.skipped.length > 0,
      count: state.skipped.length,
    },
    ServiceWorkbenchList: {
      loading: state.loadStatus === "loading",
      empty: state.loadStatus !== "loading" && filtered.length === 0,
      selectedFilePath: inspectedService?.filePath ?? null,
      actionsDisabled: isPending,
    },
    ServiceInspectorSheet: {
      open: inspectedService !== null,
      filePath: inspectedService?.filePath ?? null,
      label: inspectedService?.label ?? null,
      fileName: inspectedService
        ? plistFileName(inspectedService.filePath)
        : null,
      tab: state.inspected?.tab ?? "overview",
      duplicateCount: inspectedDupCount,
      duplicateAlertVisible: inspectedService !== null && inspectedDupCount > 1,
      readOnly: inspectedService?.requiresRoot ?? false,
      actionsDisabled: isPending,
      displayedLogContent,
      logStream: state.logs.stream,
      logsCopyDisabled: displayedLogContent.length === 0,
      plistCopyDisabled: inspectedService === null,
    },
    ConfirmActionDialog: {
      open: confirmOverlay !== null,
      action: confirmOverlay?.action ?? null,
      fileName: confirmFileName,
      filePath: confirmOverlay?.filePath ?? null,
      isDuplicateLabel: confirmIsDuplicateLabel,
      title: confirmTitle,
      confirmLabel,
      busy: confirmOverlay?.submitting ?? false,
      canDismiss: !(confirmOverlay?.submitting ?? false),
    },
  }
}
