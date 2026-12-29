import { z } from "zod"

export const AiGroupMoodSchema = z.enum([
  "开心",
  "正常",
  "犯困",
  "摸鱼",
  "烦躁",
  "忙碌",
])
export type AiGroupMood = z.infer<typeof AiGroupMoodSchema>

export const AiGroupActivityStatusSchema = z.enum([
  "online",
  "idle",
  "sleeping",
  "disabled",
])
export type AiGroupActivityStatus = z.infer<typeof AiGroupActivityStatusSchema>

export const AiGroupPersonaOriginSchema = z.enum(["wx", "qq", "both"])
export type AiGroupPersonaOrigin = z.infer<typeof AiGroupPersonaOriginSchema>

export const AiGroupSourceAccountSchema = z.object({
  platform: z.enum(["wx", "qq"]),
  accountId: z.string().min(1).max(80),
})
export type AiGroupSourceAccount = z.infer<typeof AiGroupSourceAccountSchema>

export const AiGroupPersonaStateSchema = z.object({
  id: z.string(),
  name: z.string(),
  shortName: z.string(),
  avatarColor: z.string(),
  badge: z.string(),
  origin: AiGroupPersonaOriginSchema,
  tagline: z.string(),
  gender: z.literal("男").default("男"),
  age: z.number().int().min(18).max(60).default(26),
  city: z.string().default(""),
  occupation: z.string().default("程序员"),
  /** 对应的真实群友历史曾用名（可多个，改名后往里追加，方便以后拉取真实聊天映射）。 */
  sourceNames: z.array(z.string()).default([]),
  /** 对应的稳定平台账号 ID（微信 wxid / QQ uin），改名也不丢对应关系。 */
  sourceAccounts: z.array(AiGroupSourceAccountSchema).default([]),
  enabled: z.boolean(),
  mood: AiGroupMoodSchema,
  energy: z.number().int().min(0).max(100),
  /** 与当前用户/新群群友的熟悉度（0-100）：<25 陌生，25-59 眼熟，>=60 熟人。 */
  familiarity: z.number().int().min(0).max(100).default(15),
  /** 单人每日发言软上限（言多必失，默认一天几条）。 */
  dailyCap: z.number().int().min(0).max(1000).default(6),
  todayCount: z.number().int().nonnegative().default(0),
  busyReason: z.string(),
  activityStatus: AiGroupActivityStatusSchema,
  activityLabel: z.string(),
  peakHours: z.string(),
  known: z.array(z.string()),
  blindSpots: z.array(z.string()),
  /** 特长：别人提到相关话题时，能提供有用信息和帮助的领域。 */
  strengths: z.array(z.string()).default([]),
  /** 爱好：个人真心感兴趣、愿意主动参与讨论的话题。 */
  hobbies: z.array(z.string()).default([]),
  learned: z.array(z.string()),
  faded: z.array(z.string()),
  catchphrases: z.array(z.string()),
  messageCount: z.number().int().nonnegative(),
  lastSpokeAt: z.number().nullable(),
})
export type AiGroupPersonaState = z.infer<typeof AiGroupPersonaStateSchema>

export const AiGroupPersonaUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  mood: AiGroupMoodSchema.optional(),
  energy: z.number().int().min(0).max(100).optional(),
  familiarity: z.number().int().min(0).max(100).optional(),
  dailyCap: z.number().int().min(0).max(1000).optional(),
  busyReason: z.string().max(60).optional(),
  known: z.array(z.string().min(1).max(40)).max(30).optional(),
  blindSpots: z.array(z.string().min(1).max(40)).max(30).optional(),
  strengths: z.array(z.string().min(1).max(40)).max(20).optional(),
  hobbies: z.array(z.string().min(1).max(40)).max(20).optional(),
  learned: z.array(z.string().min(1).max(60)).max(40).optional(),
  faded: z.array(z.string().min(1).max(60)).max(40).optional(),
  sourceNames: z.array(z.string().min(1).max(60)).max(30).optional(),
  sourceAccounts: z.array(AiGroupSourceAccountSchema).max(10).optional(),
})
export type AiGroupPersonaUpdate = z.infer<typeof AiGroupPersonaUpdateSchema>

export const AiGroupPersonaPathSchema = z.object({
  personaId: z.string().min(1).max(64),
})

export const AiGroupPersonaBrainSchema = z.object({
  personaId: z.string(),
  fileName: z.string(),
  content: z.string(),
})
export type AiGroupPersonaBrain = z.infer<typeof AiGroupPersonaBrainSchema>

