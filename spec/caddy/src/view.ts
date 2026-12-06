/**
 * Caddy 网关页面无副作用视图派生（SSOT）。
 *
 * 从权威 CaddyState 实时投影全部 22 个语义组件的可见性、禁用态、加载态与展示摘要。
 */

import { isCaddyApplyBusy, isCaddyRuleBusy } from "./caddyMachine"
import { type CaddyRule, changeSummaryOf, filterCaddyRules } from "./protocol"
import type { CaddyState, CaddyTab } from "./types"

const OFFLINE_WRITE_REASON =
  "离线状态下不能新增、修改、导入规则，也不能应用或恢复配置。"

export type CaddyView = {
  readonly ready: boolean
  readonly writeDisabledReason: string | null
  readonly ruleBusy: boolean
  readonly applyBusy: boolean
  readonly applyUnknownResult: boolean
  readonly activeTab: CaddyTab
  readonly visibleRules: readonly CaddyRule[]
  readonly changeTotal: number
  readonly changeSummaryText: string
  readonly PageHeaderRegion: {
    readonly loading: boolean
    readonly error: string | null
  }
  readonly StatusSummaryText: {
    readonly visible: boolean
    readonly text: string
  }
  readonly RefreshButton: {
    readonly disabled: boolean
  }
  readonly CaddyTabNav: {
    readonly visible: boolean
    readonly activeTab: CaddyTab
  }
  readonly OfflineAlert: {
    readonly visible: boolean
    readonly message: string | null
  }
  readonly BlockedReasonAlert: {
    readonly visible: boolean
    readonly message: string | null
  }
  readonly ActionFailureAlert: {
    readonly visible: boolean
    readonly message: string | null
  }
  readonly DriftedNoticeText: {
    readonly visible: boolean
  }
  readonly AddRuleButton: {
    readonly visible: boolean
    readonly disabled: boolean
  }
  readonly ExternalRulesCollapsible: {
    readonly visible: boolean
    readonly expanded: boolean
    readonly externalRuleCount: number
    readonly unsupportedLines: number
  }
  readonly ImportExternalRulesButton: {
    readonly visible: boolean
    readonly busy: boolean
    readonly disabled: boolean
  }
  readonly RuleSearchInput: {
    readonly visible: boolean
    readonly value: string
  }
  readonly RuleListRegion: {
    readonly visible: boolean
    readonly empty: boolean
    readonly noSearchMatch: boolean
    readonly visibleCount: number
    readonly totalCount: number
    readonly rowActionsDisabled: boolean
  }
  readonly StatusPanelCard: {
    readonly visible: boolean
    readonly drifted: boolean
  }
  readonly ApplyPanelCard: {
    readonly visible: boolean
    readonly previewText: string
    readonly blockedHint: string | null
  }
  readonly ApplyConfigButton: {
    readonly visible: boolean
    readonly busy: boolean
    readonly disabled: boolean
  }
  readonly VersionPanelCard: {
    readonly visible: boolean
    readonly loading: boolean
    readonly error: string | null
    readonly count: number
    readonly restoreBusy: boolean
    readonly restoreDisabled: boolean
  }
  readonly RuleFormModal: {
    readonly open: boolean
    readonly mode: "create" | "edit" | null
    readonly editingId: string | null
    readonly busy: boolean
    readonly canDismiss: boolean
    readonly formFailure: string | null
  }
  readonly DisableRuleConfirmModal: {
    readonly open: boolean
    readonly targetId: string | null
    readonly targetName: string | null
    readonly busy: boolean
    readonly canDismiss: boolean
  }
  readonly DeleteRuleConfirmModal: {
    readonly open: boolean
    readonly targetId: string | null
    readonly targetName: string | null
    readonly busy: boolean
    readonly canDismiss: boolean
  }
  readonly ApplyConfigConfirmModal: {
    readonly open: boolean
    readonly busy: boolean
    readonly canDismiss: boolean
    readonly canConfirm: boolean
    readonly changeTotal: number
  }
  readonly RestoreVersionConfirmModal: {
    readonly open: boolean
    readonly targetId: string | null
    readonly targetNonSuccess: boolean
    readonly busy: boolean
    readonly canDismiss: boolean
    readonly canConfirm: boolean
  }
}

