import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@freewind-ui/primitives/popover"
import { ScrollArea } from "@freewind-ui/primitives/scroll-area"
import { Separator } from "@freewind-ui/primitives/separator"
import type { NotificationItem, NotificationLevel } from "@shared/api-contract"
import { formatTimestamp } from "@shared/format"
import {
  AlertTriangle,
  Bell,
  BellRing,
  CheckCheck,
  Info,
  Trash2,
  X,
  XCircle,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"
import {
  useClearNotifications,
  useDeleteNotification,
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotificationsQuery,
  useSendTestNotification,
} from "./queries"

const SOURCE_LABELS: Record<string, string> = {
  "android-qq": "真机 QQ",
  "group-stage": "群聊编排",
  ocr: "识图 OCR",
  system: "系统",
}

const sourceLabel = (source: string): string => SOURCE_LABELS[source] ?? source

const levelMeta = (level: NotificationLevel) => {
  if (level === "error") {
    return {
      icon: XCircle,
      badge: "destructive" as const,
      label: "错误",
      bannerClass:
        "border-destructive/60 bg-background shadow-lg ring-1 ring-destructive/20",
      iconClass: "text-destructive",
    }
  }
  if (level === "warn") {
    return {
      icon: AlertTriangle,
      badge: "secondary" as const,
      label: "提醒",
      bannerClass:
        "border-amber-500/60 bg-background shadow-lg ring-1 ring-amber-500/20",
      iconClass: "text-amber-500",
    }
  }
  return {
    icon: Info,
    badge: "outline" as const,
    label: "信息",
    bannerClass: "border-border bg-background shadow-lg",
    iconClass: "text-sky-500",
  }
}

const readBrowserPermission = (): NotificationPermission | "unsupported" => {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported"
  }
  return window.Notification.permission
}

