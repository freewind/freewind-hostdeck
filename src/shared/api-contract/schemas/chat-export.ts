import { z } from "@hono/zod-openapi"

export const CHAT_EXPORT_FORMATS = ["md", "json", "txt", "csv"] as const
export type ChatExportFormat = (typeof CHAT_EXPORT_FORMATS)[number]

export const CHAT_EXPORT_FORMAT_LABELS: Record<ChatExportFormat, string> = {
  md: "Markdown",
  json: "JSON",
  txt: "纯文本 TXT",
  csv: "CSV 表格",
}

export const CHAT_EXPORT_MODES = ["full", "incremental"] as const
export type ChatExportMode = (typeof CHAT_EXPORT_MODES)[number]

export const CHAT_EXPORT_SCROLL_MODES = ["full", "incremental"] as const
export type ChatExportScrollMode = (typeof CHAT_EXPORT_SCROLL_MODES)[number]

export const CHAT_EXPORT_JOB_STATUSES = [
  "running",
  "completed",
  "failed",
  "cancelled",
] as const
export type ChatExportJobStatus = (typeof CHAT_EXPORT_JOB_STATUSES)[number]

export const ChatExportDeviceSchema = z.object({
  serial: z.string(),
  state: z.string(),
  model: z.string(),
  product: z.string(),
  transport: z.enum(["usb", "tcp", "emulator", "unknown"]),
  rooted: z.boolean(),
  hasQq: z.boolean(),
})

export const ChatExportQqJobSchema = z.object({
  id: z.string(),
  groupCode: z.string(),
  groupName: z.string(),
  deviceSerial: z.string(),
  mode: z.enum(CHAT_EXPORT_SCROLL_MODES),
  status: z.enum(CHAT_EXPORT_JOB_STATUSES),
  round: z.number().int(),
  maxRounds: z.number().int(),
  msgCount: z.number().int(),
  addedCount: z.number().int(),
  earliestTime: z.number().int().nullable(),
  latestTime: z.number().int().nullable(),
  message: z.string(),
  logs: z.array(z.string()),
  startedAt: z.number(),
  finishedAt: z.number().nullable(),
})

export const ChatExportQqSummarySchema = z.object({
  accountUin: z.string().nullable(),
  accountUidHash: z.string().nullable(),
  syncedAt: z.number().nullable(),
  groupCount: z.number().int(),
  groupMsgCount: z.number().int(),
  c2cMsgCount: z.number().int(),
})

export const ChatExportQqStatusSchema = z.object({
  adbAvailable: z.boolean(),
  devices: z.array(ChatExportDeviceSchema),
  defaultDeviceSerial: z.string().nullable(),
  summary: ChatExportQqSummarySchema,
  activeJob: ChatExportQqJobSchema.nullable(),
})

export const ChatExportQqSyncBodySchema = z.object({
  deviceSerial: z.string().trim().min(1).optional(),
})

export const ChatExportQqGroupSchema = z.object({
  groupCode: z.string(),
  groupName: z.string(),
  remarkName: z.string(),
  memberCount: z.number().int(),
  msgCount: z.number().int(),
  earliestTime: z.number().int().nullable(),
  latestTime: z.number().int().nullable(),
  lastActiveTime: z.number().int().nullable(),
  lastExportedAt: z.number().int().nullable(),
  lastExportedMsgTime: z.number().int().nullable(),
  lastExportedFormat: z.enum(CHAT_EXPORT_FORMATS).nullable(),
  totalExportedCount: z.number().int(),
  pendingExportCount: z.number().int(),
})

export const ChatExportQqSyncResponseSchema = z.object({
  summary: ChatExportQqSummarySchema,
  groups: z.array(ChatExportQqGroupSchema),
  addedMessages: z.number().int(),
  message: z.string(),
})

export const ChatExportQqGroupsQuerySchema = z.object({
  q: z.string().optional(),
})

export const ChatExportQqGroupsResponseSchema = z.object({
  summary: ChatExportQqSummarySchema,
  items: z.array(ChatExportQqGroupSchema),
})

export const ChatExportQqGroupParamsSchema = z.object({
  groupCode: z.string().regex(/^\d{4,15}$/, "群号必须为 4 到 15 位数字"),
})

export const ChatExportQqMessagesQuerySchema = z.object({
  q: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).default(0),
  order: z.enum(["asc", "desc"]).default("desc"),
  onlyNew: z.enum(["0", "1"]).optional(),
})

export const ChatExportQqMessageElementSchema = z.object({
  type: z.enum([
    "text",
    "at",
    "image",
    "file",
    "voice",
    "video",
    "face",
    "reply",
    "gray_tip",
    "card",
    "markdown",
    "other",
  ]),
  text: z.string(),
  meta: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
})

export const ChatExportQqMessageSchema = z.object({
  msgId: z.string(),
  msgSeq: z.number().int(),
  msgType: z.number().int(),
  subMsgType: z.number().int(),
  senderUin: z.string(),
  senderUid: z.string(),
  senderName: z.string(),
  senderCard: z.string(),
  timestamp: z.number().int(),
  text: z.string(),
  elements: z.array(ChatExportQqMessageElementSchema),
})

export const ChatExportQqMessagesResponseSchema = z.object({
  group: ChatExportQqGroupSchema,
  total: z.number().int(),
  offset: z.number().int(),
  limit: z.number().int(),
  items: z.array(ChatExportQqMessageSchema),
})

export const ChatExportQqScrollBodySchema = z.object({
  deviceSerial: z.string().trim().min(1).optional(),
  mode: z.enum(CHAT_EXPORT_SCROLL_MODES).default("full"),
  maxRounds: z.number().int().min(1).max(500).default(80),
  staleStopRounds: z.number().int().min(2).max(20).default(5),
  openGroupChat: z.boolean().default(true),
})

export const ChatExportQqJobsResponseSchema = z.object({
  activeJob: ChatExportQqJobSchema.nullable(),
  items: z.array(ChatExportQqJobSchema),
})

export const ChatExportQqJobIdParamsSchema = z.object({
  id: z.string().min(1).max(80),
})

export type ChatExportDevice = z.infer<typeof ChatExportDeviceSchema>
export type ChatExportQqJob = z.infer<typeof ChatExportQqJobSchema>
export type ChatExportQqSummary = z.infer<typeof ChatExportQqSummarySchema>
export type ChatExportQqStatus = z.infer<typeof ChatExportQqStatusSchema>
export type ChatExportQqSyncBody = z.infer<typeof ChatExportQqSyncBodySchema>
export type ChatExportQqGroup = z.infer<typeof ChatExportQqGroupSchema>
export type ChatExportQqSyncResponse = z.infer<
  typeof ChatExportQqSyncResponseSchema
>
export type ChatExportQqGroupsQuery = z.infer<
  typeof ChatExportQqGroupsQuerySchema
>
export type ChatExportQqGroupsResponse = z.infer<
  typeof ChatExportQqGroupsResponseSchema
>
export type ChatExportQqMessagesQuery = z.infer<
  typeof ChatExportQqMessagesQuerySchema
>
export type ChatExportQqMessageElement = z.infer<
  typeof ChatExportQqMessageElementSchema
>
export type ChatExportQqMessage = z.infer<typeof ChatExportQqMessageSchema>
export type ChatExportQqMessagesResponse = z.infer<
  typeof ChatExportQqMessagesResponseSchema
>
export type ChatExportQqScrollBody = z.infer<
  typeof ChatExportQqScrollBodySchema
>
export type ChatExportQqJobsResponse = z.infer<
  typeof ChatExportQqJobsResponseSchema
>
