import { z } from "@hono/zod-openapi"

export const GroupStagePacingSchema = z.enum(["slow", "normal", "fast"])
export type GroupStagePacing = z.infer<typeof GroupStagePacingSchema>

export const GroupStageLineTriggerSchema = z.enum(["after_prev", "manual"])
export type GroupStageLineTrigger = z.infer<typeof GroupStageLineTriggerSchema>

export const GroupStageLineStatusSchema = z.enum([
  "pending",
  "waiting",
  "sending",
  "sent",
  "skipped",
  "failed",
  "unknown",
])
export type GroupStageLineStatus = z.infer<typeof GroupStageLineStatusSchema>

export const GroupStageRunStatusSchema = z.enum([
  "idle",
  "running",
  "paused",
  "completed",
  "failed",
  "stopped",
])
export type GroupStageRunStatus = z.infer<typeof GroupStageRunStatusSchema>

export const GroupStageNapcatSlotSchema = z.object({
  id: z.string().min(1).max(160),
  kind: z.literal("napcat"),
  hostId: z.string().min(1).max(100),
  hostLabel: z.string().min(1).max(100),
  hostAddress: z.string().nullable().default(null),
  instanceName: z.string().min(1).max(64),
  displayName: z.string().nullable().default(null),
  state: z.string().nullable().default(null),
  webUiUrl: z.string().nullable().default(null),
  personaId: z.string().max(64).default(""),
  roleHint: z.string().max(200).default(""),
  targetIdOverride: z.string().max(32).default(""),
})

export const GroupStageAndroidSlotSchema = z.object({
  id: z.string().min(1).max(160),
  kind: z.literal("android"),
  serial: z.string().min(1).max(120),
  displayName: z.string().min(1).max(100),
  hostId: z.string().nullable().default(null),
  hostLabel: z.string().min(1).max(100),
  personaId: z.string().max(64).default(""),
  roleHint: z.string().max(200).default(""),
  targetIdOverride: z.string().max(32).default(""),
})

export const GroupStageLinuxQqSlotSchema = z.object({
  id: z.string().min(1).max(160),
  kind: z.literal("linux-qq"),
  hostId: z.string().min(1).max(100),
  hostLabel: z.string().min(1).max(100),
  hostAddress: z.string().nullable().default(null),
  instanceName: z.string().min(1).max(64),
  displayName: z.string().nullable().default(null),
  state: z.string().nullable().default(null),
  personaId: z.string().max(64).default(""),
  roleHint: z.string().max(200).default(""),
  targetIdOverride: z.string().max(120).default(""),
})

export const GroupStageSlotSchema = z.discriminatedUnion("kind", [
  GroupStageNapcatSlotSchema,
  GroupStageAndroidSlotSchema,
  GroupStageLinuxQqSlotSchema,
])
export type GroupStageSlot = z.infer<typeof GroupStageSlotSchema>

export const GroupStageSceneSchema = z.object({
  id: z.string(),
  name: z.string(),
  targetGroupId: z.string(),
  targetGroupName: z.string(),
  rawMaterial: z.string(),
  styleNotes: z.string(),
  pacing: GroupStagePacingSchema,
  targetTurns: z.number().int().min(1).max(40),
  providerId: z.string(),
  modelId: z.string(),
  thinkingLevel: z.string(),
  slots: z.array(GroupStageSlotSchema),
  createdAt: z.number(),
  updatedAt: z.number(),
})
export type GroupStageScene = z.infer<typeof GroupStageSceneSchema>

export const GroupStageSceneSummarySchema = GroupStageSceneSchema.extend({
  lineCount: z.number().int().min(0),
  sentCount: z.number().int().min(0),
  runStatus: GroupStageRunStatusSchema,
})
export type GroupStageSceneSummary = z.infer<
  typeof GroupStageSceneSummarySchema
>

export const GroupStageScenesResponseSchema = z.object({
  scenes: z.array(GroupStageSceneSummarySchema),
})
export type GroupStageScenesResponse = z.infer<
  typeof GroupStageScenesResponseSchema
>

export const GroupStageSceneCreateBodySchema = z.object({
  name: z.string().trim().min(1, "请输入场景名称").max(80),
  targetGroupId: z.string().trim().max(32).default(""),
  targetGroupName: z.string().trim().max(120).default(""),
  rawMaterial: z.string().max(20_000).default(""),
  styleNotes: z.string().max(1_000).default(""),
  pacing: GroupStagePacingSchema.default("normal"),
  targetTurns: z.number().int().min(1).max(40).default(10),
  providerId: z.string().trim().max(256).default(""),
  modelId: z.string().trim().max(256).default(""),
  thinkingLevel: z.string().trim().max(32).default(""),
  slots: z.array(GroupStageSlotSchema).max(20).default([]),
})
export type GroupStageSceneCreateBody = z.input<
  typeof GroupStageSceneCreateBodySchema