/** 顶栏右上角常驻通知中心：展示未读角标、醒目告警浮层并联动浏览器系统通知。 */
export const NotificationCenter = () => {
  const query = useNotificationsQuery()
  const markRead = useMarkNotificationRead()
  const markAllRead = useMarkAllNotificationsRead()
  const removeOne = useDeleteNotification()
  const clearAll = useClearNotifications()
  const sendTest = useSendTestNotification()

  const [open, setOpen] = useState(false)
  const [dismissedIds, setDismissedIds] = useState<string[]>([])
  const [permission, setPermission] = useState<
    NotificationPermission | "unsupported"
  >(readBrowserPermission)

  const seenIdsRef = useRef<Set<string> | null>(null)
  const items = query.data?.items ?? []
  const unreadCount = query.data?.unreadCount ?? 0

  // 只对首次加载之后新出现的未读通知触发浏览器系统弹窗，避免刷新页面时刷屏。
  useEffect(() => {
    if (!query.data) return
    if (seenIdsRef.current === null) {
      seenIdsRef.current = new Set(query.data.items.map((item) => item.id))
      return
    }
    const freshUnread = query.data.items.filter(
      (item) => !seenIdsRef.current?.has(item.id) && item.readAt === null
    )
    for (const item of query.data.items) {
      seenIdsRef.current.add(item.id)
    }
    if (
      freshUnread.length > 0 &&
      typeof window !== "undefined" &&
      "Notification" in window &&
      window.Notification.permission === "granted"
    ) {
      for (const item of freshUnread.slice(0, 3)) {
        try {
          const n = new window.Notification(item.title, {
            body: item.message,
            tag: item.id,
          })
          n.onclick = () => {
            window.focus()
            n.close()
          }
        } catch {
          // 忽略系统通知权限或环境异常
        }
      }
    }
  }, [query.data])

  const unreadAlerts: NotificationItem[] = items
    .filter(
      (item) =>
        item.readAt === null &&
        (item.level === "error" || item.level === "warn") &&
        !dismissedIds.includes(item.id)
    )
    .slice(0, 3)

  const handleDismiss = (item: NotificationItem, alsoRead: boolean) => {
    setDismissedIds((prev) =>
      prev.includes(item.id) ? prev : [...prev, item.id]
    )
    if (alsoRead && item.readAt === null) {
      markRead.mutate(item.id)
    }
  }

  const handleEnableBrowserNotify = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setPermission("unsupported")
      return
    }
    const result = await window.Notification.requestPermission()
    setPermission(result)
  }

  const hasErrorUnread = items.some(
    (item) => item.readAt === null && item.level === "error"
  )

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button
              variant={hasErrorUnread ? "destructive" : "ghost"}
              size="icon-md"
              className="relative"
              aria-label={
                unreadCount > 0 ? `通知（${unreadCount} 条未读）` : "通知"
              }
              title={unreadCount > 0 ? `通知（${unreadCount} 条未读）` : "通知"}
            />
          }
        >
          {unreadCount > 0 ? <BellRing /> : <Bell />}
          {unreadCount > 0 ? (
            <span className="absolute -top-1 -right-1 flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-medium leading-4 text-destructive-foreground ring-2 ring-background">
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          ) : null}
        </PopoverTrigger>
        <PopoverContent align="end" className="w-80 p-0 sm:w-96">
          <div className="flex items-center justify-between gap-2 px-3 py-2.5">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold">通知中心</span>
              {unreadCount > 0 ? (
                <Badge variant={hasErrorUnread ? "destructive" : "secondary"}>
                  {unreadCount} 未读
                </Badge>
              ) : null}
            </div>
            <div className="flex items-center gap-1">
              {unreadCount > 0 ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => markAllRead.mutate()}
                  disabled={markAllRead.isPending}
                >
                  <CheckCheck className="mr-1 size-3.5" />
                  全部已读
                </Button>
              ) : null}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => clearAll.mutate("read")}
                disabled={clearAll.isPending || items.length === 0}
                title="清空已读通知"
              >
                <Trash2 className="size-3.5" />
              </Button>
            </div>
          </div>
          <Separator />
          <div className="flex items-center justify-between gap-2 bg-subtle/40 px-3 py-1.5 text-xs">
            <span className="text-muted-foreground">
              {permission === "granted"
                ? "浏览器系统通知已开启"
                : permission === "denied"
                  ? "浏览器已拦截系统通知"
                  : permission === "unsupported"
                    ? "当前浏览器不支持系统通知"
                    : "可开启浏览器系统弹窗提醒"}
            </span>
            <div className="flex items-center gap-1">
              {permission === "default" ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void handleEnableBrowserNotify()}
                >
                  开启
                </Button>
              ) : null}
              <Button
                variant="ghost"
                size="sm"
                disabled={sendTest.isPending}
                onClick={() => sendTest.mutate({})}
              >
                测试
              </Button>
            </div>
          </div>
          <Separator />
          {items.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-muted-foreground">
              暂无通知。真机 QQ 识别异常或群聊编排停下时会在这里醒目提醒。
            </div>
          ) : (
            <ScrollArea className="max-h-96">
              <div className="divide-y">
                {items.map((item) => {
                  const meta = levelMeta(item.level)
                  const Icon = meta.icon
                  const isUnread = item.readAt === null
                  return (
                    <div
                      key={item.id}
                      className={`flex gap-2.5 px-3 py-2.5 text-xs ${
                        isUnread ? "bg-subtle/35" : ""
                      }`}
                    >
                      <Icon
                        className={`mt-0.5 size-4 shrink-0 ${meta.iconClass}`}
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-foreground">
                            {item.title}
                          </span>
                          <Badge variant={meta.badge} className="text-[10px]">
                            {sourceLabel(item.source)}
                          </Badge>
                          {isUnread ? (
                            <span className="size-1.5 rounded-full bg-destructive" />
                          ) : null}
                        </div>
                        <p className="whitespace-pre-wrap break-words text-muted-foreground">
                          {item.message}
                        </p>
                        {item.detail ? (
                          <p className="whitespace-pre-wrap break-words rounded bg-subtle px-2 py-1 font-mono text-[11px] text-muted-foreground">
                            {item.detail}
                          </p>
                        ) : null}
                        <div className="flex items-center justify-between pt-0.5 text-[11px] text-muted-foreground">
                          <span>{formatTimestamp(item.createdAt)}</span>
                          <div className="flex items-center gap-1">
                            {isUnread ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-6 px-1.5 text-[11px]"
                                onClick={() => markRead.mutate(item.id)}
                              >
                                已读
                              </Button>
                            ) : null}
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 px-1.5 text-[11px]"
                              aria-label="删除通知"
                              onClick={() => removeOne.mutate(item.id)}
                            >
                              <X className="size-3" />
                            </Button>
                          </div>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </ScrollArea>
          )}
        </PopoverContent>
      </Popover>

      {/* 页面右上角醒目告警浮层：未读的 warn/error 持续显示直到用户确认。 */}
      {!open && unreadAlerts.length > 0 ? (
        <div
          className="pointer-events-none fixed top-14 right-3 z-50 flex w-[min(24rem,calc(100vw-1.5rem))] flex-col gap-2"
          aria-live="assertive"
        >
          {unreadAlerts.map((item) => {
            const meta = levelMeta(item.level)
            const Icon = meta.icon
            return (
              <div
                key={item.id}
                className={`pointer-events-auto rounded-lg border p-3 ${meta.bannerClass}`}
              >
                <div className="flex items-start gap-2.5">
                  <Icon
                    className={`mt-0.5 size-4 shrink-0 ${meta.iconClass}`}
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold text-foreground">
                        {item.title}
                      </span>
                      <Badge variant={meta.badge} className="text-[10px]">
                        {sourceLabel(item.source)}
                      </Badge>
                    </div>
                    <p className="break-words text-xs text-muted-foreground">
                      {item.message}
                    </p>
                    <div className="flex items-center gap-2 pt-1">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleDismiss(item, true)}
                      >
                        知道了
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setOpen(true)}
                      >
                        查看全部
                      </Button>
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="暂时关闭提醒"
                    onClick={() => handleDismiss(item, false)}
                  >
                    <X className="size-3.5" />
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      ) : null}
    </>
  )
}
