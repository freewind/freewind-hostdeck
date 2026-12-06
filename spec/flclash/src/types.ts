/**
 * FlClash 页面状态、互斥浮层与事件定义（SSOT）。
 */

import type {
  ExportProviderSource,
  FlClashAvailability,
  FlClashMode,
  RuleSetMountTarget,
} from "./protocol"

export type FlClashTab =
  | "status"
  | "providers"
  | "ruleSets"
  | "routing"
  | "resources"

export type StatusSubTab = "proxies" | "connections"
export type ResourcesSubTab = "geo" | "runtimeConfig" | "referenceConfig"
export type GeoDbSubTab = "geosite" | "geoip" | "geoipDb" | "asn"
export type ExportOutputFormat = "script" | "yaml"
export type ImportSourceKind = "runtimeConfig" | "legacyMerge"

/** 互斥弹窗状态：同一时刻最多打开一个确认框或业务弹窗。 */
export type FlClashOverlay =
  | { readonly kind: "none" }
  | {
      readonly kind: "confirmCloseConnection"
      readonly connectionId: string
      readonly destination: string
      readonly process: string | null
      readonly submitting: boolean
    }
  | {
      readonly kind: "confirmCloseAllConnections"
      readonly totalCount: number
      readonly submitting: boolean
    }
  | {
      readonly kind: "confirmDeleteRuleSet"
      readonly slug: string
      readonly name: string
      readonly ruleCount: number
      readonly submitting: boolean
    }
  | {
      readonly kind: "viewProfileFile"
      readonly profileId: string
      readonly profileName: string
    }
  | {
      readonly kind: "exportReuse"
      readonly format: ExportOutputFormat
      readonly source: ExportProviderSource
      readonly mounts: readonly RuleSetMountTarget[]
    }
  | {
      readonly kind: "importRules"
      readonly source: ImportSourceKind
      readonly targetSlug: string | null
      readonly submitting: boolean
    }

export type FlClashState = {
  readonly tab: FlClashTab
  readonly statusSubTab: StatusSubTab
  readonly resourcesSubTab: ResourcesSubTab
  readonly geoDbSubTab: GeoDbSubTab
  /** 控制器可用性快照（用于判断热操作是否禁用及顶部状态提示）。 */
  readonly controllerAvailability: FlClashAvailability
  readonly currentMode: FlClashMode | null
  /** 热操作并发锁：防止弱网重复触发。 */
  readonly modePending: boolean
  readonly pendingProxyGroup: string | null
  readonly testingTargets: readonly string[]
  readonly connectionSearch: string
  readonly connectionTotal: number
  /** 规则集工作区状态。 */
  readonly ruleSetSlugs: readonly string[]
  readonly activeRuleSetSlug: string | null
  readonly ruleSetDraftDirty: boolean
  readonly ruleSetSaving: boolean
  /** 生效分流页筛选状态。 */
  readonly routingSearch: string
  readonly routingTargetFilter: string
  readonly overlay: FlClashOverlay
  readonly lastError: string | null
}

export type FlClashEvent =
  | { readonly type: "SELECT_TAB"; readonly tab: FlClashTab }
  | { readonly type: "SELECT_STATUS_SUBTAB"; readonly subTab: StatusSubTab }
  | {
      readonly type: "SELECT_RESOURCES_SUBTAB"
      readonly subTab: ResourcesSubTab
    }
  | { readonly type: "SELECT_GEO_SUBTAB"; readonly subTab: GeoDbSubTab }
  | {
      readonly type: "SYNC_RUNTIME"
      readonly availability: FlClashAvailability
      readonly mode: FlClashMode | null
      readonly connectionTotal: number
    }
  | { readonly type: "SYNC_RULE_SETS"; readonly slugs: readonly string[] }
  | { readonly type: "SET_CONNECTION_SEARCH"; readonly query: string }
  | { readonly type: "SET_ROUTING_SEARCH"; readonly query: string }
  | { readonly type: "SET_ROUTING_TARGET_FILTER"; readonly target: string }
  // 热操作：模式 / 切节点 / 测速
  | { readonly type: "REQUEST_SET_MODE"; readonly mode: FlClashMode }
  | { readonly type: "SET_MODE_OK"; readonly mode: FlClashMode }
  | { readonly type: "SET_MODE_ERR"; readonly message: string }
  | { readonly type: "REQUEST_SELECT_PROXY"; readonly group: string }
  | { readonly type: "SELECT_PROXY_DONE"; readonly error?: string }
  | { readonly type: "REQUEST_TEST_DELAY"; readonly target: string }
  | { readonly type: "TEST_DELAY_DONE"; readonly target: string }
  // 危险动作弹窗：关闭单条/全部连接
  | {
      readonly type: "OPEN_CLOSE_CONNECTION"
      readonly connectionId: string
      readonly destination: string
      readonly process: string | null
    }
  | { readonly type: "OPEN_CLOSE_ALL_CONNECTIONS" }
  | { readonly type: "CONFIRM_CLOSE_CONNECTIONS" }
  | { readonly type: "CLOSE_CONNECTIONS_OK" }
  | { readonly type: "CLOSE_CONNECTIONS_ERR"; readonly message: string }
  // 订阅原文查看弹窗
  | {
      readonly type: "OPEN_PROFILE_FILE"
      readonly profileId: string
      readonly profileName: string
    }
  // 规则集选择、编辑、保存、删除、导出、导入
  | { readonly type: "SELECT_RULE_SET"; readonly slug: string | null }
  | { readonly type: "MARK_RULE_SET_DIRTY"; readonly dirty: boolean }
  | { readonly type: "REQUEST_SAVE_RULE_SET" }
  | { readonly type: "SAVE_RULE_SET_OK"; readonly slug: string }
  | { readonly type: "SAVE_RULE_SET_ERR"; readonly message: string }
  | {
      readonly type: "OPEN_DELETE_RULE_SET"
      readonly slug: string
      readonly name: string
      readonly ruleCount: number
    }
  | { readonly type: "CONFIRM_DELETE_RULE_SET" }
  | { readonly type: "DELETE_RULE_SET_OK"; readonly slug: string }
  | { readonly type: "DELETE_RULE_SET_ERR"; readonly message: string }
  | {
      readonly type: "OPEN_EXPORT_REUSE"
      readonly mounts: readonly RuleSetMountTarget[]
    }
  | { readonly type: "SET_EXPORT_FORMAT"; readonly format: ExportOutputFormat }
  | {
      readonly type: "SET_EXPORT_SOURCE"
      readonly source: ExportProviderSource
    }
  | {
      readonly type: "SET_EXPORT_MOUNTS"
      readonly mounts: readonly RuleSetMountTarget[]
    }
  | { readonly type: "OPEN_IMPORT_RULES"; readonly source: ImportSourceKind }
  | { readonly type: "CONFIRM_IMPORT_RULES" }
  | { readonly type: "IMPORT_RULES_OK"; readonly targetSlug: string }
  | { readonly type: "IMPORT_RULES_ERR"; readonly message: string }
  | { readonly type: "CLOSE_OVERLAY" }
