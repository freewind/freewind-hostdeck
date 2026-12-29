import { z } from "@hono/zod-openapi"
import { AI_ASSISTANT_THINKING_LEVELS } from "./ai-assistant"

export const NapcatThinkingLevelSchema = z.enum(AI_ASSISTANT_THINKING_LEVELS)

export const NapcatChatTypeSchema = z.enum(["private", "group"])

export const NapcatInstanceNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/, "非法实例名称")

export const NapcatInstanceQuerySchema = z.object({
  instance: NapcatInstanceNameSchema.optional(),
})

export const NapcatInstanceSchema = z.object({
  name: z.string(),
  displayName: z.string().nullable(),
  state: z.string().nullable(),
  instanceDir: z.string().nullable(),
  webUiUrl: z.string().nullable(),
})

export const NapcatInstancesResponseSchema = z.object({
  instances: z.array(NapcatInstanceSchema),
  defaultInstance: z.string(),
})

export const NapcatTargetIdSchema = z
  .string()
  .trim()
  .min(1, "请输入 QQ 号或群号")
  .max(32)
  .regex(/^\d+$/, "QQ 号 / 群号必须为纯数字")

export const NapcatSettingsSchema = z.object({
  baseUrl: z.string(),
  wsUrl: z.string(),
  accessToken: z.string(),
  source: z.enum(["database", "auto-discovered", "default"]),
  aiProviderId: z.string(),
  aiModelId: z.string(),
  aiThinkingLevel: z.string(),
  aiPersonaId: z.string(),
  aiSystemPrompt: z.string(),
  autoReplyPrivate: z.boolean(),
  autoReplyGroup: z.boolean(),
})

export const NapcatSettingsUpdateBodySchema = z.object({
  baseUrl: z
    .string()
    .trim()
    .url("请输入有效的 HTTP 地址（例如 http://127.0.0.1:3000）")
    .refine(
      (value) => value.startsWith("http://") || value.startsWith("https://"),
      "仅支持 http:// 或 https:// 地址"
    )
    .optional(),
  wsUrl: z
    .string()
    .trim()
    .max(256)
    .refine(
      (value) =>
        value === "" || value.startsWith("ws://") || value.startsWith("wss://"),
      "仅支持 ws:// 或 wss:// 地址"
    )
    .optional(),
  accessToken: z.string().trim().max(256).optional(),
  aiProviderId: z.string().trim().max(256).default(""),
  aiModelId: z.string().trim().max(256).default(""),
  aiThinkingLevel: z.string().trim().max(32).default(""),
  aiPersonaId: z.string().trim().max(64).default(""),
  aiSystemPrompt: z.string().trim().max(2000).default(""),
  autoReplyPrivate: z.boolean().default(false),
  autoReplyGroup: z.boolean().default(false),
})

export const NapcatStatusResponseSchema = z.object({
  instance: z.string(),
  sampledAt: z.number(),
  baseUrl: z.string(),
  source: z.enum(["database", "auto-discovered", "default"]),
  connected: z.boolean(),
  wsConnected: z.boolean(),
  wsError: z.string().nullable(),
  selfId: z.string().nullable(),
  nickname: z.string().nullable(),
  online: z.boolean().nullable(),
  good: z.boolean().nullable(),
  error: z.string().nullable(),
  instanceDir: z.string().nullable(),
  webUiUrl: z.string().nullable(),
  autoLoginAccount: z.string().nullable(),
})

export const NapcatAutoLoginResponseSchema = z.object({
  instance: z.string(),
  autoLoginAccount: z.string(),
  message: z.string(),
})

export const NapcatFriendSchema = z.object({
  userId: z.string(),
  nickname: z.string(),
  remark: z.string(),
})

export const NapcatGroupSchema = z.object({
  groupId: z.string(),
  groupName: z.string(),
  memberCount: z.number().int().nullable(),
  maxMemberCount: z.number().int().nullable(),
})

export const NapcatContactsResponseSchema = z.object({
  sampledAt: z.number(),
  friends: z.array(NapcatFriendSchema),
  groups: z.array(NapcatGroupSchema),
})

export const NapcatMessageSchema = z.object({
  messageId: z.string(),
  time: z.number(),
  senderId: z.string(),
  senderName: z.string(),
  isSelf: z.boolean(),
  text: z.string(),
})

export const NapcatMessagesQuerySchema = z.object({
  instance: NapcatInstanceNameSchema.optional(),
  type: NapcatChatTypeSchema,
  targetId: NapcatTargetIdSchema,
  count: z.coerce.number().int().min(1).max(100).default(30),
})

export const NapcatMessagesResponseSchema = z.object({
  sampledAt: z.number(),
  type: NapcatChatTypeSchema,
  targetId: z.string(),
  messages: z.array(NapcatMessageSchema),
  note: z.string().nullable(),
})

export const NapcatSendMessageBodySchema = z.object({
  type: NapcatChatTypeSchema,
  targetId: NapcatTargetIdSchema,
  message: z.string().trim().min(1, "请输入消息内容").max(4000),
})

export const NapcatSendMessageResponseSchema = z.object({
  messageId: z.string().nullable(),
  type: NapcatChatTypeSchema,
  targetId: z.string(),
  sentAt: z.number(),
  text: z.string(),
})

export const NapcatAiReplyBodySchema = z.object({
  type: NapcatChatTypeSchema,
  targetId: NapcatTargetIdSchema,
  referenceMaterial: z.string().trim().max(4000).default(""),
  excludeCandidates: z.array(z.string().trim().max(1000)).max(30).default([]),
  providerId: z.string().trim().max(256).optional(),
  modelId: z.string().trim().max(256).optional(),
  thinkingLevel: z.string().trim().max(32).optional(),
})

export const NapcatAiReplyResponseSchema = z.object({
  candidates: z.array(z.string()).min(1).max(3),
  providerId: z.string(),
  modelId: z.string(),
})

export type NapcatChatType = z.infer<typeof NapcatChatTypeSchema>
export type NapcatInstance = z.infer<typeof NapcatInstanceSchema>
export type NapcatInstancesResponse = z.infer<
  typeof NapcatInstancesResponseSchema
>
export type NapcatSettings = z.infer<typeof NapcatSettingsSchema>
export type NapcatSettingsUpdateBody = z.infer<
  typeof NapcatSettingsUpdateBodySchema
>
export type NapcatStatusResponse = z.infer<typeof NapcatStatusResponseSchema>
export type NapcatAutoLoginResponse = z.infer<
  typeof NapcatAutoLoginResponseSchema
>
export type NapcatFriend = z.infer<typeof NapcatFriendSchema>
export type NapcatGroup = z.infer<typeof NapcatGroupSchema>
export type NapcatContactsResponse = z.infer<
  typeof NapcatContactsResponseSchema
>
export type NapcatMessage = z.infer<typeof NapcatMessageSchema>
export type NapcatMessagesQuery = z.infer<typeof NapcatMessagesQuerySchema>
export type NapcatMessagesResponse = z.infer<
  typeof NapcatMessagesResponseSchema
>
export type NapcatSendMessageBody = z.infer<typeof NapcatSendMessageBodySchema>
export type NapcatSendMessageResponse = z.infer<
  typeof NapcatSendMessageResponseSchema
>
export type NapcatAiReplyBody = z.infer<typeof NapcatAiReplyBodySchema>
export type NapcatAiReplyResponse = z.infer<typeof NapcatAiReplyResponseSchema>
