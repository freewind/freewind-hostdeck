import type {
  ActionResponse,
  NotificationItem,
  NotificationsResponse,
  NotificationTestBody,
} from "@shared/api-contract"
import { createDomainClient, unwrapResponse } from "./client"

const notificationsApi = createDomainClient<"notifications">()

export const fetchNotifications = async (): Promise<NotificationsResponse> =>
  unwrapResponse<NotificationsResponse>(
    await notificationsApi.api.notifications.$get()
  )

export const markAllNotificationsRead = async (): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await notificationsApi.api.notifications["read-all"].$post()
  )

export const markNotificationRead = async (
  id: string
): Promise<NotificationItem> =>
  unwrapResponse<NotificationItem>(
    await notificationsApi.api.notifications[":id"].read.$post({
      param: { id },
    })
  )

export const deleteNotification = async (id: string): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await notificationsApi.api.notifications[":id"].$delete({
      param: { id },
    })
  )

export const clearNotifications = async (
  scope: "read" | "all" = "read"
): Promise<ActionResponse> =>
  unwrapResponse<ActionResponse>(
    await notificationsApi.api.notifications.$delete({
      query: { scope },
    })
  )

export const sendTestNotification = async (
  body: NotificationTestBody = {}
): Promise<NotificationItem> =>
  unwrapResponse<NotificationItem>(
    await notificationsApi.api.notifications.test.$post({ json: body })
  )
