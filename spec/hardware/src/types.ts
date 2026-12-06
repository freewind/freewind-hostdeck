/**
 * 硬件页（Hardware）纯状态机类型定义（SSOT）。
 */

import type { HardwareGroupKey, HardwareOverview } from "./protocol"

/** 页面数据加载互斥模式。 */
export type HardwareLoadMode = "loading" | "ready" | "error"

export type ClipboardStatus = "idle" | "copied" | "failed"

export type HardwareState = {
  readonly mode: HardwareLoadMode
  readonly isFetching: boolean
  readonly data: HardwareOverview | null
  readonly error: string | null
  /** 已折叠的卡片分组；9 个分组默认全部展开，故初始为空。 */
  readonly collapsedGroups: readonly HardwareGroupKey[]
  /** 当前页面上用户点开明文查看的敏感字段键（仅影响本页展示，不影响导出/复制）。 */
  readonly revealedKeys: readonly string[]
  readonly clipboardStatus: ClipboardStatus
  readonly exportCount: number
}

export type HardwareEvent =
  | { readonly type: "LOAD_OK"; readonly data: HardwareOverview }
  | { readonly type: "LOAD_ERR"; readonly message: string }
  | { readonly type: "REQUEST_REFRESH" }
  | { readonly type: "TOGGLE_GROUP"; readonly group: HardwareGroupKey }
  | { readonly type: "TOGGLE_SENSITIVE"; readonly key: string }
  | { readonly type: "HIDE_ALL_SENSITIVE" }
  | { readonly type: "COPY_OK" }
  | { readonly type: "COPY_ERR" }
  | { readonly type: "REQUEST_EXPORT" }
