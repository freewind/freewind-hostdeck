/**
 * FRP 页面无副作用视图派生（SSOT）。
 *
 * 从权威 FrpState 实时投影各语义组件的可见性、禁用态、加载态与展示文案。
 */

import { isFrpDirty, isFrpSaving } from "./frpMachine"
import {
  type FrpProxy,
  type FrpRuntimeState,
  type FrpSummary,
  filterFrpProxies,
  launchCommandOf,
  serializeFrpcToml,
  summarizeFrpProxies,
} from "./protocol"
import type { FrpState } from "./types"

export type FrpDirtyBadgeState = "dirty" | "saved" | "unavailable"

export type FrpView = {
  readonly hasConfig: boolean
  readonly dirty: boolean
  readonly saving: boolean
  readonly probing: boolean
  readonly editProtected: boolean
  readonly launchCommand: string
  readonly tomlPreview: string
  readonly visibleProxies: readonly FrpProxy[]
  readonly summary: FrpSummary
  readonly PageHeaderRegion: {
    readonly loading: boolean
  }
  readonly ServerStatusSummaryBadge: {
    readonly visible: boolean
    readonly address: string | null
    readonly runtimeState: FrpRuntimeState | null
  }
  readonly AddProxyButton: {
    readonly disabled: boolean
  }
  readonly ProbeAllButton: {
    readonly busy: boolean
    readonly disabled: boolean
  }
  readonly RefreshConfigButton: {
    readonly busy: boolean
    readonly disabled: boolean
  }
  readonly DirtyStatusBadge: {
    readonly status: FrpDirtyBadgeState
  }
  readonly ConfigErrorAlert: {
    readonly visible: boolean
    readonly message: string | null
  }
  readonly ServerDetailsCard: {
    readonly visible: boolean
    readonly expanded: boolean
  }
  readonly CopyLaunchCommandButton: {
    readonly visible: boolean
    readonly command: string
  }
  readonly ProxyListCard: {
    readonly empty: boolean
    readonly visibleCount: number
    readonly totalCount: number
    readonly selectedName: string | null
    readonly rowEditDisabled: boolean
    readonly rowProbeDisabled: boolean
    readonly rowDeleteDisabled: boolean
  }
  readonly TomlPreviewCard: {
    readonly expanded: boolean
  }
  readonly CopyTomlButton: {
    readonly disabled: boolean
  }
  readonly DiscardDraftButton: {
    readonly visible: boolean
    readonly disabled: boolean
  }
  readonly SaveConfigButton: {
    readonly busy: boolean
    readonly disabled: boolean
    readonly unknownResult: boolean
  }
  readonly ProxyFormModal: {
    readonly open: boolean
    readonly mode: "create" | "edit" | null
    readonly editingName: string | null
    readonly formError: string | null
  }
  readonly DiscardDraftConfirmModal: {
    readonly open: boolean
    readonly reloading: boolean
    readonly canDismiss: boolean
  }
  readonly DeleteProxyConfirmModal: {
    readonly open: boolean
    readonly targetName: string | null
  }
}

export const deriveFrpView = (state: FrpState): FrpView => {
  const config = state.draft ?? state.persisted
  const hasConfig = config !== null
  const proxies = config?.proxies ?? []
  const dirty = isFrpDirty(state)
  const saving = isFrpSaving(state)
  const probing = state.probingAll || state.probingNames.length > 0
  const visibleProxies = filterFrpProxies(
    proxies,
    state.search,
    state.typeFilter
  )
  const summary = summarizeFrpProxies(proxies, state.probes)
  const launchCommand = config ? launchCommandOf(config.server) : ""
  const tomlPreview = config ? serializeFrpcToml(config) : ""

  const formOpen = state.overlay.kind === "proxyForm"
  const deleteOpen = state.overlay.kind === "deleteProxy"
  const discardOpen = state.overlay.kind === "discardDraft"
  const discardReloading =
    state.overlay.kind === "discardDraft" && state.overlay.reloading

  const dirtyBadgeStatus: FrpDirtyBadgeState = dirty
    ? "dirty"
    : hasConfig
      ? "saved"
      : "unavailable"

  return {
    hasConfig,
    dirty,
    saving,
    probing,
    editProtected: dirty || formOpen,
    launchCommand,
    tomlPreview,
    visibleProxies,
    summary,
    PageHeaderRegion: {
      loading: state.loadStatus === "loading",
    },
    ServerStatusSummaryBadge: {
      visible: config !== null,
      address: config
        ? `${config.server.serverAddr}:${config.server.serverPort}`
        : null,
      runtimeState: config?.server.state ?? null,
    },
    AddProxyButton: {
      disabled: saving || !hasConfig,
    },
    ProbeAllButton: {
      busy: probing,
      disabled: !hasConfig || proxies.length === 0,
    },
    RefreshConfigButton: {
      busy: state.loadStatus === "loading",
      disabled: saving,
    },
    DirtyStatusBadge: {
      status: dirtyBadgeStatus,
    },
    ConfigErrorAlert: {
      visible: state.loadError !== null,
      message: state.loadError,
    },
    ServerDetailsCard: {
      visible: config !== null,
      expanded: state.serverExpanded,
    },
    CopyLaunchCommandButton: {
      visible: config !== null,
      command: launchCommand,
    },
    ProxyListCard: {
      empty: visibleProxies.length === 0,
      visibleCount: visibleProxies.length,
      totalCount: summary.total,
      selectedName: state.selectedName,
      rowEditDisabled: saving,
      rowProbeDisabled: probing,
      rowDeleteDisabled: saving,
    },
    TomlPreviewCard: {
      expanded: state.previewExpanded,
    },
    CopyTomlButton: {
      disabled: !hasConfig,
    },
    DiscardDraftButton: {
      visible: dirty,
      disabled: saving,
    },
    SaveConfigButton: {
      busy: saving,
      disabled: !dirty || formOpen || deleteOpen || discardOpen || saving,
      unknownResult: state.saveStatus.kind === "unknown",
    },
    ProxyFormModal: {
      open: formOpen,
      mode: state.overlay.kind === "proxyForm" ? state.overlay.mode : null,
      editingName:
        state.overlay.kind === "proxyForm"
          ? (state.overlay.editing?.name ?? null)
          : null,
      formError:
        state.overlay.kind === "proxyForm" ? state.overlay.formError : null,
    },
    DiscardDraftConfirmModal: {
      open: discardOpen,
      reloading: discardReloading,
      canDismiss: !discardReloading,
    },
    DeleteProxyConfirmModal: {
      open: deleteOpen,
      targetName:
        state.overlay.kind === "deleteProxy" ? state.overlay.target.name : null,
    },
  }
}
