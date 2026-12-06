/**
 * FlClash 视图与布局派生纯函数（SSOT）。
 *
 * 所有语义组件的显隐、禁用、加载态与互斥弹窗投影均从权威状态派生，
 * 不允许在 UI 中另存一份重复的 open/disabled 布尔状态。
 */

import type {
  ExportProviderSource,
  FlClashMode,
  RuleSetMountTarget,
} from "./protocol"
import type {
  ExportOutputFormat,
  FlClashState,
  FlClashTab,
  GeoDbSubTab,
  ImportSourceKind,
  ResourcesSubTab,
  StatusSubTab,
} from "./types"

export type FlClashView = {
  readonly PrimaryTabNav: { readonly activeTab: FlClashTab }
  readonly StatusNoticeBanner: {
    readonly visible: boolean
    readonly message: string | null
  }
  readonly StatusCardsGrid: { readonly visible: boolean }
  readonly ModeSwitchControl: {
    readonly visible: boolean
    readonly value: FlClashMode | null
    readonly disabled: boolean
    readonly loading: boolean
  }
  readonly StatusSubTabSwitch: {
    readonly visible: boolean
    readonly activeSubTab: StatusSubTab
  }
  readonly ProxyGroupsTable: {
    readonly visible: boolean
    readonly controlsDisabled: boolean
    readonly pendingGroup: string | null
    readonly testingTargets: readonly string[]
  }
  readonly ConnectionsPanel: {
    readonly visible: boolean
    readonly search: string
    readonly total: number
  }
  readonly CloseAllConnectionsButton: {
    readonly visible: boolean
    readonly disabled: boolean
  }
  readonly ProvidersPanel: { readonly visible: boolean }
  readonly RuleSetsSidebar: {
    readonly visible: boolean
    readonly activeSlug: string | null
  }
  readonly RuleSetEditorCard: {
    readonly visible: boolean
    readonly dirty: boolean
  }
  readonly SaveRuleSetButton: {
    readonly disabled: boolean
    readonly loading: boolean
    readonly highlighted: boolean
  }
  readonly EffectiveRoutingPanel: {
    readonly visible: boolean
    readonly search: string
    readonly targetFilter: string
  }
  readonly GeoDatabasesPanel: {
    readonly visible: boolean
    readonly activeGeoTab: GeoDbSubTab
  }
  readonly ConfigInspectPanel: {
    readonly visible: boolean
    readonly activeSubTab: ResourcesSubTab
  }
  readonly CloseConnectionConfirmModal: {
    readonly open: boolean
    readonly connectionId: string | null
    readonly destination: string | null
    readonly process: string | null
    readonly submitting: boolean
    readonly canDismiss: boolean
    readonly errorMessage: string | null
  }
  readonly CloseAllConnectionsConfirmModal: {
    readonly open: boolean
    readonly totalCount: number
    readonly submitting: boolean
    readonly canDismiss: boolean
    readonly errorMessage: string | null
  }
  readonly DeleteRuleSetConfirmModal: {
    readonly open: boolean
    readonly slug: string | null
    readonly name: string | null
    readonly ruleCount: number
    readonly submitting: boolean
    readonly canDismiss: boolean
    readonly errorMessage: string | null
  }
  readonly ProfileFileDialog: {
    readonly open: boolean
    readonly profileId: string | null
    readonly profileName: string | null
  }
  readonly ExportReuseDialog: {
    readonly open: boolean
    readonly format: ExportOutputFormat
    readonly source: ExportProviderSource
    readonly mounts: readonly RuleSetMountTarget[]
  }
  readonly ImportRulesDialog: {
    readonly open: boolean
    readonly source: ImportSourceKind | null
    readonly submitting: boolean
    readonly canDismiss: boolean
    readonly errorMessage: string | null
  }
}

const availabilityMessageOf = (state: FlClashState): string | null => {
  const { availability } = { availability: state.controllerAvailability }
  if (availability.state === "available") return null
  if (availability.message) return availability.message
  switch (availability.state) {
    case "controller_disabled":
      return "FlClash 外部控制器未开启；请在 FlClash 设置中开启外部控制器"
    case "unauthorized":
      return "FlClash 控制接口认证失败；请检查 secret 配置"
    case "not_configured":
      return "未发现 FlClash 控制接口"
    case "unavailable":
      return "FlClash 控制接口暂不可达；当前数据可能过期"
  }
}

