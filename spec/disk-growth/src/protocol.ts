/**
 * 磁盘增长模块前后端契约 DTO、错误码与同构纯规则（SSOT）。
 *
 * 对应源码：
 * - `src/shared/api-contract/schemas/disk-growth.ts`
 * - `src/shared/api-contract/routes/disk-growth.ts`
 * - `src/web/features/disk-growth/queries.ts`
 * - `src/web/features/disk-growth/DiskGrowthPage/DiskGrowthPage.tsx`
 * - `src/web/features/disk-growth/IcicleChart/IcicleChart.tsx`
 */

import { DISK_GROWTH_SCAN_POLICY } from "./storage"

export type DiskGrowthViewMode = "growth" | "size" | "icicle"
export type DiskGrowthSortKey = "name" | "size" | "delta"

export type ScanSnapshot = {
  readonly id: number
  readonly startedAt: number
  readonly finishedAt: number | null
  readonly totalSize: number
  readonly dirCount: number
  readonly fileCount: number
  readonly errorCount: number
  readonly foldedCount: number
}

export type GrowthEntry = {
  readonly path: string
  readonly name: string
  readonly kind: "dir" | "file"
  readonly size: number
  readonly delta: number
  readonly folded: boolean
}

export type TreeNode = {
  readonly path: string
  readonly name: string
  readonly kind: "dir" | "file"
  readonly size: number
  readonly delta: number
  readonly folded: boolean
  readonly children: readonly TreeNode[]
}

export type ScanTaskResult = {
  readonly snapshotId: number | null
  readonly saved: boolean
  readonly baselineSnapshotId: number | null
  readonly deltaTotalSize: number | null
  readonly deltaFileCount: number | null
  readonly fileCount: number
  readonly dirCount: number
  readonly totalSize: number
}

export type DiskSnapshotDeleteResult = {
  readonly removed: number
}

export type ActionResponse = {
  readonly message: string
}

export type TaskAccepted = {
  readonly taskId: string
  readonly kind: string
  readonly status: "running"
  readonly startedAt: number
}

export type DiskGrowthExecutionResult<T> =
  | { readonly kind: "completed"; readonly body: T }
  | { readonly kind: "accepted"; readonly task: TaskAccepted }

export type DiskGrowthErrorCode =
  | "INVALID_SCAN_IDS"
  | "FD_BINARY_MISSING"
  | "SCAN_TIMEOUT"
  | "SCAN_EMPTY_UNTRUSTED"
  | "PATH_NOT_ABSOLUTE"
  | "PATH_NOT_FOUND"
  | "ALREADY_IN_TRASH"
  | "TASK_CONFLICT"
  | "INTERNAL_ERROR"

export const DISK_GROWTH_API_ENDPOINTS = {
  listScans: { method: "GET", path: "/api/disk-growth/scans" },
  listEntries: { method: "GET", path: "/api/disk-growth/entries" },
  subtree: { method: "GET", path: "/api/disk-growth/tree" },
  startScan: { method: "POST", path: "/api/disk-growth/scan" },
  revealEntry: { method: "POST", path: "/api/disk-growth/reveal" },
  deleteScans: { method: "DELETE", path: "/api/disk-growth/scans" },
  trashEntry: { method: "DELETE", path: "/api/disk-growth/entry" },
} as const

export const DEFAULT_SORT_BY_VIEW: Readonly<
  Record<DiskGrowthViewMode, DiskGrowthSortKey>
> = {
  growth: "delta",
  size: "size",
  icicle: "size",
}

export const scanTaskTarget = (root: string): string => `scan:${root}`

/** 解析 `DELETE /api/disk-growth/scans?scanIds=1,2,3`，仅保留正整数并限 200 条。 */
export const parseDeleteScanIds = (raw: string): readonly number[] => {
  const ids = raw
    .split(",")
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isInteger(value) && value > 0)
  return ids.slice(0, DISK_GROWTH_SCAN_POLICY.maxDeleteScanIds)
}

export type SnapshotSelectionRange = {
  readonly ids: readonly number[]
  readonly scanId: number | null
  readonly baselineScanId: number | null
}

/**
 * 推导当前生效的快照区间与差值基线（与 `useSelectionRange` 完全同构）：
 * - 无选中或选中已失效时，默认选中最新一份，基线取次新一份；
 * - 选中多个端点时，自动补齐列表下标 `[min..max]` 连续区间，
 *   `scanId` 取区间最新一份，`baselineScanId` 取区间最旧一份的更早一份。
 */
export const resolveSelectionRange = (
  snapshots: readonly ScanSnapshot[],
  selection: readonly number[]
): SnapshotSelectionRange => {
  const fallback: SnapshotSelectionRange = {
    ids: snapshots.length > 0 && snapshots[0] ? [snapshots[0].id] : [],
    scanId: snapshots[0]?.id ?? null,
    baselineScanId: snapshots[1]?.id ?? null,
  }
  if (snapshots.length === 0 || selection.length === 0) return fallback
  const indexes = selection
    .map((id) => snapshots.findIndex((snapshot) => snapshot.id === id))
    .filter((index) => index >= 0)
  if (indexes.length === 0) return fallback
  const from = Math.min(...indexes)
  const to = Math.max(...indexes)
  const ids = snapshots.slice(from, to + 1).map((snapshot) => snapshot.id)
  return {
    ids,
    scanId: ids[0] ?? null,
    baselineScanId: snapshots[to + 1]?.id ?? null,
  }
}

