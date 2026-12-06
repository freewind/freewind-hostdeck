/**
 * 硬件页（Hardware）无副作用视图派生函数（SSOT）。
 */

import {
  HARDWARE_GROUP_KEYS,
  type HardwareGroupKey,
  hardwareOverviewText,
} from "./protocol"
import type { ClipboardStatus, HardwareState } from "./types"

export type HardwareView = {
  readonly PageHeaderRegion: {
    readonly loading: boolean
  }
  readonly CopyTextButton: {
    readonly disabled: boolean
    readonly clipboardStatus: ClipboardStatus
  }
  readonly ExportTextButton: {
    readonly disabled: boolean
    readonly exportCount: number
  }
  readonly RefreshButton: {
    readonly disabled: boolean
    readonly loading: boolean
  }
  readonly ErrorAlertBanner: {
    readonly visible: boolean
    readonly message: string | null
  }
  readonly LoadingSkeletonGrid: {
    readonly visible: boolean
  }
  readonly EmptyHardwareState: {
    readonly visible: boolean
  }
  readonly HardwareGroupsGrid: {
    readonly visible: boolean
    readonly sampledAt: number | null
    readonly expandedGroups: readonly HardwareGroupKey[]
    readonly collapsedCount: number
    readonly revealedCount: number
  }
  readonly ExportPayload: {
    readonly available: boolean
    /** 无论页面上点开了多少敏感字段，导出与复制文本始终脱敏。 */
    readonly alwaysRedacted: true
    readonly redactedText: string | null
  }
}

export const deriveHardwareView = (state: HardwareState): HardwareView => {
  const hasData = state.data !== null
  const isInitialPending = state.mode === "loading" && !hasData
  const expandedGroups = HARDWARE_GROUP_KEYS.filter(
    (group) => !state.collapsedGroups.includes(group)
  )

  return {
    PageHeaderRegion: {
      loading: isInitialPending,
    },
    CopyTextButton: {
      disabled: !hasData,
      clipboardStatus: state.clipboardStatus,
    },
    ExportTextButton: {
      disabled: !hasData,
      exportCount: state.exportCount,
    },
    RefreshButton: {
      disabled: state.isFetching,
      loading: state.isFetching,
    },
    ErrorAlertBanner: {
      visible: state.error !== null,
      message: state.error,
    },
    LoadingSkeletonGrid: {
      visible: isInitialPending,
    },
    EmptyHardwareState: {
      visible: !isInitialPending && !hasData && state.error === null,
    },
    HardwareGroupsGrid: {
      visible: hasData,
      sampledAt: state.data?.sampledAt ?? null,
      expandedGroups,
      collapsedCount: state.collapsedGroups.length,
      revealedCount: state.revealedKeys.length,
    },
    ExportPayload: {
      available: hasData,
      alwaysRedacted: true,
      redactedText: state.data ? hardwareOverviewText(state.data) : null,
    },
  }
}
