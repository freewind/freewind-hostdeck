/**
 * Hosts 模块无副作用视图派生函数（SSOT）。
 */

import { HOST_FEATURE_KEY, LOCAL_HOST_ID } from "./storage"
import type { HostsState } from "./types"

export type HostTabProjection = {
  readonly id: string
  readonly label: string
  readonly isLocal: boolean
  readonly subtitle: string
  readonly active: boolean
}

export type HostsView = {
  readonly HostTabsBar: {
    readonly visible: boolean
    readonly tabs: readonly HostTabProjection[]
  }
  readonly HostSettingsTrigger: {
    readonly active: boolean
  }
  readonly HostFeatureOutlet: {
    readonly visible: boolean
    readonly scopedHostId: string
    readonly feature: string
  }
  readonly HostFeatureErrorFallback: {
    readonly visible: boolean
    readonly message: string | null
  }
  readonly HostSettingsPage: {
    readonly visible: boolean
  }
  readonly LocalMdnsCard: {
    readonly visible: boolean
    readonly registeredIp: string | null
    readonly listenAddress: string
    readonly saving: boolean
  }
  readonly DiscoveredHostsCard: {
    readonly visible: boolean
    readonly refreshing: boolean
    readonly error: string | null
    readonly count: number
  }
  readonly RemoteHostsCard: {
    readonly visible: boolean
    readonly count: number
  }
  readonly AddOrEditHostDialog: {
    readonly open: boolean
    readonly mode: "create" | "edit" | null
    readonly prefilledIp: string | null
    readonly testing: boolean
    readonly submitting: boolean
    readonly error: string | null
  }
  readonly TestHostConnectionButton: {
    readonly disabled: boolean
    readonly loading: boolean
  }
  readonly DeleteHostConfirmDialog: {
    readonly open: boolean
    readonly hostName: string | null
    readonly submitting: boolean
    readonly error: string | null
  }
  readonly meta: {
    readonly urlHostParam: string | null
    readonly globalLoggedOutCount: number
  }
}

export const deriveHostsView = (state: HostsState): HostsView => {
  const isSettingsPage = state.activeFeature === HOST_FEATURE_KEY
  const localLabel = state.local?.displayName || "本机"
  const tabs: HostTabProjection[] = [
    {
      id: LOCAL_HOST_ID,
      label: localLabel,
      isLocal: true,
      subtitle: state.local?.registeredIp
        ? `${state.local.registeredIp}:${state.local.port}`
        : "本机",
      active: state.activeHostId === LOCAL_HOST_ID && !isSettingsPage,
    },
    ...state.remoteHosts
      .filter((item) => item.enabled)
      .map((item) => ({
        id: item.id,
        label: item.name,
        isLocal: false,
        subtitle: `${item.host}:${item.port}`,
        active: state.activeHostId === item.id && !isSettingsPage,
      })),
  ]

  const featureError = isSettingsPage
    ? null
    : (state.featureErrorByHost[state.activeHostId] ?? null)

  const formOverlay = state.overlay.kind === "host_form" ? state.overlay : null
  const deleteOverlay =
    state.overlay.kind === "delete_confirm" ? state.overlay : null

  return {
    HostTabsBar: {
      visible: state.phase === "ready",
      tabs,
    },
    HostSettingsTrigger: {
      active: isSettingsPage,
    },
    HostFeatureOutlet: {
      visible: !isSettingsPage,
      scopedHostId: state.activeHostId,
      feature: state.activeFeature,
    },
    HostFeatureErrorFallback: {
      visible: featureError !== null,
      message: featureError,
    },
    HostSettingsPage: {
      visible: isSettingsPage,
    },
    LocalMdnsCard: {
      visible: isSettingsPage && state.local !== null,
      registeredIp: state.local?.registeredIp ?? null,
      listenAddress: state.local
        ? `${state.local.listenHost}:${state.local.port}`
        : "0.0.0.0:51510",
      saving: state.savingLocal,
    },
    DiscoveredHostsCard: {
      visible: isSettingsPage,
      refreshing: state.discovering,
      error: state.discoverError,
      count: state.discovered.length,
    },
    RemoteHostsCard: {
      visible: isSettingsPage,
      count: state.remoteHosts.length,
    },
    AddOrEditHostDialog: {
      open: formOverlay !== null,
      mode: formOverlay?.mode ?? null,
      prefilledIp: formOverlay ? formOverlay.host : null,
      testing: formOverlay?.testing ?? false,
      submitting: formOverlay?.submitting ?? false,
      error: formOverlay?.error ?? null,
    },
    TestHostConnectionButton: {
      disabled: !formOverlay || formOverlay.testing || formOverlay.submitting,
      loading: formOverlay?.testing ?? false,
    },
    DeleteHostConfirmDialog: {
      open: deleteOverlay !== null,
      hostName: deleteOverlay?.hostName ?? null,
      submitting: deleteOverlay?.submitting ?? false,
      error: deleteOverlay?.error ?? null,
    },
    meta: {
      urlHostParam:
        state.activeHostId === LOCAL_HOST_ID ? null : state.activeHostId,
      globalLoggedOutCount: state.globalLoggedOutCount,
    },
  }
}
