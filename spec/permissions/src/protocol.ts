/**
 * Permissions 模块前后端协议、校验与批量清除纯规则（SSOT）。
 */

import {
  getPermDefinition,
  hasTccRecord,
  PERM_DEFINITIONS,
  PERM_IDS,
  type PermId,
  type PermissionAppRow,
} from "./storage"

export const PERMISSIONS_API_PATHS = {
  matrix: "/api/permissions/matrix",
  openPanel: "/api/permissions/open-panel",
  reveal: "/api/permissions/reveal",
  reset: "/api/permissions/reset",
  resetAll: "/api/permissions/reset-all",
  clearOutdated: "/api/permissions/clear-outdated",
  icon: "/api/permissions/icon",
} as const

export type TccAccessStatus = "granted" | "denied"

export type OutdatedResetTarget = {
  readonly perm: PermId
  readonly bundleId: string
}

export type PermissionMatrixResponse = {
  readonly tccAccess: TccAccessStatus
  readonly tccRecordCount: number
  readonly outdatedCount: number
  readonly helperAvailable: boolean
  readonly scannedAt: number
  readonly rows: readonly PermissionAppRow[]
}

export type OpenPanelHelperMode =
  | "floating-panel"
  | "finder-reveal"
  | "panel-only"

export type OpenPanelResponse = {
  readonly opened: boolean
  readonly helperMode: OpenPanelHelperMode
  readonly clipboardCopied: boolean
  readonly anchor: string
  readonly message: string
}

export const isValidPermId = (value: string): value is PermId =>
  (PERM_IDS as readonly string[]).includes(value)

export const isValidBundleId = (bundleId: string): boolean =>
  /^[a-zA-Z0-9.-]+$/.test(bundleId) && bundleId.length <= 255

export const buildSystemPreferencesUrl = (perm: PermId): string => {
  const def = getPermDefinition(perm)
  return `x-apple.systempreferences:com.apple.preference.security?${def.anchor}`
}

/** 收集可批量清除的失效条目：跳过无法由应用自行重新申请的权限与无 bundleId 的记录。 */
export const collectBatchOutdatedTargets = (
  rows: readonly PermissionAppRow[]
): readonly OutdatedResetTarget[] => {
  const seen = new Set<string>()
  const targets: OutdatedResetTarget[] = []
  for (const row of rows) {
    if (!row.bundleId) continue
    for (const permId of row.outdated) {
      const def = getPermDefinition(permId)
      if (!def.canSelfRequest) continue
      const key = `${def.tccutilName}|${row.bundleId}`
      if (seen.has(key)) continue
      seen.add(key)
      targets.push({ perm: permId, bundleId: row.bundleId })
    }
  }
  return targets
}

/** 生成「重置该应用全部权限」二次确认文案，明确列出受影响权限与需手动加回项。 */
export const formatResetAllWarning = (row: PermissionAppRow): string => {
  const recorded = PERM_DEFINITIONS.filter((def) =>
    hasTccRecord(row.states[def.id])
  )
  const manual = recorded.filter((def) => !def.canSelfRequest)
  const lines = [`tccutil reset All ${row.bundleId ?? "—"}`]
  if (recorded.length > 0) {
    lines.push(`将清除：${recorded.map((d) => d.fullTitle).join("、")}`)
  }
  if (manual.length > 0) {
    lines.push(
      `其中「${manual.map((d) => d.fullTitle).join("、")}」清掉后无法由应用自行重新申请，需要到系统设置手动添加。`
    )
  }
  return lines.join("\n\n")
}

export const filterPermissionRows = (
  rows: readonly PermissionAppRow[],
  query: string
): readonly PermissionAppRow[] => {
  const trimmed = query.trim().toLowerCase()
  if (!trimmed) return rows
  return rows.filter(
    (row) =>
      row.name.toLowerCase().includes(trimmed) ||
      (row.bundleId?.toLowerCase().includes(trimmed) ?? false) ||
      row.displayPath.toLowerCase().includes(trimmed)
  )
}
