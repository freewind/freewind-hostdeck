import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { Card, CardContent } from "@freewind-ui/primitives/card"
import { Separator } from "@freewind-ui/primitives/separator"
import { cn } from "@web/lib/utils"
import { ArrowLeft } from "lucide-react"
import type { ReactNode, Ref } from "react"
import { QqAvatar } from "./QqAvatar"
import type { QqIdentity, QqTarget } from "./types"

export type QqChatShellProps = {
  rootRef?: Ref<HTMLDivElement>
  layout: "split" | "column"
  focused?: boolean
  identity: QqIdentity
  headerBadgesSlot?: ReactNode
  headerActions?: ReactNode
  /** 处于未运行/未登录/未连接时，直接展示聚焦状态页替代空白聊天框。 */
  offlineState?: ReactNode
  /** 顶部提示条（如离线归档提示、WS 断连告警）。 */
  alerts?: ReactNode
  /** `layout="split"` 左侧联系人/会话栏。 */
  sidebar?: ReactNode
  /** `layout="column"` 顶部紧凑选择器。 */
  columnPicker?: ReactNode
  /** 当前已打开会话头部；为 null 时展示 `emptyChatState`。 */
  chatHeader?: {
    target: QqTarget
    subtitle?: string | null
    actions?: ReactNode
    onBack?: () => void
  } | null
  emptyChatState?: ReactNode
  timeline?: ReactNode
  composer?: ReactNode
  /** 可选附属面板（如手机 QQ 实时截屏控制区）。 */
  secondaryPane?: ReactNode
  /** 底部附加栏（如 Linux QQ API 调用实录）。 */
  footerSlot?: ReactNode
  /** 移动端在 `split` 模式下切换会话列表 / 聊天窗口。 */
  mobileShowChat?: boolean
  className?: string
}

/**
 * 跨 NapCat / Linux QQ / 手机 QQ 复用的统一聊天外壳。
 * 支持 `split`（独立页左右分栏，手机单列）和 `column`（群聊编排多列并排）两种形态。
 */
