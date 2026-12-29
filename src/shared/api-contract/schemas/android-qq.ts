import { z } from "@hono/zod-openapi"

export const AndroidQqScreenKindSchema = z.enum([
  "home_messages",
  "home_contacts",
  "chat",
  "search",
  "other",
])

export const AndroidQqDeviceQuerySchema = z.object({
  serial: z.string().trim().max(128).optional(),
})

export const AndroidQqGroupsQuerySchema = z.object({
  serial: z.string().trim().max(128).optional(),
  scrolls: z.coerce.number().int().min(1).max(6).default(2),
})

export const AndroidQqMessagesQuerySchema = z.object({
  serial: z.string().trim().max(128).optional(),
  scrollUp: z.enum(["0", "1", "true", "false"]).optional(),
})

export const AndroidQqBoundsSchema = z.object({
  left: z.number().int(),
  top: z.number().int(),
  right: z.number().int(),
  bottom: z.number().int(),
  cx: z.number().int(),
  cy: z.number().int(),
})

export const AndroidQqDeviceSchema = z.object({
  serial: z.string(),
  model: z.string().nullable(),
})

export const AndroidQqStatusResponseSchema = z.object({
  sampledAt: z.number(),
  connected: z.boolean(),
  serial: z.string().nullable(),
  model: z.string().nullable(),
  agentUrl: z.string().nullable(),
  devices: z.array(AndroidQqDeviceSchema),
  screen: AndroidQqScreenKindSchema,
  chatTitle: z.string().nullable(),
  canSend: z.boolean(),
  width: z.number().int(),
  height: z.number().int(),
  error: z.string().nullable(),
})

export const AndroidQqChatItemSchema = z.object({
  title: z.string(),
  preview: z.string(),
  time: z.string(),
  unread: z.string().nullable(),
  pinned: z.boolean(),
  muted: z.boolean(),
  bounds: AndroidQqBoundsSchema,
})

export const AndroidQqChatsResponseSchema = z.object({
  sampledAt: z.number(),
  serial: z.string(),
  chats: z.array(AndroidQqChatItemSchema),
})

export const AndroidQqGroupsResponseSchema = z.object({
  sampledAt: z.number(),
  serial: z.string(),
  groups: z.array(z.string()),
  scrolls: z.number().int(),
})

export const AndroidQqMessageSchema = z.object({
  index: z.number().int(),
  sender: z.string(),
  isSelf: z.boolean(),
  time: z.string().nullable(),
  text: z.string(),
  bounds: AndroidQqBoundsSchema,
})

export const AndroidQqMessagesResponseSchema = z.object({
  sampledAt: z.number(),
  serial: z.string(),
  screen: AndroidQqScreenKindSchema,
  chatTitle: z.string().nullable(),
  canSend: z.boolean(),
  messages: z.array(AndroidQqMessageSchema),
})

export const AndroidQqOpenBodySchema = z.object({
  serial: z.string().trim().max(128).optional(),
  query: z.string().trim().min(1, "请输入联系人名称、群名或 QQ 号").max(120),
  /** 可选：明确传入群号时优先通过 QQ Scheme 直达，失败再走搜索 + OCR。 */
  groupCode: z.string().trim().max(32).optional(),
  /** 打开后是否通过 OCR / UI 校验顶部标题（默认开启）。 */
  verifyTitle: z.boolean().optional(),
})

export const AndroidQqSendBodySchema = z.object({
  serial: z.string().trim().max(128).optional(),
  text: z.string().trim().min(1, "请输入消息内容").max(2000),
  /** 可选：长按并引用当前屏幕可见第几条消息（从 0 开始，与 messages[].index 对应）。 */
  quoteIndex: z.number().int().min(0).max(100).optional(),
  /** 可选：在群聊中先粘贴 @ 并筛选该成员名（点击首个候选项）。 */
  mention: z.string().trim().max(60).optional(),
  /** 可选：目标群号（发送前自动切入该群）。 */
  targetGroupCode: z.string().trim().max(32).optional(),
  /** 可选：目标会话名（发送前通过 OCR / UI 校验顶部标题，不匹配立刻停下并通知）。 */
  targetName: z.string().trim().max(120).optional(),
  /** 可选：当前不在目标会话时是否自动切换（默认 true）。 */
  autoSwitch: z.boolean().optional(),
})

export const AndroidQqOcrResponseSchema = z.object({
  sampledAt: z.number(),
  serial: z.string(),
  engine: z.string(),
  durationMs: z.number().int(),
  width: z.number().int(),
  height: z.number().int(),
  detectedChatTitle: z.string().nullable(),
  isChatScreen: z.boolean(),
  items: z.array(
    z.object({
      text: z.string(),
      score: z.number(),
      bounds: AndroidQqBoundsSchema,
    })
  ),
})

export const AndroidQqActionBodySchema = z.object({
  serial: z.string().trim().max(128).optional(),
  action: z.enum([
    "back",
    "home",
    "contacts",
    "scroll_up",
    "scroll_down",
    "tap",
  ]),
  x: z.number().int().min(0).max(4000).optional(),
  y: z.number().int().min(0).max(4000).optional(),
})

export type AndroidQqScreenKind = z.infer<typeof AndroidQqScreenKindSchema>
export type AndroidQqBounds = z.infer<typeof AndroidQqBoundsSchema>
export type AndroidQqStatusResponse = z.infer<
  typeof AndroidQqStatusResponseSchema
>
export type AndroidQqChatItem = z.infer<typeof AndroidQqChatItemSchema>
export type AndroidQqChatsResponse = z.infer<
  typeof AndroidQqChatsResponseSchema
>
export type AndroidQqGroupsResponse = z.infer<
  typeof AndroidQqGroupsResponseSchema
>
export type AndroidQqMessage = z.infer<typeof AndroidQqMessageSchema>
export type AndroidQqMessagesResponse = z.infer<
  typeof AndroidQqMessagesResponseSchema
>
export type AndroidQqOpenBody = z.infer<typeof AndroidQqOpenBodySchema>
export type AndroidQqSendBody = z.infer<typeof AndroidQqSendBodySchema>
export type AndroidQqActionBody = z.infer<typeof AndroidQqActionBodySchema>
export type AndroidQqOcrResponse = z.infer<typeof AndroidQqOcrResponseSchema>
