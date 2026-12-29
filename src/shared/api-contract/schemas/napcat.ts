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

export const NapcatImageSourceSchema = z
  .string()
  .trim()
  .min(1, "请提供图片链接或数据")
  .max(7_000_000, "图片体积过大（请控制在 5 MB 以内）")
  .refine(
    (value) =>
      value.startsWith("http://") ||
      value.startsWith("https://") ||
      value.startsWith("base64://"),
    "图片仅支持 http(s):// 链接或 base64:// 数据"
  )

export const NapcatSendMessageBodySchema = z
  .object({
    type: NapcatChatTypeSchema,
    targetId: NapcatTargetIdSchema,
    message: z.string().trim().max(4000).default(""),
    replyToMessageId: z.string().trim().min(1).max(64).optional(),
    atUserIds: z
      .array(
        z
          .string()
          .trim()
          .regex(/^(?:\d+|all)$/, "被 @ 对象必须为 QQ 号或 all")
      )
      .max(20)
      .optional(),
    image: NapcatImageSourceSchema.optional(),
  })
  .refine(
    (value) => value.message.length > 0 || Boolean(value.image),
    "请输入消息内容或添加图片"
  )

export const NapcatSendMessageResponseSchema = z.object({
  messageId: z.string().nullable(),
  type: NapcatChatTypeSchema,
  targetId: z.string(),
  sentAt: z.number(),
  text: z.string(),
})

export const NapcatRecallMessageBodySchema = z.object({
  messageId: z
    .string()
    .trim()
    .min(1, "缺少消息 ID")
    .max(64)
    .regex(/^-?\d+$/, "消息 ID 必须为数字"),
})

export const NapcatProfileQuerySchema = z.object({
  instance: NapcatInstanceNameSchema.optional(),
  userId: NapcatTargetIdSchema.optional(),
})

export const NapcatProfileResponseSchema = z.object({
  sampledAt: z.number(),
  userId: z.string(),
  nickname: z.string(),
  personalNote: z.string(),
  sex: z.enum(["unknown", "male", "female"]),
  age: z.number().int().nullable(),
  qid: z.string().nullable(),
  level: z.number().int().nullable(),
})

export const NapcatUpdateProfileBodySchema = z.object({
  nickname: z.string().trim().min(1, "昵称不能为空").max(64),
  personalNote: z.string().trim().max(200).default(""),
  sex: z.union([z.literal(0), z.literal(1), z.literal(2)]).default(0),
})

export const NapcatUpdateAvatarBodySchema = z.object({
  file: NapcatImageSourceSchema,
})

export const NapcatOnlineStatusCodeSchema = z.union([
  z.literal(10),
  z.literal(30),
  z.literal(40),
  z.literal(50),
])

export const NapcatSetOnlineStatusBodySchema = z.object({
  status: NapcatOnlineStatusCodeSchema,
})

export const NapcatSetFriendRemarkBodySchema = z.object({
  userId: NapcatTargetIdSchema,
  remark: z.string().trim().max(64),
})

export const NapcatGroupPathParamsSchema = z.object({
  groupId: NapcatTargetIdSchema,
})

export const NapcatGroupMemberPathParamsSchema = z.object({
  groupId: NapcatTargetIdSchema,
  userId: NapcatTargetIdSchema,
})

export const NapcatGroupNoticeSchema = z.object({
  noticeId: z.string(),
  senderId: z.string(),
  publishTime: z.number(),
  text: z.string(),
})

export const NapcatGroupInfoResponseSchema = z.object({
  sampledAt: z.number(),
  groupId: z.string(),
  groupName: z.string(),
  memberCount: z.number().int().nullable(),
  maxMemberCount: z.number().int().nullable(),
  notices: z.array(NapcatGroupNoticeSchema),
  noticesNote: z.string().nullable(),
})

export const NapcatSetGroupNameBodySchema = z.object({
  groupName: z.string().trim().min(1, "群名不能为空").max(64),
})

