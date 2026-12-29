import { z } from "zod"

export const AiPersonaMoodSchema = z.enum([
  "开心",
  "正常",
  "犯困",
  "摸鱼",
  "烦躁",
  "忙碌",
])
export type AiPersonaMood = z.infer<typeof AiPersonaMoodSchema>

export const AiPersonaOriginSchema = z.enum(["wx", "qq", "both"])
export type AiPersonaOrigin = z.infer<typeof AiPersonaOriginSchema>

export const AiPersonaSourceAccountSchema = z.object({
  platform: z.enum(["wx", "qq"]),
  accountId: z.string().trim().min(1).max(80),
})
export type AiPersonaSourceAccount = z.infer<
  typeof AiPersonaSourceAccountSchema
>

export const AiPersonaIdSchema = z
  .string()
  .trim()
  .min(1, "角色 ID 不能为空")
  .max(64, "角色 ID 最长 64 个字符")
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9_-]*$/,
    "角色 ID 仅支持字母、数字、下划线和短横线"
  )

export const AiPersonaSchema = z.object({
  id: z.string(),
  name: z.string(),
  shortName: z.string(),
  avatarColor: z.string(),
  badge: z.string(),
  origin: AiPersonaOriginSchema,
  tagline: z.string(),
  gender: z.string(),
  age: z.number().int().min(1).max(120),
  city: z.string(),
  occupation: z.string(),
  privacyStyle: z.string(),
  /** 通用人设/系统提示词：AI 群聊、AI Chat、QQ 机器人均从此读取。 */
  stylePrompt: z.string(),
  antiBaitHint: z.string(),
  inlineFaceHint: z.string(),
  known: z.array(z.string()),
  blindSpots: z.array(z.string()),
  strengths: z.array(z.string()),
  hobbies: z.array(z.string()),
  catchphrases: z.array(z.string()),
  keywords: z.array(z.string()),
  examples: z.array(z.string()),
  sourceNames: z.array(z.string()),
  sourceAccounts: z.array(AiPersonaSourceAccountSchema),
  /** 0-23 时活跃权重（0-100）。 */
  hourlyWeights: z.array(z.number().min(0).max(100)).length(24),
  peakHours: z.string(),
  medianLen: z.number().int().min(1).max(500),
  burstProb: z.number().min(0).max(1),
  quoteProb: z.number().min(0).max(1),
  stickerProb: z.number().min(0).max(1),
  useInlineFaces: z.boolean(),
  allowPeriod: z.boolean(),
  defaultMood: AiPersonaMoodSchema,
  createdAt: z.number(),
  updatedAt: z.number(),
})
export type AiPersona = z.infer<typeof AiPersonaSchema>

export const AiPersonaListSchema = z.object({
  personas: z.array(AiPersonaSchema),
})
export type AiPersonaList = z.infer<typeof AiPersonaListSchema>

const DEFAULT_HOURLY_WEIGHTS: number[] = Array.from(
  { length: 24 },
  (_, hour) => (hour < 7 ? 8 : hour < 9 ? 30 : hour < 22 ? 70 : 40)
)

export const AiPersonaCreateSchema = z.object({
  id: AiPersonaIdSchema.optional(),
  name: z.string().trim().min(1, "请输入角色名称").max(40),
  shortName: z.string().trim().max(4).optional(),
  avatarColor: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "头像颜色需为 6 位十六进制色值（如 #3b82f6）")
    .default("#3b82f6"),
  badge: z.string().trim().max(16).default(""),
  origin: AiPersonaOriginSchema.default("both"),
  tagline: z.string().trim().max(200).default(""),
  gender: z.string().trim().min(1).max(16).default("男"),
  age: z.number().int().min(1).max(120).default(26),
  city: z.string().trim().max(40).default(""),
  occupation: z.string().trim().max(80).default(""),
  privacyStyle: z.string().trim().max(300).default(""),
  stylePrompt: z.string().trim().min(1, "请输入人设提示词").max(4000),
  antiBaitHint: z.string().trim().max(120).default(""),
  inlineFaceHint: z.string().trim().max(200).default(""),
  known: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  blindSpots: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  strengths: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  hobbies: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  catchphrases: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  keywords: z.array(z.string().trim().min(1).max(40)).max(40).default([]),
  examples: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
  sourceNames: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  sourceAccounts: z.array(AiPersonaSourceAccountSchema).max(10).default([]),
  hourlyWeights: z
    .array(z.number().min(0).max(100))
    .length(24)
    .default(DEFAULT_HOURLY_WEIGHTS),
  peakHours: z.string().trim().max(60).default("09:00–22:00"),
  medianLen: z.number().int().min(1).max(500).default(10),
  burstProb: z.number().min(0).max(1).default(0.5),
  quoteProb: z.number().min(0).max(1).default(0.1),
  stickerProb: z.number().min(0).max(1).default(0.1),
  useInlineFaces: z.boolean().default(true),
  allowPeriod: z.boolean().default(false),
  defaultMood: AiPersonaMoodSchema.default("正常"),
})
export type AiPersonaCreate = z.input<typeof AiPersonaCreateSchema>

export const AiPersonaUpdateSchema = AiPersonaCreateSchema.omit({
  id: true,
}).partial()
export type AiPersonaUpdate = z.input<typeof AiPersonaUpdateSchema>

export const AiPersonaPathSchema = z.object({
  personaId: AiPersonaIdSchema,
})
