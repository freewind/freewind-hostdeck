import { PERM_IDS } from "@shared/permissions"
import { z } from "zod"

export const PermIdSchema = z.enum(PERM_IDS)

export const PermissionAuthStateSchema = z.enum([
  "allowed",
  "denied",
  "limited",
  "declared",
  "none",
])

export const PermissionAppRowSchema = z.object({
  id: z.string(),
  path: z.string(),
  displayPath: z.string(),
  name: z.string(),
  bundleId: z.string().nullable(),
  declared: z.array(PermIdSchema),
  states: z.partialRecord(PermIdSchema, PermissionAuthStateSchema),
  outdated: z.array(PermIdSchema),
  isExternal: z.boolean(),
  command: z.string().nullable(),
  commandLine: z.string(),
})

export const TccAccessStatusSchema = z.enum(["granted", "denied"])

export const PermissionMatrixResponseSchema = z.object({
  tccAccess: TccAccessStatusSchema,
  tccRecordCount: z.number().int(),
  outdatedCount: z.number().int(),
  helperAvailable: z.boolean(),
  scannedAt: z.number(),
  rows: z.array(PermissionAppRowSchema),
})

export const OpenPermissionPanelBodySchema = z.object({
  perm: PermIdSchema,
  path: z.string().optional(),
  displayPath: z.string().optional(),
  name: z.string().optional(),
  /** 是否同时触发原生悬浮可拖拽小面板（或回退 Finder 高亮）。 */
  launchHelper: z.boolean().default(true),
})

export const OpenPanelHelperModeSchema = z.enum([
  "floating-panel",
  "finder-reveal",
  "panel-only",
])

export const OpenPermissionPanelResponseSchema = z.object({
  opened: z.boolean(),
  helperMode: OpenPanelHelperModeSchema,
  clipboardCopied: z.boolean(),
  anchor: z.string(),
  message: z.string(),
})

export const RevealPermissionTargetBodySchema = z.object({
  path: z.string().trim().min(1, "缺少应用路径"),
})

export const ResetPermissionBodySchema = z.object({
  perm: PermIdSchema,
  bundleId: z.string().trim().min(1, "缺少 Bundle ID"),
})

export const ResetAllPermissionsBodySchema = z.object({
  bundleId: z.string().trim().min(1, "缺少 Bundle ID"),
})

export const ClearOutdatedTargetSchema = z.object({
  perm: PermIdSchema,
  bundleId: z.string().trim().min(1),
})

export const ClearOutdatedPermissionsBodySchema = z.object({
  targets: z.array(ClearOutdatedTargetSchema).min(1).max(200),
})

export const ClearOutdatedPermissionsResponseSchema = z.object({
  cleared: z.array(ClearOutdatedTargetSchema),
  failed: z.array(
    ClearOutdatedTargetSchema.extend({
      reason: z.string(),
    })
  ),
  message: z.string(),
})