export const deriveFlClashView = (state: FlClashState): FlClashView => {
  const controllerAvailable = state.controllerAvailability.state === "available"
  const isStatusTab = state.tab === "status"
  const isResourcesTab = state.tab === "resources"
  const overlay = state.overlay
  const notice = availabilityMessageOf(state)

  return {
    PrimaryTabNav: { activeTab: state.tab },
    StatusNoticeBanner: {
      visible: notice !== null,
      message: notice,
    },
    StatusCardsGrid: { visible: isStatusTab },
    ModeSwitchControl: {
      visible: isStatusTab,
      value: state.currentMode,
      disabled: !controllerAvailable || state.modePending,
      loading: state.modePending,
    },
    StatusSubTabSwitch: {
      visible: isStatusTab,
      activeSubTab: state.statusSubTab,
    },
    ProxyGroupsTable: {
      visible: isStatusTab && state.statusSubTab === "proxies",
      controlsDisabled:
        !controllerAvailable || state.pendingProxyGroup !== null,
      pendingGroup: state.pendingProxyGroup,
      testingTargets: state.testingTargets,
    },
    ConnectionsPanel: {
      visible: isStatusTab && state.statusSubTab === "connections",
      search: state.connectionSearch,
      total: state.connectionTotal,
    },
    CloseAllConnectionsButton: {
      visible: isStatusTab && state.statusSubTab === "connections",
      disabled: !controllerAvailable || state.connectionTotal === 0,
    },
    ProvidersPanel: { visible: state.tab === "providers" },
    RuleSetsSidebar: {
      visible: state.tab === "ruleSets",
      activeSlug: state.activeRuleSetSlug,
    },
    RuleSetEditorCard: {
      visible: state.tab === "ruleSets",
      dirty: state.ruleSetDraftDirty,
    },
    SaveRuleSetButton: {
      disabled: state.ruleSetSaving,
      loading: state.ruleSetSaving,
      highlighted: state.ruleSetDraftDirty,
    },
    EffectiveRoutingPanel: {
      visible: state.tab === "routing",
      search: state.routingSearch,
      targetFilter: state.routingTargetFilter,
    },
    GeoDatabasesPanel: {
      visible: isResourcesTab && state.resourcesSubTab === "geo",
      activeGeoTab: state.geoDbSubTab,
    },
    ConfigInspectPanel: {
      visible: isResourcesTab && state.resourcesSubTab !== "geo",
      activeSubTab: state.resourcesSubTab,
    },
    CloseConnectionConfirmModal: {
      open: overlay.kind === "confirmCloseConnection",
      connectionId:
        overlay.kind === "confirmCloseConnection" ? overlay.connectionId : null,
      destination:
        overlay.kind === "confirmCloseConnection" ? overlay.destination : null,
      process:
        overlay.kind === "confirmCloseConnection" ? overlay.process : null,
      submitting:
        overlay.kind === "confirmCloseConnection" && overlay.submitting,
      canDismiss:
        overlay.kind === "confirmCloseConnection" && !overlay.submitting,
      errorMessage:
        overlay.kind === "confirmCloseConnection" ? state.lastError : null,
    },
    CloseAllConnectionsConfirmModal: {
      open: overlay.kind === "confirmCloseAllConnections",
      totalCount:
        overlay.kind === "confirmCloseAllConnections" ? overlay.totalCount : 0,
      submitting:
        overlay.kind === "confirmCloseAllConnections" && overlay.submitting,
      canDismiss:
        overlay.kind === "confirmCloseAllConnections" && !overlay.submitting,
      errorMessage:
        overlay.kind === "confirmCloseAllConnections" ? state.lastError : null,
    },
    DeleteRuleSetConfirmModal: {
      open: overlay.kind === "confirmDeleteRuleSet",
      slug: overlay.kind === "confirmDeleteRuleSet" ? overlay.slug : null,
      name: overlay.kind === "confirmDeleteRuleSet" ? overlay.name : null,
      ruleCount:
        overlay.kind === "confirmDeleteRuleSet" ? overlay.ruleCount : 0,
      submitting: overlay.kind === "confirmDeleteRuleSet" && overlay.submitting,
      canDismiss:
        overlay.kind === "confirmDeleteRuleSet" && !overlay.submitting,
      errorMessage:
        overlay.kind === "confirmDeleteRuleSet" ? state.lastError : null,
    },
    ProfileFileDialog: {
      open: overlay.kind === "viewProfileFile",
      profileId: overlay.kind === "viewProfileFile" ? overlay.profileId : null,
      profileName:
        overlay.kind === "viewProfileFile" ? overlay.profileName : null,
    },
    ExportReuseDialog: {
      open: overlay.kind === "exportReuse",
      format: overlay.kind === "exportReuse" ? overlay.format : "script",
      source: overlay.kind === "exportReuse" ? overlay.source : "file",
      mounts: overlay.kind === "exportReuse" ? overlay.mounts : [],
    },
    ImportRulesDialog: {
      open: overlay.kind === "importRules",
      source: overlay.kind === "importRules" ? overlay.source : null,
      submitting: overlay.kind === "importRules" && overlay.submitting,
      canDismiss: overlay.kind === "importRules" && !overlay.submitting,
      errorMessage: overlay.kind === "importRules" ? state.lastError : null,
    },
  }
}
