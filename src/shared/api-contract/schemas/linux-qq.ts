import { z } from "@hono/zod-openapi"
import { OcrTextItemSchema } from "./ocr"

export const LINUX_QQ_DEFAULT_IMAGE = "freewind/linux-qq:latest"

export const LinuxQqInstanceNameSchema = z
  .string()
  .trim()
  .min(1, "请输入实例名称")
  .max(48, "实例名称过长")
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, "仅允许字母、数字、下划线和短横线")

export const LinuxQqInstancePathParamsSchema = z.object({
  name: LinuxQqInstanceNameSchema,
})

export const LinuxQqRestartPolicySchema = z.enum([
  "no",
  "unless-stopped",
  "always",
])

export const LinuxQqGeometrySchema = z
  .string()
  .trim()
  .regex(/^\d{3,4}x\d{3,4}$/, "分辨率格式应为 宽x高（例如 1024x768）")

export const LinuxQqProxyUrlSchema = z
  .string()
  .trim()
  .max(256)
  .refine(
    (value) =>
      value === "" ||
      value.startsWith("http://") ||
      value.startsWith("https://") ||
      value.startsWith("socks5://") ||
      value.startsWith("socks5h://"),
    "仅支持 http://、https://、socks5:// 或 socks5h:// 代理地址"
  )

export const LinuxQqInstanceSchema = z.object({
  name: z.string(),
  displayName: z.string().nullable(),
  image: z.string(),
  state: z.string(),
  statusText: z.string(),
  cpuPercent: z.string().nullable(),
  memoryUsage: z.string().nullable(),
  vncPort: z.number().int().nullable(),
  hostname: z.string().nullable(),
  restartPolicy: z.string(),
  geometry: z.string(),
  memoryLimit: z.string().nullable(),
  proxyUrl: z.string().nullable(),
  instanceDir: z.string().nullable(),
  machineId: z.string().nullable(),
  aiPersonaId: z.string(),
  aiProviderId: z.string(),
  aiModelId: z.string(),
  aiThinkingLevel: z.string(),
  notes: z.string(),
})

export const LinuxQqInstancesResponseSchema = z.object({
  sampledAt: z.number(),
  imageName: z.string(),
  imageReady: z.boolean(),
  instances: z.array(LinuxQqInstanceSchema),
})

export const LinuxQqCreateBodySchema = z.object({
  name: LinuxQqInstanceNameSchema.optional(),
  displayName: z.string().trim().max(64).default(""),
  geometry: LinuxQqGeometrySchema.default("1024x768"),
  depth: z.union([z.literal(16), z.literal(24)]).default(16),
  memoryLimitMb: z.coerce.number().int().min(256).max(4096).default(768),
  cpus: z.coerce.number().min(0.25).max(8).default(1),
  shmSizeMb: z.coerce.number().int().min(64).max(1024).default(128),
  maxOldSpaceMb: z.coerce.number().int().min(128).max(1024).default(256),
  proxyUrl: LinuxQqProxyUrlSchema.default(""),
  restartPolicy: LinuxQqRestartPolicySchema.default("always"),
  autoStart: z.boolean().default(true),
})

export const LinuxQqActionBodySchema = z.object({
  action: z.enum(["start", "stop", "restart", "remove"]),
})

export const LinuxQqMetaUpdateBodySchema = z.object({
  displayName: z.string().trim().max(64).default(""),
  aiPersonaId: z.string().trim().max(64).default(""),
  aiProviderId: z.string().trim().max(256).default(""),
  aiModelId: z.string().trim().max(256).default(""),
  aiThinkingLevel: z.string().trim().max(32).default(""),
  notes: z.string().trim().max(1000).default(""),
})

export const LinuxQqLogsQuerySchema = z.object({
  tail: z.coerce.number().int().min(20).max(500).default(150),
})

export const LinuxQqLogsResponseSchema = z.object({
  name: z.string(),
  sampledAt: z.number(),
  logs: z.string(),
})

export const LinuxQqClipboardModeSchema = z.enum(["copy", "paste", "send"])

export const LinuxQqClipboardBodySchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("text"),
    text: z.string().min(1, "请输入要发送的文本").max(20_000),
    mode: LinuxQqClipboardModeSchema.default("paste"),
  }),
  z.object({
    kind: z.literal("image"),
    /** 纯 base64 或 data:image/...;base64,... 字符串 */
    imageBase64: z.string().min(1, "请提供图片数据").max(8_000_000),
    mode: LinuxQqClipboardModeSchema.default("paste"),
  }),
])

export const LinuxQqShortcutKeySchema = z.enum([
  "search",
  "paste",
  "copy",
  "select_all",
  "enter",
  "escape",
  "backspace",
  "tab",
  "up",
  "down",
])