export const QqChatShell = ({
  rootRef,
  layout,
  focused = false,
  identity,
  headerBadgesSlot,
  headerActions,
  offlineState,
  alerts,
  sidebar,
  columnPicker,
  chatHeader,
  emptyChatState,
  timeline,
  composer,
  secondaryPane,
  footerSlot,
  mobileShowChat = false,
  className,
}: QqChatShellProps) => {
  const isSplit = layout === "split"

  const headerNode = (
    <div className="flex min-w-0 shrink-0 flex-col gap-2 px-3 py-2.5">
      <div className="flex min-w-0 items-center gap-2">
        <QqAvatar
          src={identity.avatarUrl}
          name={identity.title}
          size="xl"
          fallbackIcon={identity.avatarFallbackIcon}
        />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-sm font-semibold">
              {identity.title}
            </span>
            {identity.idLabel ? (
              <span className="shrink-0 font-mono text-xs text-muted-foreground">
                {identity.idLabel}
              </span>
            ) : null}
            {identity.statusLabel ? (
              <Badge
                variant={identity.statusVariant ?? "outline"}
                className="shrink-0"
              >
                {identity.statusLabel}
              </Badge>
            ) : null}
          </div>
          {identity.subtitle ? (
            <p className="truncate font-mono text-[11px] text-muted-foreground">
              {identity.subtitle}
            </p>
          ) : null}
        </div>
        {headerActions ? (
          <div className="flex shrink-0 items-center gap-1">
            {headerActions}
          </div>
        ) : null}
      </div>

      {identity.hostNode || identity.hostLabel || headerBadgesSlot ? (
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {identity.hostNode ? (
            <Badge variant="outline" className="max-w-full shrink-0 truncate">
              {identity.hostNode}
            </Badge>
          ) : identity.hostLabel ? (
            <Badge variant="outline" className="shrink-0">
              {identity.hostLabel}
            </Badge>
          ) : null}
          {headerBadgesSlot}
        </div>
      ) : null}
    </div>
  )

  const chatBodyNode = chatHeader ? (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-md border bg-subtle/20">
        <div className="flex min-w-0 shrink-0 items-center gap-2 border-b bg-background/80 px-2.5 py-2">
          {chatHeader.onBack ? (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="返回联系人列表"
              onClick={chatHeader.onBack}
            >
              <ArrowLeft />
            </Button>
          ) : null}
          <QqAvatar
            src={chatHeader.target.avatarUrl}
            name={chatHeader.target.name}
            fallbackText={chatHeader.target.meta ?? undefined}
            size="md"
          />
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-sm leading-tight font-medium">
                {chatHeader.target.name}
              </span>
              {chatHeader.target.idLabel ? (
                <span className="shrink-0 font-mono text-xs text-muted-foreground">
                  {chatHeader.target.idLabel}
                </span>
              ) : null}
            </div>
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate font-mono text-[11px] text-muted-foreground">
                {chatHeader.subtitle ??
                  (chatHeader.target.kind === "private"
                    ? `好友${chatHeader.target.meta ? ` · ${chatHeader.target.meta}` : ""}`
                    : chatHeader.target.kind === "group"
                      ? `群聊${chatHeader.target.meta ? ` · ${chatHeader.target.meta}` : ""}`
                      : chatHeader.target.meta || "会话")}
              </span>
              {chatHeader.target.badge ? (
                <Badge
                  variant={chatHeader.target.badgeVariant ?? "outline"}
                  size="sm"
                  className="shrink-0"
                >
                  {chatHeader.target.badge}
                </Badge>
              ) : null}
            </div>
          </div>
          {chatHeader.actions ? (
            <div className="flex shrink-0 items-center gap-1">
              {chatHeader.actions}
            </div>
          ) : null}
        </div>
        {timeline}
      </div>
      {composer}
    </div>
  ) : (
    <div className="flex min-h-0 flex-1 items-center justify-center rounded-md border border-dashed bg-subtle/15 p-4 text-center text-xs text-muted-foreground">
      {emptyChatState ?? "请选择一个联系人或群开始对话"}
    </div>
  )

  return (
    <Card
      ref={rootRef}
      size="sm"
      className={cn(
        "flex min-w-0 flex-col gap-0 overflow-hidden py-0",
        isSplit
          ? "min-h-[540px] w-full flex-1 md:h-full md:min-h-0"
          : "min-h-[520px] flex-1 md:h-full md:min-h-0 md:min-w-[340px]",
        focused ? "border-primary/60" : "",
        className
      )}
    >
      {headerNode}
      <Separator />

      {offlineState ? (
        <CardContent className="flex min-h-0 flex-1 flex-col items-center justify-center p-6">
          {offlineState}
        </CardContent>
      ) : isSplit ? (
        <CardContent className="flex min-h-0 min-w-0 flex-1 flex-col gap-2.5 overflow-hidden p-3">
          {alerts}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-hidden md:flex-row">
            {sidebar ? (
              <aside
                className={cn(
                  "flex min-h-0 w-full flex-col overflow-hidden rounded-md border bg-subtle/15 md:w-72 md:shrink-0 lg:w-80",
                  mobileShowChat ? "hidden md:flex" : "flex flex-1 md:flex-none"
                )}
              >
                {sidebar}
              </aside>
            ) : null}
            <section
              className={cn(
                "min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden",
                mobileShowChat || !sidebar ? "flex" : "hidden md:flex"
              )}
            >
              {chatBodyNode}
            </section>
            {secondaryPane}
          </div>
        </CardContent>
      ) : (
        <CardContent className="flex min-h-0 min-w-0 flex-1 flex-col gap-2.5 overflow-hidden p-3">
          {alerts}
          {columnPicker}
          {secondaryPane}
          {chatBodyNode}
        </CardContent>
      )}

      {footerSlot}
    </Card>
  )
}
