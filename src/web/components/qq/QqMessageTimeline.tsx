import { Badge } from "@freewind-ui/primitives/badge"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { type ReactNode, useEffect, useRef } from "react"
import { QqAvatar } from "./QqAvatar"
import type { QqMessage } from "./types"

export type QqMessageTimelineProps = {
  messages: QqMessage[]
  loading?: boolean
  note?: string | null
  error?: string | null
  emptyText?: string
  /** 可选：列表顶部扩展条（如「加载更早消息」「同步状态」）。 */
  topSlot?: ReactNode
  /** 可选：每条消息的动作按钮（如回复、撤回、引用）。 */
  renderMessageActions?: (msg: QqMessage) => ReactNode
  /** 消息更新后自动滚到底部，默认 true。 */
  autoScroll?: boolean
  /** 用于切换会话时重新触发滚动。 */
  scrollKey?: string
  /** 气泡正文文字大小，默认 compact(`text-xs`)。 */
  textSize?: "xs" | "sm"
}

/**
 * 统一的 QQ 消息时间线。
 * 结合三端最佳能力：日期分组条、左右气泡与头像、pending 乐观发送态、行内动作插槽与顶部槽位。
 */
export const QqMessageTimeline = ({
  messages,
  loading = false,
  note = null,
  error = null,
  emptyText = "暂无历史消息",
  topSlot,
  renderMessageActions,
  autoScroll = true,
  scrollKey = "",
  textSize = "sm",
}: QqMessageTimelineProps) => {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const lastScrollKeyRef = useRef(scrollKey)
  const msgCount = messages.length

  useEffect(() => {
    if (!autoScroll) return
    const keyChanged = lastScrollKeyRef.current !== scrollKey
    lastScrollKeyRef.current = scrollKey
    const el = scrollRef.current
    if (el && (msgCount > 0 || keyChanged)) {
      el.scrollTop = el.scrollHeight
    }
  }, [autoScroll, msgCount, scrollKey])

  return (
    <div
      ref={scrollRef}
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-y-auto p-2.5"
    >
      {topSlot}
      {loading && messages.length === 0 ? (
        <Skeleton className="h-32" />
      ) : error ? (
        <p className="py-4 text-center text-xs break-words text-destructive">
          {error}
        </p>
      ) : note ? (
        <p className="text-xs break-words text-muted-foreground">{note}</p>
      ) : messages.length === 0 ? (
        <p className="py-6 text-center text-xs text-muted-foreground">
          {emptyText}
        </p>
      ) : (
        messages.map((msg, idx) => {
          const prev = messages[idx - 1]
          const showDate = Boolean(
            msg.dateLabel && (!prev || prev.dateLabel !== msg.dateLabel)
          )
          const actions = renderMessageActions?.(msg)
          return (
            <div key={msg.id} className="flex min-w-0 flex-col gap-1.5">
              {showDate ? (
                <div className="flex justify-center">
                  <span className="rounded-full border bg-background px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                    {msg.dateLabel}
                  </span>
                </div>
              ) : null}
              <div
                className={`flex min-w-0 items-start gap-2 ${
                  msg.isSelf ? "flex-row-reverse" : "flex-row"
                }`}
              >
                <QqAvatar
                  src={msg.senderAvatar}
                  name={msg.senderName}
                  size="sm"
                  className="mt-0.5"
                />
                <div
                  className={`flex min-w-0 flex-1 flex-col gap-0.5 ${
                    msg.isSelf ? "items-end" : "items-start"
                  }`}
                >
                  <div
                    className={`flex max-w-full items-center gap-1.5 ${
                      msg.isSelf ? "flex-row-reverse" : "flex-row"
                    }`}
                  >
                    <span className="truncate text-[11px] text-muted-foreground">
                      {msg.isSelf ? "我" : msg.senderName}
                      {msg.timeLabel ? ` · ${msg.timeLabel}` : ""}
                    </span>
                    {msg.pending ? (
                      <Badge variant="outline" size="sm" className="shrink-0">
                        同步中
                      </Badge>
                    ) : null}
                    {actions}
                  </div>
                  <div
                    className={`max-w-[92%] rounded-lg px-2.5 py-1.5 break-words whitespace-pre-wrap ${
                      textSize === "xs" ? "text-xs" : "text-sm"
                    } ${
                      msg.isSelf
                        ? msg.pending
                          ? "bg-primary/75 text-primary-foreground"
                          : "bg-primary text-primary-foreground"
                        : "border bg-background text-foreground"
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              </div>
            </div>
          )
        })
      )}
    </div>
  )
}
