import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { Card, CardContent } from "@freewind-ui/primitives/card"
import { Input } from "@freewind-ui/primitives/input"
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@freewind-ui/primitives/popover"
import { Separator } from "@freewind-ui/primitives/separator"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Textarea } from "@freewind-ui/primitives/textarea"
import type { AndroidQqMessage } from "@shared/api-contract"
import { buildAndroidQqScreenUrl } from "@shared/client-api"
import { HOST_URL_PARAM, LOCAL_HOST_ID } from "@shared/hosts"
import { useQuery } from "@tanstack/react-query"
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
  Search,
  Send,
  Smartphone,
  Users,
  X,
} from "lucide-react"
import { type MouseEvent, type ReactNode, useState } from "react"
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

const buildAndroidQqPageHref = (hostId?: string | null): string => {
  const params = new URLSearchParams()
  if (hostId && hostId !== LOCAL_HOST_ID) {
    params.set(HOST_URL_PARAM, hostId)
  }
  params.set("feature", "android-qq")
  return `/?${params.toString()}`
}

export type AndroidQqColumnProps = {
  serial: string
  displayName?: string | null
  hostId?: string | null
  hostLabel?: string | null
  focused?: boolean
  onRemove?: () => void
  headerSlot?: ReactNode
}

/**
 * 可复用的竖栏「真机手机 QQ」组件：
 * 通过主控端 ADB + 无障碍 UI 展示实时画面（可点击坐标操控）与当前聊天消息，
 * 尺寸与 NapcatInstanceColumn 对齐，便于在全局页同屏并排。
 */
