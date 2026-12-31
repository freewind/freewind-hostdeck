import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { Input } from "@freewind-ui/primitives/input"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import type { AndroidQqMessage } from "@shared/api-contract"
import { buildAndroidQqScreenUrl } from "@shared/client-api"
import { buildHostFeatureHref } from "@shared/hosts"
import { useQuery } from "@tanstack/react-query"
import {
  QqChatShell,
  QqComposer,
  type QqMessage,
  QqMessageTimeline,
  type QqTarget,
  QqTargetPicker,
} from "@web/components/qq"
import { HostDisplay } from "@web/features/hosts/HostDisplay"
import {
  ArrowLeft,
  ArrowUp,
  AtSign,
  ExternalLink,
  Home,
  Loader2,
  MessageSquare,
  Quote,
  RefreshCw,
  Smartphone,
  Users,
  X,
} from "lucide-react"
import { type MouseEvent, type ReactNode, useMemo, useState } from "react"
import {
  useAndroidQqChats,
  useAndroidQqGroups,
  useAndroidQqMessages,
  useAndroidQqStatus,
  useLoadOlderAndroidQqMessages,
  useOpenAndroidQqChat,
  useRunAndroidQqAction,
  useSendAndroidQqMessage,
} from "./queries"

const SCREEN_LABEL: Record<string, string> = {
  home_messages: "消息列表",
  home_contacts: "联系人",
  chat: "聊天窗口",
  search: "搜索页",
  other: "其他界面",
}

type ColumnViewMode = "split" | "chat" | "screen"

export type AndroidQqPanelProps = {
  layout: "split" | "column"
  serial?: string
  displayName?: string | null
  hostId?: string | null
  hostLabel?: string | null
  focused?: boolean
  showScreen?: boolean
  onRemove?: () => void
  headerSlot?: ReactNode
}

/**
 * 统一「手机 QQ」面板：
 * 同时服务独立页（`layout="split"`）与群聊编排竖栏（`layout="column"`），
 * 复用 `src/web/components/qq/` 公共聊天外壳与联系人下拉。
 */