export const NapcatSetGroupWholeBanBodySchema = z.object({
  enable: z.boolean(),
})

export const NapcatSendGroupNoticeBodySchema = z.object({
  content: z.string().trim().min(1, "公告内容不能为空").max(2000),
})

export const NapcatGroupLeaveBodySchema = z.object({
  isDismiss: z.boolean().default(false),
})

export const NapcatGroupMemberRoleSchema = z.enum(["owner", "admin", "member"])

export const NapcatGroupMemberSchema = z.object({
  userId: z.string(),
  nickname: z.string(),
  card: z.string(),
  role: NapcatGroupMemberRoleSchema,
  title: z.string(),
  joinTime: z.number().nullable(),
  lastSentTime: z.number().nullable(),
  shutUpTimestamp: z.number().nullable(),
})

export const NapcatGroupMembersResponseSchema = z.object({
  sampledAt: z.number(),
  groupId: z.string(),
  members: z.array(NapcatGroupMemberSchema),
})

export const NapcatSetGroupCardBodySchema = z.object({
  card: z.string().trim().max(64),
})

export const NapcatSetGroupBanBodySchema = z.object({
  duration: z.number().int().min(0).max(2_592_000),
})

export const NapcatSetGroupAdminBodySchema = z.object({
  enable: z.boolean(),
})

export const NapcatGroupKickBodySchema = z.object({
  rejectAddRequest: z.boolean().default(false),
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
export type NapcatRecallMessageBody = z.infer<
  typeof NapcatRecallMessageBodySchema
>
export type NapcatProfileQuery = z.infer<typeof NapcatProfileQuerySchema>
export type NapcatProfileResponse = z.infer<typeof NapcatProfileResponseSchema>
export type NapcatUpdateProfileBody = z.infer<
  typeof NapcatUpdateProfileBodySchema
>
export type NapcatUpdateAvatarBody = z.infer<
  typeof NapcatUpdateAvatarBodySchema
>
export type NapcatOnlineStatusCode = z.infer<
  typeof NapcatOnlineStatusCodeSchema
>
export type NapcatSetOnlineStatusBody = z.infer<
  typeof NapcatSetOnlineStatusBodySchema
>
export type NapcatSetFriendRemarkBody = z.infer<
  typeof NapcatSetFriendRemarkBodySchema
>
export type NapcatGroupNotice = z.infer<typeof NapcatGroupNoticeSchema>
export type NapcatGroupInfoResponse = z.infer<
  typeof NapcatGroupInfoResponseSchema
>
export type NapcatSetGroupNameBody = z.infer<
  typeof NapcatSetGroupNameBodySchema
>
export type NapcatSetGroupWholeBanBody = z.infer<
  typeof NapcatSetGroupWholeBanBodySchema
>
export type NapcatSendGroupNoticeBody = z.infer<
  typeof NapcatSendGroupNoticeBodySchema
>
export type NapcatGroupLeaveBody = z.infer<typeof NapcatGroupLeaveBodySchema>
export type NapcatGroupMemberRole = z.infer<typeof NapcatGroupMemberRoleSchema>
export type NapcatGroupMember = z.infer<typeof NapcatGroupMemberSchema>
export type NapcatGroupMembersResponse = z.infer<
  typeof NapcatGroupMembersResponseSchema
>
export type NapcatSetGroupCardBody = z.infer<
  typeof NapcatSetGroupCardBodySchema
>
export type NapcatSetGroupBanBody = z.infer<typeof NapcatSetGroupBanBodySchema>
export type NapcatSetGroupAdminBody = z.infer<
  typeof NapcatSetGroupAdminBodySchema
>
export type NapcatGroupKickBody = z.infer<typeof NapcatGroupKickBodySchema>
export type NapcatAiReplyBody = z.infer<typeof NapcatAiReplyBodySchema>
export type NapcatAiReplyResponse = z.infer<typeof NapcatAiReplyResponseSchema>