export const AndroidQqColumn = ({
  serial,
  displayName,
  hostId,
  hostLabel,
  focused = false,
  onRemove,
  headerSlot,
}: AndroidQqColumnProps) => {
  const [viewMode, setViewMode] = useState<ColumnViewMode>("split")
  const [autoRefreshScreen, setAutoRefreshScreen] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")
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
    connected && inChat && viewMode !== "screen"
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
    queryKey: ["android-qq", "screen-tick", serial],
    queryFn: () => Date.now(),
    initialData: () => Date.now(),
    refetchInterval:
      autoRefreshScreen && connected && viewMode !== "chat" ? 4_000 : false,
    staleTime: 0,
  })
  const screenNonce = screenTickQuery.data

  const bumpScreen = () => {
    void screenTickQuery.refetch()
  }

  const refreshColumn = () => {
    void statusQuery.refetch()
    if (connected && inChat && viewMode !== "screen") {
      void messagesQuery.refetch()
    }
    bumpScreen()
  }

  const handleOpenByQuery = async (query: string) => {
    const trimmed = query.trim()
    if (!trimmed) return
    setQuotedMsg(null)
    setPickerOpen(false)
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

  const title = displayName || statusQuery.data?.model || serial
  const currentChatTitle =
    messagesQuery.data?.chatTitle ?? statusQuery.data?.chatTitle ?? null
  const messages = messagesQuery.data?.messages ?? []
  const screenLabel = statusQuery.data?.screen
    ? (SCREEN_LABEL[statusQuery.data.screen] ?? statusQuery.data.screen)
    : null

  return (
    <Card
      size="sm"
      className={`flex min-h-[520px] min-w-0 flex-1 flex-col overflow-hidden md:h-full md:min-h-0 md:min-w-[340px] ${
        focused ? "border-primary/60" : ""
      }`}
    >
      <div className="flex min-w-0 flex-col gap-2 px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full border bg-muted text-muted-foreground">
            <Smartphone className="size-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-baseline gap-1.5">
              <span className="truncate text-sm font-semibold">{title}</span>
              <span className="shrink-0 font-mono text-xs text-muted-foreground">
                {serial}
              </span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              size="icon-sm"
              variant="ghost"
              nativeButton={false}
              aria-label={`打开 ${title} 手机 QQ 完整页`}
              title="在新标签页打开手机 QQ 完整页"
              render={
                <a
                  href={buildAndroidQqPageHref(hostId)}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink />
                </a>
              }
            />
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`刷新 ${title}`}
              disabled={statusQuery.isFetching || messagesQuery.isFetching}
              onClick={refreshColumn}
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
          </div>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Badge variant="outline" className="max-w-full truncate">
            <Smartphone className="size-3 shrink-0" />
            <span className="truncate">{hostLabel || "真机 ADB"}</span>
          </Badge>
          {headerSlot}
          {statusQuery.data ? (
            <Badge variant={connected ? "default" : "destructive"}>
              {connected ? "已连接" : "未连接"}
            </Badge>
          ) : statusQuery.isError ? (
            <Badge variant="destructive">连接异常</Badge>
          ) : (
            <Skeleton className="h-5 w-16" />
          )}
          {connected && screenLabel ? (
            <Badge variant="secondary">{screenLabel}</Badge>
          ) : null}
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
        </div>
      </div>

      <Separator />

      <CardContent className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden p-3">
        {statusQuery.isError ||
        (statusQuery.data && (!connected || statusQuery.data.error)) ? (
          <Alert variant="destructive" className="shrink-0">
            <AlertTitle>真机 QQ 连接异常</AlertTitle>
            <AlertDescription className="text-xs break-words">
              {statusQuery.error instanceof Error
                ? statusQuery.error.message
                : (statusQuery.data?.error ??
                  "请确认设备已连接 ADB 并打开手机 QQ")}
            </AlertDescription>
          </Alert>
        ) : null}

        {/* 会话切换 + 设备基础操作 */}
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
            <PopoverTrigger
              render={
                <Button
                  size="sm"
                  variant="outline"
                  className="min-w-0 flex-1 justify-start"
                  disabled={!connected}
                />
              }
            >
              <Search className="size-3.5 shrink-0" />
              <span className="truncate">
                {currentChatTitle ?? "搜索或切换好友/群聊…"}
              </span>
            </PopoverTrigger>
            <PopoverContent
              align="start"
              className="flex w-[min(21rem,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] flex-col gap-2 p-2.5"
            >
              <PopoverHeader>
                <PopoverTitle className="text-xs">
                  切换手机 QQ 会话
                </PopoverTitle>
              </PopoverHeader>
              <div className="flex gap-1.5">
                <Input
                  size="sm"
                  value={searchQuery}
                  placeholder="输入昵称 / 群名 / QQ 号"
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void handleOpenByQuery(searchQuery)
                  }}
                />
                <Button
                  size="sm"
                  disabled={!connected || !searchQuery.trim() || busy}
                  onClick={() => void handleOpenByQuery(searchQuery)}
                >
                  打开
                </Button>
              </div>
              <div className="flex gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  className="flex-1"
                  disabled={!connected || busy}
                  onClick={() => void chatsQuery.refetch().then(bumpScreen)}
                >
                  <MessageSquare />
                  读最近消息
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="flex-1"
                  disabled={!connected || busy}
                  onClick={() => void groupsQuery.refetch().then(bumpScreen)}
                >
                  <Users />
                  读群聊
                </Button>
              </div>
              <div className="flex max-h-56 flex-col gap-1 overflow-y-auto">
                {(chatsQuery.data?.chats ?? []).map((chat) => (
                  <button
                    key={`chat-${chat.title}-${chat.bounds.top}`}
                    type="button"
                    disabled={busy}
                    onClick={() => void handleOpenByQuery(chat.title)}
                    className="flex flex-col gap-0.5 rounded px-2 py-1.5 text-left text-xs hover:bg-muted"
                  >
                    <span className="truncate font-medium">{chat.title}</span>
                    <span className="truncate text-[11px] text-muted-foreground">
                      {chat.preview}
                    </span>
                  </button>
                ))}
                {(groupsQuery.data?.groups ?? []).map((name) => (
                  <button
                    key={`group-${name}`}
                    type="button"
                    disabled={busy}
                    onClick={() => void handleOpenByQuery(name)}
                    className="truncate rounded px-2 py-1.5 text-left text-xs hover:bg-muted"
                  >
                    <Users className="mr-1 inline size-3 text-muted-foreground" />
                    {name}
                  </button>
                ))}
              </div>
            </PopoverContent>
          </Popover>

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
          {viewMode !== "chat" ? (
            <Button
              size="sm"
              variant={autoRefreshScreen ? "secondary" : "outline"}
              onClick={() => {
                setAutoRefreshScreen((prev) => !prev)
                bumpScreen()
              }}
            >
              {autoRefreshScreen ? "自动刷新中" : "自动刷新"}
            </Button>
          ) : null}
        </div>

        {/* 实时画面区域 */}
        {viewMode !== "chat" ? (
          <div
            className={`flex min-h-0 flex-col items-center justify-center overflow-hidden rounded-md border bg-muted/20 p-1.5 ${
              viewMode === "screen" ? "flex-1" : "max-h-[260px] shrink-0"
            }`}
          >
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
        ) : null}

        {/* 聊天记录 + 发送区 */}
        {viewMode !== "screen" ? (
          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden">
            <div className="flex shrink-0 items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span className="truncate font-medium text-foreground">
                {currentChatTitle ?? "当前未进入聊天窗口"}
              </span>
              {inChat ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 px-1.5 text-[11px]"
                  disabled={!connected || busy}
                  onClick={() => {
                    void olderMutation.mutateAsync().then(bumpScreen)
                  }}
                >
                  <ArrowUp />
                  上翻
                </Button>
              ) : null}
            </div>

            <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto rounded-md border bg-muted/20 p-2">
              {messagesQuery.isFetching && messages.length === 0 ? (
                <Skeleton className="h-24" />
              ) : messages.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  {inChat
                    ? "暂无可见消息，点击刷新读取"
                    : "先在上方切换好友/群聊，或点击画面进入 QQ 聊天"}
                </p>
              ) : (
                messages.map((msg) => (
                  <div
                    key={`${msg.index}-${msg.bounds.top}`}
                    className={`flex flex-col gap-0.5 ${
                      msg.isSelf ? "items-end" : "items-start"
                    }`}
                  >
                    <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                      <span className="truncate">
                        {msg.sender}
                        {msg.time ? ` · ${msg.time}` : ""}
                      </span>
                      <button
                        type="button"
                        onClick={() => setQuotedMsg(msg)}
                        className="inline-flex items-center gap-0.5 rounded px-1 hover:bg-muted"
                      >
                        <Quote className="size-2.5" />
                      </button>
                    </div>
                    <div
                      className={`max-w-[90%] rounded-lg px-2.5 py-1 text-xs break-words whitespace-pre-wrap ${
                        quotedMsg?.index === msg.index
                          ? "ring-2 ring-primary"
                          : ""
                      } ${
                        msg.isSelf
                          ? "bg-primary text-primary-foreground"
                          : "border bg-background"
                      }`}
                    >
                      {msg.text}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="flex shrink-0 flex-col gap-1.5">
              {quotedMsg ? (
                <div className="flex items-center justify-between gap-1.5 rounded border bg-muted/50 px-2 py-1 text-[11px]">
                  <span className="truncate">
                    <Quote className="mr-1 inline size-3" />
                    {quotedMsg.sender}：{quotedMsg.text}
                  </span>
                  <button
                    type="button"
                    aria-label="取消引用"
                    onClick={() => setQuotedMsg(null)}
                  >
                    <X className="size-3" />
                  </button>
                </div>
              ) : null}
              <div className="flex items-center gap-1.5">
                <AtSign className="size-3 shrink-0 text-muted-foreground" />
                <Input
                  size="sm"
                  className="text-xs"
                  value={mention}
                  placeholder="可选：群聊 @成员名"
                  onChange={(e) => setMention(e.target.value)}
                />
              </div>
              <Textarea
                rows={2}
                value={draft}
                placeholder="发送消息到手机 QQ…（Ctrl/Cmd + Enter）"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                    e.preventDefault()
                    void handleSend()
                  }
                }}
              />
              <div className="flex justify-end">
                <Button
                  size="sm"
                  disabled={!connected || !inChat || !draft.trim() || busy}
                  onClick={() => void handleSend()}
                >
                  {sendMutation.isPending ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <Send />
                  )}
                  发送
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