export const LinuxQqInputBodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("click"),
    x: z.coerce.number().int().min(0).max(4096),
    y: z.coerce.number().int().min(0).max(4096),
    button: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(1),
    double: z.boolean().default(false),
  }),
  z.object({
    action: z.literal("scroll"),
    direction: z.enum(["up", "down"]),
    steps: z.coerce.number().int().min(1).max(20).default(4),
    x: z.coerce.number().int().min(0).max(4096).optional(),
    y: z.coerce.number().int().min(0).max(4096).optional(),
  }),
  z.object({
    action: z.literal("key"),
    key: LinuxQqShortcutKeySchema,
  }),
])

export const LinuxQqStageSchema = z.enum(["login", "main", "unknown"])

export const LinuxQqOcrResponseSchema = z.object({
  sampledAt: z.number(),
  width: z.number().int(),
  height: z.number().int(),
  engine: z.string(),
  durationMs: z.number().int(),
  stage: LinuxQqStageSchema,
  stageLabel: z.string(),
  items: z.array(OcrTextItemSchema),
})

export const LinuxQqAiSuggestBodySchema = z.object({
  prompt: z.string().trim().max(2000).default(""),
  ocrContext: z.string().trim().max(6000).default(""),
})

export const LinuxQqAiSuggestResponseSchema = z.object({
  candidates: z.array(z.string()),
  providerId: z.string(),
  modelId: z.string(),
})

export const LinuxQqSessionItemSchema = z.object({
  name: z.string(),
  qq: z.string().nullable(),
  lastTime: z.string(),
  preview: z.string(),
  avatar: z.string().nullable(),
})

export const LinuxQqSessionsResponseSchema = z.object({
  sampledAt: z.number(),
  stage: LinuxQqStageSchema,
  selfName: z.string().nullable(),
  selfQq: z.string().nullable(),
  selfAvatar: z.string().nullable(),
  activeChat: z.string().nullable(),
  activeChatQq: z.string().nullable(),
  sessions: z.array(LinuxQqSessionItemSchema),
})

export const LinuxQqContactItemSchema = z.object({
  name: z.string(),
  qq: z.string().nullable(),
  category: z.string(),
  status: z.string(),
  avatar: z.string().nullable(),
})

export const LinuxQqGroupItemSchema = z.object({
  name: z.string(),
  qq: z.string().nullable(),
  category: z.string(),
  avatar: z.string().nullable(),
})

export const LinuxQqContactsResponseSchema = z.object({
  sampledAt: z.number(),
  stage: LinuxQqStageSchema,
  friends: z.array(LinuxQqContactItemSchema),
  groups: z.array(LinuxQqGroupItemSchema),
})

export const LinuxQqSearchBodySchema = z.object({
  query: z.string().trim().min(1, "请输入要搜索的联系人或群名称").max(128),
})

export const LinuxQqSearchResponseSchema = z.object({
  query: z.string(),
  candidates: z.array(z.string()),
})

export const LinuxQqOpenChatBodySchema = z.object({
  query: z.string().trim().min(1, "请输入联系人或群名称").max(128),
})

export const LinuxQqOpenChatResponseSchema = z.object({
  opened: z.boolean(),
  target: z.string().nullable(),
  activeChat: z.string().nullable(),
  activeChatQq: z.string().nullable(),
  candidates: z.array(z.string()),
})

export const LinuxQqSendBodySchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("text"),
    target: z.string().trim().min(1, "请指定发送目标").max(128),
    text: z.string().min(1, "请输入要发送的消息").max(20_000),
    autoOpen: z.boolean().default(true),
  }),
  z.object({
    kind: z.literal("image"),
    target: z.string().trim().min(1, "请指定发送目标").max(128),
    /** 纯 base64 或 data:image/...;base64,... 字符串 */
    imageBase64: z.string().min(1, "请提供图片数据").max(8_000_000),
    autoOpen: z.boolean().default(true),
  }),
])

export const LinuxQqSendResponseSchema = z.object({
  sent: z.boolean(),
  target: z.string(),
  activeChat: z.string(),
  kind: z.enum(["text", "image"]),
  message: z.string(),
})

export const LinuxQqHistorySyncModeSchema = z.enum(["backfill", "incremental"])

export const LinuxQqHistorySyncBodySchema = z.object({
  mode: LinuxQqHistorySyncModeSchema.default("incremental"),
  chatName: z.string().trim().max(128).optional(),
  maxScrolls: z.coerce.number().int().min(0).max(300).default(30),
})

export const LinuxQqHistoryMessageSchema = z.object({
  id: z.number().int(),
  instanceName: z.string(),
  chatName: z.string(),
  msgDate: z.string(),
  msgTime: z.string(),
  sender: z.string(),
  content: z.string(),
  capturedAt: z.number(),
})