export const deriveCaddyView = (state: CaddyState): CaddyView => {
  const data = state.data
  const ready = data !== null && state.loadStatus !== "error"
  const writeDisabledReason = state.online ? null : OFFLINE_WRITE_REASON
  const ruleBusy = isCaddyRuleBusy(state)
  const applyBusy = isCaddyApplyBusy(state)
  const applyTaskMode =
    state.applyTask.kind === "idle" ? null : state.applyTask.mode
  const applyUnknownResult = state.applyTask.kind === "unknown"

  const rules = data?.rules ?? []
  const visibleRules = filterCaddyRules(rules, state.ruleSearch)
  const summary = data ? changeSummaryOf(data.changes) : { total: 0, text: "" }

  const statusSummary = data
    ? [
        data.status.processRunning ? "Caddy 运行中" : "Caddy 未运行",
        data.status.adminReachable ? "管理接口可达" : "管理接口不可达",
        data.status.managedRegionPresent ? "受管区域已建立" : "受管区域未建立",
        summary.total > 0 ? `未应用变更 ${summary.total} 处` : "没有未应用变更",
      ].join(" · ")
    : ""

  const applyBlockedHint =
    writeDisabledReason ??
    (data === null
      ? "尚未读取到配置"
      : data.writable
        ? data.hasUnappliedChanges
          ? null
          : "当前没有未应用的变更"
        : (data.blockedReason ?? "现在不能应用变更"))

  const externalCount = data?.externalRules.length ?? 0
  const unsupportedLines = data?.unsupportedLines ?? 0
  const hasExternalSection = externalCount > 0 || unsupportedLines > 0

  const inRulesTab = ready && state.tab === "rules"
  const inPreviewTab = ready && state.tab === "preview"
  const inVersionsTab = ready && state.tab === "versions"

  const ruleFormOpen = state.overlay.kind === "ruleForm"
  const disableOpen = state.overlay.kind === "disableRule"
  const deleteOpen = state.overlay.kind === "deleteRule"
  const applyConfirmOpen = state.overlay.kind === "applyConfirm"
  const restoreConfirmOpen = state.overlay.kind === "restoreConfirm"

  return {
    ready,
    writeDisabledReason,
    ruleBusy,
    applyBusy,
    applyUnknownResult,
    activeTab: state.tab,
    visibleRules,
    changeTotal: summary.total,
    changeSummaryText: summary.text,
    PageHeaderRegion: {
      loading: state.loadStatus === "loading",
      error: state.loadStatus === "error" ? state.loadError : null,
    },
    StatusSummaryText: {
      visible: ready,
      text: statusSummary,
    },
    RefreshButton: {
      disabled: state.fetching,
    },
    CaddyTabNav: {
      visible: ready,
      activeTab: state.tab,
    },
    OfflineAlert: {
      visible: ready && !state.online,
      message: writeDisabledReason,
    },
    BlockedReasonAlert: {
      visible: ready && data.blockedReason !== null,
      message: data?.blockedReason ?? null,
    },
    ActionFailureAlert: {
      visible: ready && state.actionFailure !== null,
      message: state.actionFailure,
    },
    DriftedNoticeText: {
      visible: ready && data.managedRegionDrifted,
    },
    AddRuleButton: {
      visible: inRulesTab,
      disabled: ruleBusy || writeDisabledReason !== null,
    },
    ExternalRulesCollapsible: {
      visible: inRulesTab && hasExternalSection,
      expanded: state.externalExpanded,
      externalRuleCount: externalCount,
      unsupportedLines,
    },
    ImportExternalRulesButton: {
      visible: inRulesTab && externalCount > 0,
      busy: state.ruleMutation.kind === "importing",
      disabled: ruleBusy || writeDisabledReason !== null,
    },
    RuleSearchInput: {
      visible: inRulesTab && rules.length > 0,
      value: state.ruleSearch,
    },
    RuleListRegion: {
      visible: inRulesTab,
      empty: rules.length === 0,
      noSearchMatch: rules.length > 0 && visibleRules.length === 0,
      visibleCount: visibleRules.length,
      totalCount: rules.length,
      rowActionsDisabled: ruleBusy || writeDisabledReason !== null,
    },
    StatusPanelCard: {
      visible: inPreviewTab,
      drifted: data?.managedRegionDrifted ?? false,
    },
    ApplyPanelCard: {
      visible: inPreviewTab,
      previewText: data?.previewText ?? "",
      blockedHint: applyBlockedHint,
    },
    ApplyConfigButton: {
      visible: inPreviewTab,
      busy: applyBusy && applyTaskMode === "apply",
      disabled: applyBlockedHint !== null || applyBusy,
    },
    VersionPanelCard: {
      visible: inVersionsTab,
      loading: state.versionsLoadStatus === "loading",
      error: state.versionsError,
      count: state.versions.length,
      restoreBusy: applyBusy && applyTaskMode === "restore",
      restoreDisabled: applyBusy || writeDisabledReason !== null,
    },
    RuleFormModal: {
      open: ruleFormOpen,
      mode: state.overlay.kind === "ruleForm" ? state.overlay.mode : null,
      editingId:
        state.overlay.kind === "ruleForm"
          ? (state.overlay.editing?.id ?? null)
          : null,
      busy:
        ruleFormOpen &&
        (state.ruleMutation.kind === "creating" ||
          state.ruleMutation.kind === "updating"),
      canDismiss: !ruleBusy,
      formFailure:
        state.overlay.kind === "ruleForm" ? state.overlay.formFailure : null,
    },
    DisableRuleConfirmModal: {
      open: disableOpen,
      targetId:
        state.overlay.kind === "disableRule" ? state.overlay.target.id : null,
      targetName:
        state.overlay.kind === "disableRule" ? state.overlay.target.name : null,
      busy: disableOpen && state.ruleMutation.kind === "toggling",
      canDismiss: !ruleBusy,
    },
    DeleteRuleConfirmModal: {
      open: deleteOpen,
      targetId:
        state.overlay.kind === "deleteRule" ? state.overlay.target.id : null,
      targetName:
        state.overlay.kind === "deleteRule" ? state.overlay.target.name : null,
      busy: deleteOpen && state.ruleMutation.kind === "deleting",
      canDismiss: !ruleBusy,
    },
    ApplyConfigConfirmModal: {
      open: applyConfirmOpen,
      busy: applyConfirmOpen && applyBusy,
      canDismiss: !applyBusy,
      canConfirm: applyBlockedHint === null && !applyBusy,
      changeTotal: summary.total,
    },
    RestoreVersionConfirmModal: {
      open: restoreConfirmOpen,
      targetId:
        state.overlay.kind === "restoreConfirm"
          ? state.overlay.target.id
          : null,
      targetNonSuccess:
        state.overlay.kind === "restoreConfirm"
          ? state.overlay.target.status !== "success"
          : false,
      busy: restoreConfirmOpen && applyBusy,
      canDismiss: !applyBusy,
      canConfirm: writeDisabledReason === null && !applyBusy,
    },
  }
}
