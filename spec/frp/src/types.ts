/**
 * FRP 页面状态机类型定义：State / Overlay / Event（SSOT）。
 *
 * 约定：
 * - 不存储可派生的布尔值（如 dirty、probing、editProtected），统一由 deriveFrpView 推导。
 * - 所有弹窗纳入互斥的 FrpOverlay 联合类型。
 */

import type {
  FrpConfig,
  FrpProbe,
  FrpProxy,
  FrpProxyFormInput,
  FrpTypeFilter,
} from "./protocol"

export type FrpLoadStatus = "idle" | "loading" | "ready" | "error"

export type FrpSaveStatus =
  | { readonly kind: "idle" }
  | { readonly kind: "submitting"; readonly requestId: string }
  | {
      readonly kind: "running_task"
      readonly requestId: string
      readonly taskId: string
    }
  | {
      readonly kind: "unknown"
      readonly requestId: string
      readonly message: string
    }

export type FrpOverlay =
  | { readonly kind: "none" }
  | {
      readonly kind: "proxyForm"
      readonly mode: "create" | "edit"
      readonly editing: FrpProxy | null
      readonly formError: string | null
    }
  | {
      readonly kind: "deleteProxy"
      readonly target: FrpProxy
    }
  | {
      readonly kind: "discardDraft"
      readonly reloading: boolean
    }

export type FrpState = {
  readonly loadStatus: FrpLoadStatus
  readonly loadError: string | null
  /** 磁盘最新读到的配置。 */
  readonly persisted: FrpConfig | null
  /** 本地编辑中的草稿；未编辑时为 null，界面优先读取 draft ?? persisted。 */
  readonly draft: FrpConfig | null
  /** 磁盘上最近确认保存的指纹。 */
  readonly savedSignature: string | null
  /** 写盘任务状态（200 完成 / 202 后台运行 / 连接中断结果未知）。 */
  readonly saveStatus: FrpSaveStatus
  readonly lastSaveError: string | null
  /** 本地筛选与展开态。 */
  readonly search: string
  readonly typeFilter: FrpTypeFilter
  readonly selectedName: string | null
  readonly serverExpanded: boolean
  readonly previewExpanded: boolean
  /** 探测结果与进行中集合。 */
  readonly probes: Readonly<Record<string, FrpProbe>>
  readonly probingNames: readonly string[]
  readonly probingAll: boolean
  /** 互斥浮层/弹窗状态。 */
  readonly overlay: FrpOverlay
}

export type FrpEvent =
  | { readonly type: "FETCH_CONFIG_START" }
  | { readonly type: "FETCH_CONFIG_OK"; readonly config: FrpConfig }
  | { readonly type: "FETCH_CONFIG_ERR"; readonly message: string }
  | { readonly type: "SET_SEARCH"; readonly search: string }
  | { readonly type: "SET_TYPE_FILTER"; readonly filter: FrpTypeFilter }
  | { readonly type: "SELECT_PROXY"; readonly name: string | null }
  | { readonly type: "TOGGLE_SERVER_DETAILS"; readonly expanded?: boolean }
  | { readonly type: "TOGGLE_TOML_PREVIEW"; readonly expanded?: boolean }
  | { readonly type: "OPEN_CREATE_PROXY" }
  | { readonly type: "OPEN_EDIT_PROXY"; readonly name: string }
  | { readonly type: "SUBMIT_PROXY_FORM"; readonly form: FrpProxyFormInput }
  | { readonly type: "OPEN_DELETE_PROXY"; readonly name: string }
  | { readonly type: "CONFIRM_DELETE_PROXY" }
  | { readonly type: "OPEN_DISCARD_DRAFT" }
  | { readonly type: "CONFIRM_DISCARD_DRAFT" }
  | { readonly type: "DISCARD_DRAFT_OK"; readonly config: FrpConfig }
  | { readonly type: "DISCARD_DRAFT_ERR"; readonly message: string }
  | { readonly type: "CLOSE_OVERLAY" }
  | { readonly type: "REQUEST_SAVE"; readonly requestId: string }
  | { readonly type: "SAVE_OK"; readonly savedSignature: string }
  | { readonly type: "SAVE_ACCEPTED"; readonly taskId: string }
  | { readonly type: "SAVE_ERR"; readonly message: string }
  | { readonly type: "SAVE_UNKNOWN"; readonly message: string }
  | { readonly type: "RECONCILE_SAVED_OK"; readonly config: FrpConfig }
  | { readonly type: "RECONCILE_SAVED_ERR"; readonly message: string }
  | { readonly type: "START_PROBE"; readonly name: string }
  | { readonly type: "START_PROBE_ALL" }
  | {
      readonly type: "PROBE_RESULT"
      readonly name: string
      readonly probe: FrpProbe
    }
  | { readonly type: "PROBE_ERR"; readonly name: string }
  | { readonly type: "FINISH_PROBE_ALL" }
