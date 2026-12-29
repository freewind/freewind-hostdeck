import { ApiPath, toOpenApiPath } from "@shared/api-path"
import {
  commonErrorResponses,
  createRoute,
  errorResponses,
  jsonBody,
  jsonContent,
} from "../openapi"
import { ActionResponseSchema } from "../schemas/common"
import {
  NotificationIdPathSchema,
  NotificationItemSchema,
  NotificationsClearQuerySchema,
  NotificationsResponseSchema,
  NotificationTestBodySchema,
} from "../schemas/notifications"

export const notificationsRoutes = {
  listNotifications: createRoute({
    method: "get",
    path: toOpenApiPath(ApiPath.notifications),
    summary: "获取应用内通知列表与未读数",
    responses: {
      200: jsonContent(NotificationsResponseSchema, "通知列表"),
      ...commonErrorResponses,
    },
  }),
  clearNotifications: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.notifications),
    summary: "清空已读或全部通知",
    request: { query: NotificationsClearQuerySchema },
    responses: {
      200: jsonContent(ActionResponseSchema, "清理结果"),
      ...commonErrorResponses,
    },
  }),
  markAllNotificationsRead: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.notificationsReadAll),
    summary: "将所有通知标记为已读",
    responses: {
      200: jsonContent(ActionResponseSchema, "操作结果"),
      ...commonErrorResponses,
    },
  }),
  markNotificationRead: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.notificationRead),
    summary: "将单条通知标记为已读",
    request: { params: NotificationIdPathSchema },
    responses: {
      200: jsonContent(NotificationItemSchema, "更新后的通知"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
  deleteNotification: createRoute({
    method: "delete",
    path: toOpenApiPath(ApiPath.notificationDelete),
    summary: "删除单条通知",
    request: { params: NotificationIdPathSchema },
    responses: {
      200: jsonContent(ActionResponseSchema, "删除结果"),
      ...errorResponses(404, 409),
      ...commonErrorResponses,
    },
  }),
  sendTestNotification: createRoute({
    method: "post",
    path: toOpenApiPath(ApiPath.notificationsTest),
    summary: "发送一条测试通知（含系统弹窗尝试）",
    request: { body: jsonBody(NotificationTestBodySchema) },
    responses: {
      201: jsonContent(NotificationItemSchema, "创建的通知"),
      ...commonErrorResponses,
    },
  }),
} as const
