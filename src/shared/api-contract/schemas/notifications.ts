import { z } from "@hono/zod-openapi"

export const NotificationLevelSchema = z.enum(["info", "warn", "error"])
export type NotificationLevel = z.infer<typeof NotificationLevelSchema>

export const NotificationItemSchema = z.object({
  id: z.string(),
  level: NotificationLevelSchema,
  source: z.string(),
  title: z.string(),
  message: z.string(),
  detail: z.string().nullable(),
  readAt: z.number().nullable(),
  createdAt: z.number(),
})
export type NotificationItem = z.infer<typeof NotificationItemSchema>

export const NotificationsResponseSchema = z.object({
  unreadCount: z.number().int().min(0),
  items: z.array(NotificationItemSchema),
})
export type NotificationsResponse = z.infer<typeof NotificationsResponseSchema>

export const NotificationIdPathSchema = z.object({
  id: z.string().trim().min(1).max(80),
})

export const NotificationTestBodySchema = z.object({
  level: NotificationLevelSchema.default("warn"),
  title: z.string().trim().min(1).max(120).default("HostDeck 测试通知"),
  message: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .default("这是一条测试提醒，用于验证页面右上角与系统通知。"),
})
export type NotificationTestBody = z.input<typeof NotificationTestBodySchema>

export const NotificationsClearQuerySchema = z.object({
  scope: z.enum(["read", "all"]).default("read"),
})
