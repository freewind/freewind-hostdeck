/**
 * Hosts 模块状态机领域类型定义（SSOT）。
 * 全量使用纯 type，禁止 interface / enum / any。
 */

import type {
  DiscoveredHostItem,
  HostTestResult,
  LocalHostInfo,
  RemoteHostSummary,
} from "./protocol"
import type { HostSource } from "./storage"

export type HostOverlayState =
  | { readonly kind: "none" }
  | {
      readonly kind: "host_form"
      readonly mode: "create" | "edit"
      readonly editingHostId: string | null
      readonly name: string
      readonly host: string
      readonly port: number
      readonly password: string
      readonly source: HostSource
      readonly instanceId: string | null
      readonly enabled: boolean
      readonly testing: boolean
      readonly testResult: HostTestResult | null
      readonly submitting: boolean
      readonly error: string | null
    }
  | {
      readonly kind: "delete_confirm"
      readonly hostId: string
      readonly hostName: string
      readonly hostAddress: string
      readonly submitting: boolean
      readonly error: string | null
    }

export type HostWorkspacePhase = "loading" | "ready" | "error"

export type HostsState = {
  readonly phase: HostWorkspacePhase
  readonly loadError: string | null
  readonly activeHostId: string
  readonly activeFeature: string
  readonly local: LocalHostInfo | null
  readonly remoteHosts: readonly RemoteHostSummary[]
  readonly discovered: readonly DiscoveredHostItem[]
  readonly discovering: boolean
  readonly discoverError: string | null
  readonly savingLocal: boolean
  readonly localSaveError: string | null
  readonly featureErrorByHost: Readonly<Record<string, string | null>>
  readonly globalLoggedOutCount: number
  readonly overlay: HostOverlayState
}

export type HostsEvent =
  | {
      readonly type: "LOAD_OK"
      readonly local: LocalHostInfo
      readonly remoteHosts: readonly RemoteHostSummary[]
      readonly discovered: readonly DiscoveredHostItem[]
      readonly urlHostParam?: string
    }
  | { readonly type: "LOAD_ERR"; readonly message: string }
  | { readonly type: "SELECT_HOST_TAB"; readonly hostId: string }
  | { readonly type: "SELECT_FEATURE"; readonly feature: string }
  | { readonly type: "OPEN_HOST_SETTINGS" }
  | { readonly type: "START_DISCOVER" }
  | {
      readonly type: "DISCOVER_OK"
      readonly discovered: readonly DiscoveredHostItem[]
    }
  | { readonly type: "DISCOVER_ERR"; readonly message: string }
  | { readonly type: "SAVE_LOCAL_START" }
  | { readonly type: "SAVE_LOCAL_OK"; readonly local: LocalHostInfo }
  | { readonly type: "SAVE_LOCAL_ERR"; readonly message: string }
  | { readonly type: "OPEN_MANUAL_ADD_DIALOG" }
  | { readonly type: "SELECT_DISCOVERED_HOST"; readonly instanceId: string }
  | { readonly type: "OPEN_EDIT_HOST_DIALOG"; readonly hostId: string }
  | {
      readonly type: "UPDATE_HOST_FORM"
      readonly patch: {
        readonly name?: string
        readonly host?: string
        readonly port?: number
        readonly password?: string
        readonly enabled?: boolean
      }
    }
  | { readonly type: "TEST_HOST_START" }
  | { readonly type: "TEST_HOST_DONE"; readonly result: HostTestResult }
  | { readonly type: "SUBMIT_HOST_FORM" }
  | {
      readonly type: "SUBMIT_HOST_OK"
      readonly remoteHosts: readonly RemoteHostSummary[]
    }
  | { readonly type: "SUBMIT_HOST_ERR"; readonly message: string }
  | { readonly type: "OPEN_DELETE_CONFIRM"; readonly hostId: string }
  | { readonly type: "CONFIRM_DELETE_HOST" }
  | {
      readonly type: "DELETE_HOST_OK"
      readonly remoteHosts: readonly RemoteHostSummary[]
    }
  | { readonly type: "DELETE_HOST_ERR"; readonly message: string }
  | { readonly type: "CLOSE_OVERLAY" }
  | {
      readonly type: "FEATURE_HTTP_ERROR"
      readonly hostId: string
      readonly status: number
      readonly hasUpstreamProxyHeader: boolean
      readonly message: string
    }
  | { readonly type: "CLEAR_FEATURE_ERROR"; readonly hostId: string }
