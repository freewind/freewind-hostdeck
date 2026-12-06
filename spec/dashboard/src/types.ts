/**
 * 概览页（Dashboard）纯状态机类型定义（SSOT）。
 *
 * 仅使用 `type`，严禁 `interface`。
 */

import type { DashboardFeatureTarget } from "./ports"
import type {
  DashboardOverview,
  PortInfo,
  ProcessInfo,
  ProcessSortKey,
} from "./protocol"

/** 自动刷新互斥模式：轮询中 vs 已暂停。 */
export type DashboardRefreshMode = "polling" | "paused"

export type DashboardState = {
  readonly refreshMode: DashboardRefreshMode
  readonly overviewPending: boolean
  readonly overview: DashboardOverview | null
  readonly overviewError: string | null
  readonly processes: readonly ProcessInfo[]
  readonly processesError: string | null
  readonly ports: readonly PortInfo[]
  readonly portsError: string | null
  readonly processSortKey: ProcessSortKey
  readonly processDescending: boolean
  readonly refreshRequestSeq: number
  readonly lastNavigatedFeature: DashboardFeatureTarget | null
}

export type DashboardEvent =
  | { readonly type: "TOGGLE_PAUSED" }
  | { readonly type: "SET_PAUSED"; readonly paused: boolean }
  | { readonly type: "SET_PROCESS_SORT"; readonly key: ProcessSortKey }
  | { readonly type: "REQUEST_REFRESH" }
  | { readonly type: "OVERVIEW_OK"; readonly overview: DashboardOverview }
  | { readonly type: "OVERVIEW_ERR"; readonly message: string }
  | {
      readonly type: "PROCESSES_OK"
      readonly processes: readonly ProcessInfo[]
    }
  | { readonly type: "PROCESSES_ERR"; readonly message: string }
  | { readonly type: "PORTS_OK"; readonly ports: readonly PortInfo[] }
  | { readonly type: "PORTS_ERR"; readonly message: string }
  | {
      readonly type: "NAVIGATE_FEATURE"
      readonly feature: DashboardFeatureTarget
    }