export const AiGroupPersonaBrainUpdateSchema = z.object({
  content: z.string().max(24_000),
})
export type AiGroupPersonaBrainUpdate = z.infer<
  typeof AiGroupPersonaBrainUpdateSchema
>

export const AiGroupPersonaBrainRefreshResultSchema = z.object({
  addedCount: z.number().int().nonnegative(),
  content: z.string(),
  fileName: z.string(),
})
export type AiGroupPersonaBrainRefreshResult = z.infer<
  typeof AiGroupPersonaBrainRefreshResultSchema
>

export const AiGroupMemeSchema = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string(),
  tags: z.array(z.string()),
  kind: z.enum(["svg", "image"]),
  mime: z.string(),
  fileUrl: z.string(),
  useCount: z.number().int().nonnegative(),
  createdAt: z.number(),
})
export type AiGroupMeme = z.infer<typeof AiGroupMemeSchema>

export const AiGroupMemeListSchema = z.object({
  memes: z.array(AiGroupMemeSchema),
})
export type AiGroupMemeList = z.infer<typeof AiGroupMemeListSchema>

export const AiGroupMemeCreateSchema = z.object({
  label: z.string().trim().min(1).max(32),
  description: z.string().trim().max(240).default(""),
  tags: z.array(z.string().trim().min(1).max(16)).max(12).default([]),
  /** Base64 DataURL 或纯 base64 图片内容。 */
  data: z.string().min(1),
  mime: z
    .enum([
      "image/png",
      "image/jpeg",
      "image/gif",
      "image/webp",
      "image/svg+xml",
    ])
    .default("image/png"),
})
export type AiGroupMemeCreate = z.infer<typeof AiGroupMemeCreateSchema>

export const AiGroupMemeUpdateSchema = z.object({
  label: z.string().trim().min(1).max(32).optional(),
  description: z.string().trim().max(240).optional(),
  tags: z.array(z.string().trim().min(1).max(16)).max(12).optional(),
})
export type AiGroupMemeUpdate = z.infer<typeof AiGroupMemeUpdateSchema>

export const AiGroupMemeAnalyzeRequestSchema = z.object({
  data: z.string().min(1),
  mime: z
    .enum(["image/png", "image/jpeg", "image/gif", "image/webp"])
    .default("image/png"),
})
export type AiGroupMemeAnalyzeRequest = z.infer<
  typeof AiGroupMemeAnalyzeRequestSchema
>

export const AiGroupMemeAnalyzeResponseSchema = z.object({
  label: z.string(),
  description: z.string(),
  tags: z.array(z.string()),
  modelLabel: z.string(),
})
export type AiGroupMemeAnalyzeResponse = z.infer<
  typeof AiGroupMemeAnalyzeResponseSchema
>

export const AiGroupMemePathSchema = z.object({
  memeId: z.string().min(1).max(64),
})

export const AiGroupMessageSchema = z.object({
  id: z.number().int(),
  senderType: z.enum(["user", "ai", "system", "coach"]),
  senderId: z.string(),
  senderName: z.string(),
  text: z.string(),
  replyToId: z.number().int().nullable(),
  memeId: z.string().nullable(),
  meme: AiGroupMemeSchema.nullable(),
  burstId: z.string().nullable(),
  thought: z.string().nullable(),
  /** 用户对 AI 回复的快速评价：1=点赞，-1=点踩，null=未评价。 */
  reaction: z
    .union([z.literal(1), z.literal(-1)])
    .nullable()
    .default(null),
  ts: z.number(),
})
export type AiGroupMessage = z.infer<typeof AiGroupMessageSchema>

export const AiGroupMessageReactionSchema = z.object({
  reaction: z.union([z.literal(1), z.literal(-1)]).nullable(),
})
export type AiGroupMessageReaction = z.infer<
  typeof AiGroupMessageReactionSchema
>

export const AiGroupModelOptionSchema = z.object({
  providerId: z.string(),
  modelId: z.string(),
  label: z.string(),
})
export type AiGroupModelOption = z.infer<typeof AiGroupModelOptionSchema>

export const AiGroupPaceModeSchema = z.enum(["realistic", "fast"])
export type AiGroupPaceMode = z.infer<typeof AiGroupPaceModeSchema>

export const AiGroupModeSchema = z.enum(["warmup", "normal"])
export type AiGroupMode = z.infer<typeof AiGroupModeSchema>