>

export const GroupStageSceneUpdateBodySchema =
  GroupStageSceneCreateBodySchema.partial()
export type GroupStageSceneUpdateBody = z.input<
  typeof GroupStageSceneUpdateBodySchema
>

export const GroupStageLineSchema = z.object({
  id: z.string(),
  sceneId: z.string(),
  position: z.number().int().min(0),
  slotId: z.string(),
  speakerLabel: z.string(),
  text: z.string(),
  delaySec: z.number().int().min(0).max(3600),
  trigger: GroupStageLineTriggerSchema,
  note: z.string(),
  status: GroupStageLineStatusSchema,
  sentAt: z.number().nullable(),
  error: z.string().nullable(),
})
export type GroupStageLine = z.infer<typeof GroupStageLineSchema>

export const GroupStageRunLogSchema = z.object({
  id: z.string(),
  ts: z.number(),
  level: z.enum(["info", "warn", "error"]),
  lineId: z.string().nullable(),
  speakerLabel: z.string().nullable(),
  message: z.string(),
})
export type GroupStageRunLog = z.infer<typeof GroupStageRunLogSchema>

export const GroupStageRunStateSchema = z.object({
  status: GroupStageRunStatusSchema,
  dryRun: z.boolean(),
  activeLineId: z.string().nullable(),
  nextSendAt: z.number().nullable(),
  startedAt: z.number().nullable(),
  finishedAt: z.number().nullable(),
  error: z.string().nullable(),
  logs: z.array(GroupStageRunLogSchema),
})
export type GroupStageRunState = z.infer<typeof GroupStageRunStateSchema>

export const GroupStageSceneDetailSchema = z.object({
  scene: GroupStageSceneSchema,
  lines: z.array(GroupStageLineSchema),
  run: GroupStageRunStateSchema,
})
export type GroupStageSceneDetail = z.infer<typeof GroupStageSceneDetailSchema>

export const GroupStageCompileBodySchema = z.object({
  mode: z.enum(["replace", "append"]).default("replace"),
  rawMaterial: z.string().max(20_000).optional(),
  styleNotes: z.string().max(1_000).optional(),
  pacing: GroupStagePacingSchema.optional(),
  targetTurns: z.number().int().min(2).max(30).optional(),
  providerId: z.string().trim().max(256).optional(),
  modelId: z.string().trim().max(256).optional(),
  thinkingLevel: z.string().trim().max(32).optional(),
  slots: z.array(GroupStageSlotSchema).max(20).optional(),
})
export type GroupStageCompileBody = z.input<typeof GroupStageCompileBodySchema>

export const GroupStageLineCreateBodySchema = z.object({
  slotId: z.string().trim().min(1),
  speakerLabel: z.string().trim().max(100).optional(),
  text: z.string().trim().min(1, "请输入台词内容").max(4000),
  delaySec: z.number().int().min(0).max(3600).default(8),
  trigger: GroupStageLineTriggerSchema.default("after_prev"),
  note: z.string().trim().max(200).default(""),
})
export type GroupStageLineCreateBody = z.input<
  typeof GroupStageLineCreateBodySchema
>

export const GroupStageLineUpdateBodySchema = z.object({
  slotId: z.string().trim().min(1).optional(),
  speakerLabel: z.string().trim().max(100).optional(),
  text: z.string().trim().min(1).max(4000).optional(),
  delaySec: z.number().int().min(0).max(3600).optional(),
  trigger: GroupStageLineTriggerSchema.optional(),
  note: z.string().trim().max(200).optional(),
  status: GroupStageLineStatusSchema.optional(),
})
export type GroupStageLineUpdateBody = z.input<
  typeof GroupStageLineUpdateBodySchema
>

export const GroupStageLinesReorderBodySchema = z.object({
  lineIds: z.array(z.string().min(1)).max(500),
})
export type GroupStageLinesReorderBody = z.input<
  typeof GroupStageLinesReorderBodySchema
>

export const GroupStageRunStartBodySchema = z.object({
  dryRun: z.boolean().default(false),
})
export type GroupStageRunStartBody = z.input<
  typeof GroupStageRunStartBodySchema
>

export const GroupStageScenePathSchema = z.object({
  sceneId: z.string().trim().min(1).max(80),
})

export const GroupStageLinePathSchema = z.object({
  sceneId: z.string().trim().min(1).max(80),
  lineId: z.string().trim().min(1).max(80),
})
