/**
 * 端口管理页（Ports）纯状态机类型定义（SSOT）。
 *
 * 仅使用 `type`，严禁 `interface`。
 */

import type {
  KillPortProcessResult,
  PortBinding,
  PortExposureFilter,
  PortKillOutcome,
  PortProtocolFilter,
  PortScopeFilter,
  PortSortKey,
  PortView,
} from "./protocol"

export type PortKillFlowMode = "idle" | "confirming" | "submitting"

export type PortKillFlow =
  | { readonly kind: "idle" }
  | {
      readonly kind: "confirming"
      readonly port: number
      readonly pids: readonly number[]
      readonly processNames: readonly string[]
    }
  | {
      readonly kind: "submitting"
      readonly port: number
      readonly pids: readonly number[]
      readonly processNames: readonly string[]
    }

export type PortsState = {
  readonly isDesktop: boolean
  readonly mobileFilterOpen: boolean

  readonly bindingsLoading: boolean
  readonly bindings: readonly PortBinding[]
  readonly bindingsError: string | null
  readonly updatedAtMs: number | null

  readonly view: PortView
  readonly search: string
  readonly protocol: PortProtocolFilter
  readonly scope: PortScopeFilter
  readonly exposure: PortExposureFilter
  readonly expandedPorts: readonly number[]
  readonly selectedPort: number | null
  readonly autoRefresh: boolean

  readonly sortKey: PortSortKey
  readonly sortDescending: boolean

  readonly killFlow: PortKillFlow
  readonly refreshRequestSeq: number
  readonly lastNotice: string | null
  readonly lastKillOutcome: PortKillOutcome | null
  readonly lastKillError: string | null
}

export type PortsEvent =
  | { readonly type: "SET_DESKTOP"; readonly isDesktop: boolean }
  | { readonly type: "SET_MOBILE_FILTER_OPEN"; readonly open: boolean }
  | { readonly type: "CLOSE_TOP_OVERLAY" }
  | {
      readonly type: "BINDINGS_OK"
      readonly bindings: readonly PortBinding[]
      readonly updatedAtMs: number
    }
  | { readonly type: "BINDINGS_ERR"; readonly message: string }
  | { readonly type: "REQUEST_REFRESH" }
  | { readonly type: "SET_VIEW"; readonly view: PortView }
  | { readonly type: "SET_SEARCH"; readonly search: string }
  | { readonly type: "SET_PROTOCOL"; readonly protocol: PortProtocolFilter }
  | { readonly type: "SET_SCOPE"; readonly scope: PortScopeFilter }
  | { readonly type: "SET_EXPOSURE"; readonly exposure: PortExposureFilter }
  | { readonly type: "TOGGLE_EXPANDED"; readonly port: number }
  | { readonly type: "SELECT_PORT"; readonly port: number | null }
  | { readonly type: "SET_AUTO_REFRESH"; readonly enabled: boolean }
  | { readonly type: "SET_SORT"; readonly key: PortSortKey }
  | {
      readonly type: "REQUEST_KILL"
      readonly port: number
      readonly pids: readonly number[]
      readonly processNames: readonly string[]
    }
  | { readonly type: "CANCEL_KILL" }
  | { readonly type: "CONFIRM_KILL" }
  | {
      readonly type: "KILL_OK"
      readonly results: readonly KillPortProcessResult[]
    }
  | { readonly type: "KILL_ERR"; readonly message: string }