export const AndroidQqPanel = ({
  layout,
  serial,
  displayName,
  hostId,
  hostLabel,
  focused = false,
  showScreen = true,
  onRemove,
  headerSlot,
}: AndroidQqPanelProps) => {
  const isSplit = layout === "split"
  const [viewMode, setViewMode] = useState<ColumnViewMode>("split")
  const [autoRefreshScreen, setAutoRefreshScreen] = useState(false)
  const [draft, setDraft] = useState("")
  const [mention, setMention] = useState("")
  const [quotedMsg, setQuotedMsg] = useState<AndroidQqMessage | null>(null)

  const statusQuery = useAndroidQqStatus(serial)
  const connected = statusQuery.data?.connected === true
  const inChat = statusQuery.data?.screen === "chat"

  const chatsQuery = useAndroidQqChats(serial, false)
  const groupsQuery = useAndroidQqGroups(serial, 2, false)
  const messagesQuery = useAndroidQqMessages(
    serial,
    connected && inChat && (isSplit || viewMode !== "screen")
  )

  const openChatMutation = useOpenAndroidQqChat(serial)
  const olderMutation = useLoadOlderAndroidQqMessages(serial)
  const sendMutation = useSendAndroidQqMessage(serial)
  const actionMutation = useRunAndroidQqAction(serial)

  const busy =
    openChatMutation.isPending ||
    olderMutation.isPending ||
    sendMutation.isPending ||
    actionMutation.isPending ||
    chatsQuery.isFetching ||
    groupsQuery.isFetching

  const screenTickQuery = useQuery({
    queryKey: ["android-qq", "screen-tick", serial ?? ""],
    queryFn: () => Date.now(),
    initialData: () => Date.now(),
    refetchInterval:
      autoRefreshScreen && connected && !isSplit && viewMode !== "chat"
        ? 4_000
        : false,
    staleTime: 0,
  })
  const screenNonce = screenTickQuery.data
  const bumpScreen = () => {
    void screenTickQuery.refetch()
  }

  const refreshPanel = () => {
    void statusQuery.refetch()
    if (connected && inChat && (isSplit || viewMode !== "screen")) {
      void messagesQuery.refetch()
    }
    bumpScreen()
  }

  const handleOpenByQuery = async (query: string) => {
    const trimmed = query.trim()
    if (!trimmed) return
    setQuotedMsg(null)
    await openChatMutation.mutateAsync({ serial, query: trimmed })
    bumpScreen()
  }

  const handleSend = async () => {
    const text = draft.trim()
    if (!text) return
    await sendMutation.mutateAsync({
      serial,
      text,
      quoteIndex: quotedMsg?.index,
      mention: mention.trim() || undefined,
    })
    setDraft("")
    setQuotedMsg(null)
    setMention("")
    bumpScreen()
  }

  const handleAction = async (
    action: "back" | "home" | "contacts" | "scroll_up" | "scroll_down"
  ) => {
    await actionMutation.mutateAsync({ serial, action })
    if (action === "back" || action === "home" || action === "contacts") {
      setQuotedMsg(null)
    }
    bumpScreen()
  }

  const handleTapScreenshot = async (event: MouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const width = statusQuery.data?.width || 1080
    const height = statusQuery.data?.height || 1920
    const x = Math.round(((event.clientX - rect.left) / rect.width) * width)
    const y = Math.round(((event.clientY - rect.top) / rect.height) * height)
    await actionMutation.mutateAsync({
      serial,
      action: "tap",
      x,
      y,
    })
    bumpScreen()
  }

  const title = displayName || statusQuery.data?.model || serial || "Android QQ"
  const currentChatTitle =
    messagesQuery.data?.chatTitle ?? statusQuery.data?.chatTitle ?? null
  const rawMessages = messagesQuery.data?.messages ?? []
  const screenLabel = statusQuery.data?.screen
    ? (SCREEN_LABEL[statusQuery.data.screen] ?? statusQuery.data.screen)
    : null

  const dropdownOptions = useMemo<QqTarget[]>(() => {
    const list: QqTarget[] = []
    const seen = new Set<string>()
    for (const chat of chatsQuery.data?.chats ?? []) {
      const key = `chat:${chat.title}`
      if (seen.has(key)) continue
      seen.add(key)
      list.push({
        key,
        kind: "unknown",
        name: chat.title,
        meta: "最近消息",
        preview: chat.preview || null,
        lastTime: chat.time || null,
        badge: chat.unread ? String(chat.unread) : null,
        badgeVariant: chat.unread ? "destructive" : "outline",
      })
    }
    for (const name of groupsQuery.data?.groups ?? []) {
      const key = `group:${name}`
      if (seen.has(key)) continue
      seen.add(key)
      list.push({
        key,
        kind: "group",
        name,
        meta: "群聊",
      })
    }
    return list
  }, [chatsQuery.data?.chats, groupsQuery.data?.groups])

  const selectedKey = useMemo(() => {
    if (!currentChatTitle) return null
    return (
      dropdownOptions.find((item) => item.name === currentChatTitle)?.key ??
      null
    )
  }, [currentChatTitle, dropdownOptions])

  const timelineMessages = useMemo<QqMessage[]>(
    () =>
      rawMessages.map((msg) => ({
        id: `${msg.index}-${msg.bounds.top}`,
        senderName: msg.sender || (msg.isSelf ? "我" : currentChatTitle || ""),
        isSelf: msg.isSelf,
        text: msg.text,
        timeLabel: `#${msg.index}${msg.time ? ` · ${msg.time}` : ""}`,
      })),
    [currentChatTitle, rawMessages]
  )

  const rawMsgMap = useMemo(() => {
    const map = new Map<string, AndroidQqMessage>()
    for (const msg of rawMessages) {
      map.set(`${msg.index}-${msg.bounds.top}`, msg)
    }
    return map
  }, [rawMessages])

  const pageHref = buildHostFeatureHref("android-qq", hostId)

  const headerActions = (
    <>
      {!isSplit ? (
        <Button
          size="icon-sm"
          variant="ghost"
          nativeButton={false}
          aria-label={`打开 ${title} 手机 QQ 完整页`}
          title="在新标签页打开手机 QQ 完整页"
          render={
            <a href={pageHref} target="_blank" rel="noreferrer">
              <ExternalLink />
            </a>
          }
        />
      ) : null}
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label={`刷新 ${title}`}
        disabled={statusQuery.isFetching || messagesQuery.isFetching}
        onClick={refreshPanel}
      >
        <RefreshCw
          className={
            statusQuery.isFetching || messagesQuery.isFetching
              ? "animate-spin"
              : ""
          }
        />
      </Button>
      {onRemove ? (
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={`移除 ${title}`}
          title="从当前编排页移除"
          onClick={onRemove}
        >
          <X />
        </Button>
      ) : null}
    </>
  )

  const headerBadgesSlot = (
    <>
      {headerSlot}
      {connected && screenLabel ? (
        <Badge variant="secondary">{screenLabel}</Badge>
      ) : null}
      {!isSplit ? (
        <div className="ml-auto flex shrink-0 items-center rounded-md border bg-muted/40 p-0.5">
          {(
            [
              ["split", "分屏"],
              ["chat", "聊天"],
              ["screen", "画面"],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              className={`rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors ${
                viewMode === mode
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
              onClick={() => {
                setViewMode(mode)
                if (mode !== "chat") bumpScreen()
              }}
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}
    </>
  )

  const alertsNode =
    statusQuery.isError ||
    (statusQuery.data && (!connected || statusQuery.data.error)) ? (
      <Alert variant="destructive" className="shrink-0">
        <AlertTitle>手机 QQ 连接异常</AlertTitle>
        <AlertDescription className="text-xs break-words">
          {statusQuery.error instanceof Error
            ? statusQuery.error.message
            : (statusQuery.data?.error ?? "请确认设备已连接 ADB 并打开手机 QQ")}
        </AlertDescription>
      </Alert>
    ) : null

  const pickerActions = (
    <div className="flex flex-wrap items-center gap-1.5">
      <Button
        size="sm"
        variant="outline"
        className="flex-1"
        disabled={!connected || busy}
        onClick={() => void chatsQuery.refetch().then(bumpScreen)}
      >
        {chatsQuery.isFetching ? (
          <Loader2 className="animate-spin" />
        ) : (
          <MessageSquare />
        )}
        读最近消息
      </Button>
      <Button
        size="sm"
        variant="outline"
        className="flex-1"
        disabled={!connected || busy}
        onClick={() => void groupsQuery.refetch().then(bumpScreen)}
      >
        {groupsQuery.isFetching ? (
          <Loader2 className="animate-spin" />
        ) : (
          <Users />
        )}
        读群聊
      </Button>
    </div>
  )

  const pickerNode = (
    <QqTargetPicker
      mode={isSplit ? "list" : "combobox"}
      ariaLabel={`${title} 选择最近消息或群聊`}
      options={dropdownOptions}
      listItems={dropdownOptions}
      selectedKey={selectedKey}
      onSelect={(target) => {
        if (target) void handleOpenByQuery(target.name)
      }}
      onRemoteSearch={connected ? handleOpenByQuery : undefined}
      remoteSearching={openChatMutation.isPending}
      disabled={!connected}
      loading={chatsQuery.isFetching || groupsQuery.isFetching}
      placeholder={currentChatTitle || "选择或搜索好友/群聊…"}
      emptyText="可输入昵称/群名/QQ 号直接在手机搜索"
      listEmptyText="点击上方按钮读取「最近消息」或「群聊」"
      belowPickerSlot={
        <div className="flex flex-col gap-1.5">
          {pickerActions}
          {isSplit ? (
            <p className="text-[11px] text-muted-foreground">
              注：QQ「好友」tab 为自绘
              View，请从「最近消息」或搜索框输入昵称/QQ号打开。
            </p>
          ) : null}
        </div>
      }
      trailingSlot={
        !isSplit ? (
          <>
            <Button
              size="icon-sm"
              variant="outline"
              aria-label="返回"
              title="返回"
              disabled={!connected || busy}
              onClick={() => void handleAction("back")}
            >
              <ArrowLeft />
            </Button>
            <Button
              size="icon-sm"
              variant="outline"
              aria-label="主页"
              title="主页"
              disabled={!connected || busy}
              onClick={() => void handleAction("home")}
            >
              <Home />
            </Button>
          </>
        ) : undefined
      }
    />
  )

  const shouldShowScreen = isSplit ? showScreen : viewMode !== "chat"
  const screenPane = shouldShowScreen ? (
    <div
      className={
        isSplit
          ? "flex min-h-[320px] w-full shrink-0 flex-col overflow-hidden rounded-md border bg-muted/15 md:w-64 lg:w-72"
          : `flex min-h-0 flex-col overflow-hidden rounded-md border bg-muted/20 p-1.5 ${
              viewMode === "screen" ? "flex-1" : "max-h-[260px] shrink-0"
            }`
      }
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b bg-background/80 px-2.5 py-1.5 text-xs">
        <span className="font-medium">实时画面（点击操作）</span>
        <div className="flex items-center gap-1">
          {!isSplit ? (
            <Button
              size="sm"
              variant={autoRefreshScreen ? "secondary" : "ghost"}
              className="h-6 px-1.5 text-[11px]"
              onClick={() => {
                setAutoRefreshScreen((prev) => !prev)
                bumpScreen()
              }}
            >
              {autoRefreshScreen ? "自动中" : "自动刷新"}
            </Button>
          ) : null}
          <Button
            size="icon-sm"
            variant="ghost"
            className="size-6"
            aria-label="刷新实时画面"
            disabled={actionMutation.isPending}
            onClick={bumpScreen}
          >
            <RefreshCw
              className={actionMutation.isPending ? "animate-spin" : ""}
            />
          </Button>
        </div>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center p-2">
        {connected ? (
          <button
            type="button"
            aria-label={`点击 ${title} 实时画面发送对应坐标点击`}
            className="flex h-full w-full cursor-crosshair items-center justify-center overflow-hidden rounded bg-transparent p-0"
            onClick={(e) => void handleTapScreenshot(e)}
          >
            <img
              src={buildAndroidQqScreenUrl(serial, screenNonce)}
              alt={`${title} 实时画面`}
              className="block max-h-full max-w-full object-contain"
            />
          </button>
        ) : (
          <p className="py-6 text-xs text-muted-foreground">未连接设备</p>
        )}
      </div>
    </div>
  ) : null

  const activeTarget = currentChatTitle
    ? ({
        key: currentChatTitle,
        kind: "unknown",
        name: currentChatTitle,
        meta: inChat ? `可见 ${rawMessages.length} 条消息` : null,
      } satisfies QqTarget)
    : null

  const chatHeaderActions = (
    <>
      {isSplit ? (
        <>
          <Button
            size="sm"
            variant="outline"
            disabled={!connected || busy}
            onClick={() => void handleAction("back")}
          >
            <ArrowLeft />
            返回
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!connected || busy}
            onClick={() => void handleAction("home")}
          >
            <Home />
            主页
          </Button>
        </>
      ) : null}
      <Button
        size="sm"
        variant="outline"
        disabled={!connected || !inChat || busy}
        onClick={() => {
          void olderMutation.mutateAsync().then(bumpScreen)
        }}
      >
        <ArrowUp />
        上翻
      </Button>
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label="刷新消息"
        disabled={!connected || messagesQuery.isFetching}
        onClick={() => {
          void messagesQuery.refetch()
          bumpScreen()
        }}
      >
        <RefreshCw className={messagesQuery.isFetching ? "animate-spin" : ""} />
      </Button>
    </>
  )

  const timelineNode = (
    <QqMessageTimeline
      messages={timelineMessages}
      loading={messagesQuery.isFetching && rawMessages.length === 0}
      emptyText={
        inChat
          ? "暂无可见消息，点击刷新读取"
          : "先在上方选择好友/群聊，或点击画面进入 QQ 聊天"
      }
      scrollKey={currentChatTitle ?? ""}
      textSize={isSplit ? "sm" : "xs"}
      renderMessageActions={(msg) => {
        const raw = rawMsgMap.get(msg.id)
        if (!raw) return null
        return (
          <button
            type="button"
            onClick={() => setQuotedMsg(raw)}
            className={`inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] hover:bg-muted ${
              quotedMsg?.index === raw.index
                ? "text-primary font-medium"
                : "text-muted-foreground"
            }`}
          >
            <Quote className="size-2.5" />
            引用
          </button>
        )
      }}
    />
  )

  const composerNode = (
    <QqComposer
      idPrefix={`android-qq-composer-${serial ?? "default"}`}
      value={draft}
      onChange={setDraft}
      disabled={!connected || !inChat}
      sending={sendMutation.isPending}
      placeholder="输入消息发送到手机 QQ…（Ctrl/Cmd + Enter）"
      replyTo={
        quotedMsg
          ? {
              id: String(quotedMsg.index),
              senderName: `#${quotedMsg.index} ${quotedMsg.sender}`,
              text: quotedMsg.text,
            }
          : null
      }
      onClearReply={() => setQuotedMsg(null)}
      onSend={handleSend}
      sendContext={
        currentChatTitle
          ? {
              senderName: title,
              senderFallbackIcon: <Smartphone className="size-2.5" />,
              targetLabel: currentChatTitle,
            }
          : null
      }
      topSlot={
        <div className="flex items-center gap-1.5 border-b pb-1.5">
          <AtSign className="size-3.5 shrink-0 text-muted-foreground" />
          <Input
            size="sm"
            className="text-xs"
            value={mention}
            placeholder="可选：群聊 @成员名（如 全体成员 / Airy）"
            onChange={(e) => setMention(e.target.value)}
          />
        </div>
      }
    />
  )

  return (
    <QqChatShell
      layout={layout}
      focused={focused}
      identity={{
        title,
        subtitle: serial ?? null,
        avatarFallbackIcon: <Smartphone className="size-4" />,
        statusLabel: statusQuery.data
          ? connected
            ? "已连接"
            : "未连接"
          : statusQuery.isError
            ? "连接异常"
            : undefined,
        statusVariant: connected ? "default" : "destructive",
        hostLabel: hostLabel ?? (isSplit ? null : "真机 ADB"),
        hostNode: hostId ? (
          <HostDisplay
            hostId={hostId}
            name={hostLabel ?? undefined}
            iconClassName="size-3 shrink-0"
          />
        ) : hostLabel || !isSplit ? (
          <span className="inline-flex min-w-0 items-center gap-1">
            <Smartphone className="size-3 shrink-0" />
            <span className="truncate">{hostLabel ?? "真机 ADB"}</span>
          </span>
        ) : undefined,
      }}
      headerBadgesSlot={headerBadgesSlot}
      headerActions={headerActions}
      alerts={alertsNode}
      sidebar={isSplit ? pickerNode : undefined}
      columnPicker={!isSplit ? pickerNode : undefined}
      secondaryPane={screenPane}
      chatHeader={
        !isSplit && viewMode === "screen"
          ? null
          : activeTarget
            ? {
                target: activeTarget,
                actions: chatHeaderActions,
              }
            : null
      }
      emptyChatState={
        !isSplit &&
        viewMode === "screen" ? undefined : statusQuery.isPending ? (
          <Skeleton className="h-24 w-48" />
        ) : (
          "在左侧搜索或点击会话打开手机 QQ 聊天窗口"
        )
      }
      timeline={!isSplit && viewMode === "screen" ? undefined : timelineNode}
      composer={!isSplit && viewMode === "screen" ? undefined : composerNode}
      className={isSplit ? "md:h-[calc(100dvh-140px)]" : undefined}
    />
  )
}