export const AiGroupSettingsSchema = z.object({
  providerId: z.string().nullable(),
  modelId: z.string().nullable(),
  autoChatEnabled: z.boolean(),
  autoChatIntervalSec: z.number().int().min(30).max(1800),
  useScheduleGate: z.boolean(),
  showThoughts: z.boolean(),
  paceMode: AiGroupPaceModeSchema.default("realistic"),
  /** warmup: 新群暖场（真人聊热就退居二线）；normal: 普通陪聊。 */
  groupMode: AiGroupModeSchema.default("warmup"),
  /** 整群 AI 每日总发言预算（测试群可调大，新群暖场建议几十条量级）。 */
  dailyGroupCap: z.number().int().min(5).max(5000).default(50),
  /** 可插拔的补充提示词：用于给当前具体群注入场景规则，不写死在角色里。 */
  scenePrompt: z.string().max(2000).default(""),
})
export type AiGroupSettings = z.infer<typeof AiGroupSettingsSchema>

export const AiGroupSettingsUpdateSchema = z.object({
  providerId: z.string().nullable().optional(),
  modelId: z.string().nullable().optional(),
  autoChatEnabled: z.boolean().optional(),
  autoChatIntervalSec: z.number().int().min(30).max(1800).optional(),
  useScheduleGate: z.boolean().optional(),
  showThoughts: z.boolean().optional(),
  paceMode: AiGroupPaceModeSchema.optional(),
  groupMode: AiGroupModeSchema.optional(),
  dailyGroupCap: z.number().int().min(5).max(5000).optional(),
  scenePrompt: z.string().max(2000).optional(),
})
export type AiGroupSettingsUpdate = z.infer<typeof AiGroupSettingsUpdateSchema>

export const AiGroupConsensusItemSchema = z.object({
  id: z.number().int(),
  text: z.string(),
  createdAt: z.number(),
})
export type AiGroupConsensusItem = z.infer<typeof AiGroupConsensusItemSchema>

export const AiGroupConsensusCreateSchema = z.object({
  text: z.string().trim().min(1).max(120),
})
export type AiGroupConsensusCreate = z.infer<
  typeof AiGroupConsensusCreateSchema
>

export const AiGroupConsensusPathSchema = z.object({
  consensusId: z.coerce.number().int().positive(),
})

export const AiGroupConsensusSummarizeResultSchema = z.object({
  added: z.array(AiGroupConsensusItemSchema),
  total: z.number().int().nonnegative(),
})
export type AiGroupConsensusSummarizeResult = z.infer<
  typeof AiGroupConsensusSummarizeResultSchema
>

export const AiGroupOverviewSchema = z.object({
  settings: AiGroupSettingsSchema,
  resolvedModel: AiGroupModelOptionSchema.nullable(),
  models: z.array(AiGroupModelOptionSchema),
  personas: z.array(AiGroupPersonaStateSchema),
  messages: z.array(AiGroupMessageSchema),
  memes: z.array(AiGroupMemeSchema),
  consensus: z.array(AiGroupConsensusItemSchema).default([]),
  isGenerating: z.boolean(),
  lastError: z.string().nullable(),
  lastSkipNote: z.string().nullable(),
  statusNote: z.string().nullable(),
  todayAiCount: z.number().int().nonnegative().default(0),
  humanActive: z.boolean().default(false),
  serverHour: z.number().int().min(0).max(23),
})
export type AiGroupOverview = z.infer<typeof AiGroupOverviewSchema>

export const AiGroupMessagePathSchema = z.object({
  messageId: z.coerce.number().int().positive(),
})

export const AiGroupSendMessageSchema = z.object({
  text: z.string().max(1000).default(""),
  replyToId: z.number().int().nullable().optional(),
  memeId: z.string().max(64).nullable().optional(),
  mentionPersonaIds: z.array(z.string().min(1).max(64)).max(10).optional(),
  /** 为 true 时作为「场外点评」记录，仅作人工评审批注，AI 完全不可见且不会触发回复或共识提炼。 */
  isCoachNote: z.boolean().optional(),
})
export type AiGroupSendMessage = z.infer<typeof AiGroupSendMessageSchema>

export const AiGroupSendMessageResultSchema = z.object({
  message: AiGroupMessageSchema,
  triggered: z.boolean(),
})
export type AiGroupSendMessageResult = z.infer<
  typeof AiGroupSendMessageResultSchema
>

export const AiGroupTriggerRoundSchema = z.object({
  topic: z.string().trim().max(120).optional(),
  personaId: z.string().trim().max(64).optional(),
})
export type AiGroupTriggerRound = z.infer<typeof AiGroupTriggerRoundSchema>

export const AiGroupTriggerRoundResultSchema = z.object({
  started: z.boolean(),
  message: z.string(),
})
export type AiGroupTriggerRoundResult = z.infer<
  typeof AiGroupTriggerRoundResultSchema
>
