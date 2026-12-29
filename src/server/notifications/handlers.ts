import { createDomainApp, respondPublicError } from "@server/common/hono"
import { notificationsRoutes } from "@shared/api-contract/routes/notifications"
import { pushNotification } from "./service"
import { getNotificationStore, type NotificationStore } from "./store"

export const createNotificationsApp = (injected?: {
  store?: NotificationStore
}) => {
  const store = injected?.store ?? getNotificationStore()

  return createDomainApp()
    .openapi(notificationsRoutes.listNotifications, (c) => {
      return c.json(store.list(), 200)
    })
    .openapi(notificationsRoutes.clearNotifications, (c) => {
      const { scope } = c.req.valid("query")
      const removed = store.clear(scope)
      return c.json(
        {
          message:
            scope === "all"
              ? `已清空全部 ${removed} 条通知`
              : `已清空 ${removed} 条已读通知`,
        },
        200
      )
    })
    .openapi(notificationsRoutes.markAllNotificationsRead, (c) => {
      const changed = store.markAllRead()
      return c.json({ message: `已标记 ${changed} 条通知为已读` }, 200)
    })
    .openapi(notificationsRoutes.markNotificationRead, (c) => {
      try {
        const { id } = c.req.valid("param")
        return c.json(store.markRead(id), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(notificationsRoutes.deleteNotification, (c) => {
      try {
        const { id } = c.req.valid("param")
        store.deleteOne(id)
        return c.json({ message: "已删除通知" }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(notificationsRoutes.sendTestNotification, (c) => {
      const body = c.req.valid("json")
      const item = pushNotification(
        {
          level: body.level ?? "warn",
          source: "system",
          title: body.title ?? "HostDeck 测试通知",
          message:
            body.message ?? "这是一条测试提醒，用于验证页面右上角与系统通知。",
        },
        { store, systemNotify: true }
      )
      return c.json(item, 201)
    })
}