export const LinuxQqHistorySyncStateSchema = z.object({
  chatName: z.string(),
  lastSyncAt: z.number(),
  lastBackfillAt: z.number().nullable(),
  totalCount: z.number().int(),
  reachedEnd: z.boolean(),
})

export const LinuxQqHistorySyncResponseSchema = z.object({
  chatName: z.string(),
  mode: LinuxQqHistorySyncModeSchema,
  inserted: z.number().int(),
  skipped: z.number().int(),
  parsed: z.number().int(),
  total: z.number().int(),
  scrolls: z.number().int(),
  reachedEnd: z.boolean(),
  closedModal: z.boolean(),
  matchedAnchor: z.boolean(),
  syncedAt: z.number(),
})

export const LinuxQqHistoryQuerySchema = z.object({
  chatName: z.string().trim().max(128).optional(),
  q: z.string().trim().max(128).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
})

export const LinuxQqHistoryResponseSchema = z.object({
  chatName: z.string().nullable(),
  selfName: z.string().nullable(),
  selfQq: z.string().nullable(),
  chats: z.array(LinuxQqHistorySyncStateSchema),
  avatars: z.record(z.string(), z.string()),
  peerQqs: z.record(z.string(), z.string()),
  total: z.number().int(),
  items: z.array(LinuxQqHistoryMessageSchema),
})

export type LinuxQqInstance = z.infer<typeof LinuxQqInstanceSchema>
export type LinuxQqInstancesResponse = z.infer<
  typeof LinuxQqInstancesResponseSchema
>
export type LinuxQqCreateBody = z.infer<typeof LinuxQqCreateBodySchema>
export type LinuxQqActionBody = z.infer<typeof LinuxQqActionBodySchema>
export type LinuxQqMetaUpdateBody = z.infer<typeof LinuxQqMetaUpdateBodySchema>
export type LinuxQqLogsResponse = z.infer<typeof LinuxQqLogsResponseSchema>
export type LinuxQqClipboardBody = z.infer<typeof LinuxQqClipboardBodySchema>
export type LinuxQqClipboardMode = z.infer<typeof LinuxQqClipboardModeSchema>
export type LinuxQqInputBody = z.infer<typeof LinuxQqInputBodySchema>
export type LinuxQqShortcutKey = z.infer<typeof LinuxQqShortcutKeySchema>
export type LinuxQqStage = z.infer<typeof LinuxQqStageSchema>
export type LinuxQqOcrResponse = z.infer<typeof LinuxQqOcrResponseSchema>
export type LinuxQqAiSuggestBody = z.infer<typeof LinuxQqAiSuggestBodySchema>
export type LinuxQqAiSuggestResponse = z.infer<
  typeof LinuxQqAiSuggestResponseSchema
>
export type LinuxQqSessionItem = z.infer<typeof LinuxQqSessionItemSchema>
export type LinuxQqSessionsResponse = z.infer<
  typeof LinuxQqSessionsResponseSchema
>
export type LinuxQqContactItem = z.infer<typeof LinuxQqContactItemSchema>
export type LinuxQqGroupItem = z.infer<typeof LinuxQqGroupItemSchema>
export type LinuxQqContactsResponse = z.infer<
  typeof LinuxQqContactsResponseSchema
>
export type LinuxQqSearchBody = z.infer<typeof LinuxQqSearchBodySchema>
export type LinuxQqSearchResponse = z.infer<typeof LinuxQqSearchResponseSchema>
export type LinuxQqOpenChatBody = z.infer<typeof LinuxQqOpenChatBodySchema>
export type LinuxQqOpenChatResponse = z.infer<
  typeof LinuxQqOpenChatResponseSchema
>
export type LinuxQqSendBody = z.infer<typeof LinuxQqSendBodySchema>
export type LinuxQqSendResponse = z.infer<typeof LinuxQqSendResponseSchema>
export type LinuxQqHistorySyncMode = z.infer<
  typeof LinuxQqHistorySyncModeSchema
>
export type LinuxQqHistorySyncBody = z.infer<
  typeof LinuxQqHistorySyncBodySchema
>
export type LinuxQqHistoryMessage = z.infer<typeof LinuxQqHistoryMessageSchema>
export type LinuxQqHistorySyncState = z.infer<
  typeof LinuxQqHistorySyncStateSchema
>
export type LinuxQqHistorySyncResponse = z.infer<
  typeof LinuxQqHistorySyncResponseSchema
>
export type LinuxQqHistoryQuery = z.infer<typeof LinuxQqHistoryQuerySchema>
export type LinuxQqHistoryResponse = z.infer<
  typeof LinuxQqHistoryResponseSchema
>