/** 合并区间推导：永远保留区间最新一份 `range[0]`，删除其余 `range.slice(1)`。 */
export const computeMergePlan = (
  snapshots: readonly ScanSnapshot[],
  checked: readonly number[]
): {
  readonly keepId: number
  readonly deleteIds: readonly number[]
} | null => {
  if (snapshots.length === 0 || checked.length === 0) return null
  const indexes = checked
    .map((id) => snapshots.findIndex((snapshot) => snapshot.id === id))
    .filter((index) => index >= 0)
  if (indexes.length === 0) return null
  const rangeIds = snapshots
    .slice(Math.min(...indexes), Math.max(...indexes) + 1)
    .map((snapshot) => snapshot.id)
  if (rangeIds.length < 2 || rangeIds[0] === undefined) return null
  return {
    keepId: rangeIds[0],
    deleteIds: rangeIds.slice(1),
  }
}

export const computeSpanDays = (
  snapshots: readonly ScanSnapshot[],
  scanId: number | null,
  baselineScanId: number | null
): number => {
  if (snapshots.length === 0 || scanId === null || baselineScanId === null) {
    return 1
  }
  const newest = snapshots.find((item) => item.id === scanId)
  const baseline = snapshots.find((item) => item.id === baselineScanId)
  if (!newest || !baseline) return 1
  const days = (newest.startedAt - baseline.startedAt) / 86400
  return days > 0 ? days : 1
}

export const sortGrowthEntries = (
  entries: readonly GrowthEntry[],
  sortKey: DiskGrowthSortKey,
  descending: boolean
): readonly GrowthEntry[] => {
  const factor = descending ? -1 : 1
  return [...entries].sort((left, right) => {
    if (sortKey === "name") return left.name.localeCompare(right.name) * factor
    const leftValue = sortKey === "size" ? left.size : left.delta
    const rightValue = sortKey === "size" ? right.size : right.delta
    return (leftValue - rightValue) * factor
  })
}

export type IcicleBlock = {
  readonly path: string
  readonly name: string
  readonly size: number
  readonly depth: number
  readonly start: number
  readonly width: number
  readonly hue: number
  readonly lightness: number
}

export const ICICLE_LAYOUT = {
  rowHeight: 22,
  maxDepth: 4,
  viewWidth: 1000,
  minWidth: 2,
} as const

const hueFor = (index: number, siblings: number, depth: number): number =>
  Math.round((360 * index) / Math.max(1, siblings) + depth * 37 + index * 6) %
  360

/** 分布图纯布局计算：同层宽度等于根宽，子节点按 size 切分父节点宽度，过滤 < 2px 细条。 */
export const buildIcicleBlocks = (root: TreeNode): readonly IcicleBlock[] => {
  const blocks: IcicleBlock[] = [
    {
      path: root.path,
      name: root.name,
      size: root.size,
      depth: 0,
      start: 0,
      width: ICICLE_LAYOUT.viewWidth,
      hue: 215,
      lightness: 62,
    },
  ]

  const walk = (
    node: TreeNode,
    start: number,
    width: number,
    depth: number
  ): void => {
    const children = node.children.filter((child) => child.size > 0)
    const total = children.reduce((sum, child) => sum + child.size, 0)
    if (depth >= ICICLE_LAYOUT.maxDepth || total <= 0) return

    let cursor = start
    children.forEach((child, index) => {
      const childWidth = (child.size / total) * width
      if (childWidth < ICICLE_LAYOUT.minWidth) {
        cursor += childWidth
        return
      }
      blocks.push({
        path: child.path,
        name: child.name,
        size: child.size,
        depth: depth + 1,
        start: cursor,
        width: childWidth,
        hue: hueFor(index, children.length, depth + 1),
        lightness: 58,
      })
      walk(child, cursor, childWidth, depth + 1)
      cursor += childWidth
    })
  }

  walk(root, 0, ICICLE_LAYOUT.viewWidth, 0)
  return blocks
}

/** 校验废纸篓目标路径边界（必须为绝对路径，且不能已在 `~/.Trash` 中）。 */
export const validateTrashTarget = (
  target: string,
  trashDir: string
):
  | { readonly ok: true }
  | {
      readonly ok: false
      readonly code: "PATH_NOT_ABSOLUTE" | "ALREADY_IN_TRASH"
      readonly message: string
    } => {
  if (!target.startsWith("/")) {
    return {
      ok: false,
      code: "PATH_NOT_ABSOLUTE",
      message: "路径必须是绝对路径",
    }
  }
  const normalizedTrash = trashDir.endsWith("/")
    ? trashDir.slice(0, -1)
    : trashDir
  if (target === normalizedTrash || target.startsWith(`${normalizedTrash}/`)) {
    return {
      ok: false,
      code: "ALREADY_IN_TRASH",
      message: "该路径已在废纸篓中",
    }
  }
  return { ok: true }
}

/** 手动对比扫描的摘要文案（不落库，只报相对最新快照的差值）。 */
export const describeManualScanResult = (result: ScanTaskResult): string => {
  if (result.baselineSnapshotId === null) {
    return "扫描完成，暂无历史快照可对比"
  }
  const deltaSize = result.deltaTotalSize ?? 0
  const files = result.deltaFileCount ?? 0
  const fileText =
    files === 0 ? "文件数不变" : `文件 ${files > 0 ? "+" : ""}${files}`
  const sign = deltaSize > 0 ? "+" : ""
  return `与快照 #${result.baselineSnapshotId} 对比：${sign}${deltaSize} B，${fileText}`
}
