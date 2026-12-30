import { PageHeader } from "@freewind-ui/components/page-header"
import { RefreshButton } from "@freewind-ui/components/refresh-button"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@freewind-ui/primitives/card"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@freewind-ui/primitives/dropdown-menu"
import { Input } from "@freewind-ui/primitives/input"
import { Separator } from "@freewind-ui/primitives/separator"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@freewind-ui/primitives/tabs"
import { Textarea } from "@freewind-ui/primitives/textarea"
import type { AndroidQqMessage } from "@shared/api-contract"
import { buildAndroidQqScreenUrl } from "@shared/client-api"
import {
  ArrowLeft,
  ArrowUp,
  AtSign,
  ChevronDown,
  Container,
  Eye,
  Home,
  Loader2,
  MessageSquare,
  Quote,
  Search,
  Send,
  Smartphone,
  Users,
  X,
} from "lucide-react"
import { type MouseEvent, useState } from "react"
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

export const AndroidQqPage = ({
  activeHostIp,
  activeHostName,
  onOpenAndroid,
  onOpenDocker,
}: {
  activeHostIp?: string
  activeHostName?: string
  onOpenAndroid?: (tab: "overview" | "redroid" | "docker") => void
  onOpenDocker?: () => void
}) => {
  const [manualSerial, setManualSerial] = useState("")
  const activeSerial = manualSerial || activeHostIp || undefined

  const [leftTab, setLeftTab] = useState<"chats" | "groups">("chats")
  const [searchQuery, setSearchQuery] = useState("")
  const [draft, setDraft] = useState("")
  const [mention, setMention] = useState("")
  const [quotedMsg, setQuotedMsg] = useState<AndroidQqMessage | null>(null)
  const [showScreen, setShowScreen] = useState(true)
  const [screenNonce, setScreenNonce] = useState(() => Date.now())

  const statusQuery = useAndroidQqStatus(activeSerial)
  const connected = statusQuery.data?.connected === true
  const inChat = statusQuery.data?.screen === "chat"

  const chatsQuery = useAndroidQqChats(activeSerial, false)
  const groupsQuery = useAndroidQqGroups(activeSerial, 2, false)
  const messagesQuery = useAndroidQqMessages(activeSerial, connected && inChat)

  const openChatMutation = useOpenAndroidQqChat(activeSerial)
  const olderMutation = useLoadOlderAndroidQqMessages(activeSerial)
  const sendMutation = useSendAndroidQqMessage(activeSerial)
  const actionMutation = useRunAndroidQqAction(activeSerial)

  const busy =
    openChatMutation.isPending ||
    olderMutation.isPending ||
    sendMutation.isPending ||
    actionMutation.isPending ||
    chatsQuery.isFetching ||
    groupsQuery.isFetching

  const bumpScreen = () => setScreenNonce(Date.now())

  const handleOpenByQuery = async (query: string) => {
    const trimmed = query.trim()
    if (!trimmed) return
    setQuotedMsg(null)
    await openChatMutation.mutateAsync({ serial: activeSerial, query: trimmed })
    bumpScreen()
  }

  const handleSend = async () => {
    const text = draft.trim()
    if (!text) return
    await sendMutation.mutateAsync({
      serial: activeSerial,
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
    await actionMutation.mutateAsync({ serial: activeSerial, action })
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
      serial: activeSerial,
      action: "tap",
      x,
      y,
    })
    bumpScreen()
  }

  const currentTitle =
    messagesQuery.data?.chatTitle ?? statusQuery.data?.chatTitle ?? null
  const messages = messagesQuery.data?.messages ?? []

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex flex-wrap items-center gap-2 px-4 py-3">
        <Smartphone className="size-4" />
        <PageHeader title="手机 QQ" />
        {statusQuery.data ? (
          <Badge variant={connected ? "default" : "destructive"}>
            {connected
              ? `${statusQuery.data.model ?? "Android"} · ${statusQuery.data.serial}`
              : "未连接 ADB"}
          </Badge>
        ) : null}
        {connected && statusQuery.data ? (
          <Badge variant="outline">
            {SCREEN_LABEL[statusQuery.data.screen] ?? statusQuery.data.screen}
          </Badge>
        ) : null}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <select
            aria-label="选择 ADB 手机设备"
            className="h-8 max-w-60 rounded-md border bg-background px-2 font-mono text-xs"
            value={manualSerial}
            onChange={(e) => {
              setManualSerial(e.target.value)
              setQuotedMsg(null)
              bumpScreen()
            }}
          >
            <option value="">
              {activeHostIp
                ? `跟随当前：${activeHostName ?? activeHostIp} (${activeHostIp})`
                : "默认 Mi 6 (192.168.1.89:5555)"}
            </option>
            {(statusQuery.data?.devices ?? []).map((dev) => (
              <option key={dev.serial} value={dev.serial}>
                {dev.model ? `${dev.model} · ${dev.serial}` : dev.serial}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            variant={showScreen ? "secondary" : "outline"}
            onClick={() => {
              setShowScreen((prev) => !prev)
              bumpScreen()
            }}
          >
            <Eye />
            实时画面
          </Button>
          {onOpenAndroid || onOpenDocker ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label="管理设备或容器"
                  />
                }
              >
                <Container className="size-3.5" />
                设备 / 容器
                <ChevronDown className="size-3.5" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                {onOpenAndroid ? (
                  <DropdownMenuGroup>
                    <DropdownMenuLabel className="text-xs">
                      Android 管理
                    </DropdownMenuLabel>
                    <DropdownMenuItem onClick={() => onOpenAndroid("overview")}>
                      <Smartphone />
                      Android 设备总览
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onOpenAndroid("redroid")}>
                      <Container />
                      管理 Redroid 容器
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onOpenAndroid("docker")}>
                      <Container />
                      管理 Android Docker
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                ) : null}
                {onOpenAndroid && onOpenDocker ? (
                  <DropdownMenuSeparator />
                ) : null}
                {onOpenDocker ? (
                  <DropdownMenuItem onClick={onOpenDocker}>
                    <Container />去 Docker 管理
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
          <RefreshButton
            onRefresh={() => {
              void statusQuery.refetch()
              if (inChat) void messagesQuery.refetch()
              bumpScreen()
            }}
            loading={statusQuery.isFetching || messagesQuery.isFetching}
            disabled={statusQuery.isFetching}
          />
        </div>
      </header>
      <Separator />

      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-auto p-3 sm:p-4">
        {statusQuery.isError ||
        (statusQuery.data && (!connected || statusQuery.data.error)) ? (
          <Alert variant="destructive">
            <AlertTitle>手机 QQ 连接异常</AlertTitle>
            <AlertDescription className="text-xs">
              {statusQuery.error instanceof Error
                ? statusQuery.error.message
                : (statusQuery.data?.error ??
                  "请确认 Mi 6 已连接 ADB 并打开 QQ")}
            </AlertDescription>
          </Alert>
        ) : null}

        <div
          className={`grid min-h-0 flex-1 grid-cols-1 gap-3 ${
            showScreen
              ? "lg:grid-cols-[290px_minmax(0,1fr)_280px]"
              : "lg:grid-cols-[310px_minmax(0,1fr)]"
          }`}
        >
          {/* 左栏：搜索 + 最近会话 + 群聊列表 */}
          <Card className="flex min-h-0 flex-col">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">会话与群聊</CardTitle>
              <div className="flex gap-2">
                <Input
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
                  <Search />
                </Button>
              </div>
            </CardHeader>
            <CardContent className="flex min-h-0 flex-1 flex-col gap-2">
              <Tabs
                value={leftTab}
                onValueChange={(v) => setLeftTab(v as "chats" | "groups")}
                className="flex min-h-0 flex-1 flex-col gap-2"
              >
                <TabsList className="w-full">
                  <TabsTrigger value="chats" className="flex-1">
                    <MessageSquare className="size-3.5" />
                    最近消息
                  </TabsTrigger>
                  <TabsTrigger value="groups" className="flex-1">
                    <Users className="size-3.5" />
                    群聊
                  </TabsTrigger>
                </TabsList>

                <TabsContent
                  value="chats"
                  className="flex min-h-0 flex-1 flex-col gap-2"
                >
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!connected || busy}
                    onClick={() => {
                      void chatsQuery.refetch().then(bumpScreen)
                    }}
                  >
                    {chatsQuery.isFetching ? (
                      <Loader2 className="animate-spin" />
                    ) : (
                      <MessageSquare />
                    )}
                    从手机读取最近消息
                  </Button>
                  <div className="min-h-0 flex-1 overflow-auto">
                    {chatsQuery.isFetching ? (
                      <Skeleton className="h-32" />
                    ) : (chatsQuery.data?.chats.length ?? 0) === 0 ? (
                      <p className="py-6 text-center text-xs text-muted-foreground">
                        点击上方按钮同步手机「消息」列表
                      </p>
                    ) : (
                      <div className="flex flex-col gap-1">
                        {chatsQuery.data?.chats.map((chat) => (
                          <button
                            key={`${chat.title}-${chat.bounds.top}`}
                            type="button"
                            disabled={busy}
                            onClick={() => void handleOpenByQuery(chat.title)}
                            className="flex flex-col gap-0.5 rounded-md border border-transparent px-2.5 py-2 text-left text-xs transition-colors hover:bg-muted/60"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate font-medium">
                                {chat.title}
                              </span>
                              <span className="shrink-0 text-[10px] text-muted-foreground">
                                {chat.time}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-muted-foreground">
                                {chat.preview}
                              </span>
                              {chat.unread ? (
                                <Badge
                                  variant="destructive"
                                  className="ml-auto shrink-0 px-1 py-0 text-[10px]"
                                >
                                  {chat.unread}
                                </Badge>
                              ) : null}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </TabsContent>

                <TabsContent
                  value="groups"
                  className="flex min-h-0 flex-1 flex-col gap-2"
                >
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!connected || busy}
                    onClick={() => {
                      void groupsQuery.refetch().then(bumpScreen)
                    }}
                  >
                    {groupsQuery.isFetching ? (
                      <Loader2 className="animate-spin" />
                    ) : (
                      <Users />
                    )}
                    从手机读取群聊列表
                  </Button>
                  <div className="min-h-0 flex-1 overflow-auto">
                    {groupsQuery.isFetching ? (
                      <Skeleton className="h-32" />
                    ) : (groupsQuery.data?.groups.length ?? 0) === 0 ? (
                      <p className="py-6 text-center text-xs text-muted-foreground">
                        点击上方按钮读取「联系人 → 群聊」（支持自动翻页）
                      </p>
                    ) : (
                      <div className="flex flex-col gap-1">
                        {groupsQuery.data?.groups.map((name) => (
                          <button
                            key={name}
                            type="button"
                            disabled={busy}
                            onClick={() => void handleOpenByQuery(name)}
                            className="truncate rounded-md border border-transparent px-2.5 py-2 text-left text-xs font-medium transition-colors hover:bg-muted/60"
                          >
                            {name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </TabsContent>
              </Tabs>
              <p className="text-[11px] text-muted-foreground">
                注：QQ「好友」tab 为自绘
                View，无障碍读不到名字；请从「最近消息」或上方搜索（昵称/QQ号）打开好友。
              </p>
            </CardContent>
          </Card>

          {/* 中栏：当前聊天窗口 + 引用 + @ + 发送 */}
          <Card className="flex min-h-[420px] flex-col">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
              <div className="min-w-0">
                <CardTitle className="truncate text-base">
                  {currentTitle ?? "当前会话"}
                </CardTitle>
                <p className="font-mono text-[11px] text-muted-foreground">
                  {inChat
                    ? `可见 ${messages.length} 条消息 · 点消息右侧「引用」可回复`
                    : "在左侧搜索或点击会话打开聊天窗口"}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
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
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!connected || !inChat || busy}
                  onClick={() => {
                    void olderMutation.mutateAsync().then(bumpScreen)
                  }}
                >
                  <ArrowUp />
                  上翻历史
                </Button>
                <RefreshButton
                  onRefresh={() => {
                    void messagesQuery.refetch()
                    bumpScreen()
                  }}
                  loading={messagesQuery.isFetching}
                  disabled={!connected || messagesQuery.isFetching}
                />
              </div>
            </CardHeader>
            <Separator />
            <CardContent className="flex min-h-0 flex-1 flex-col gap-3 pt-3">
              <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto rounded-md border bg-muted/20 p-3">
                {messagesQuery.isFetching && messages.length === 0 ? (
                  <Skeleton className="h-32" />
                ) : messages.length === 0 ? (
                  <p className="py-10 text-center text-xs text-muted-foreground">
                    暂无可见消息；先从左侧打开一个好友或群聊，然后点刷新
                  </p>
                ) : (
                  messages.map((msg) => (
                    <div
                      key={`${msg.index}-${msg.bounds.top}`}
                      className={`flex flex-col gap-0.5 ${
                        msg.isSelf ? "items-end" : "items-start"
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span>
                          #{msg.index} {msg.sender}
                          {msg.time ? ` · ${msg.time}` : ""}
                        </span>
                        <button
                          type="button"
                          onClick={() => setQuotedMsg(msg)}
                          className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 hover:bg-muted"
                        >
                          <Quote className="size-3" />
                          引用
                        </button>
                      </div>
                      <div
                        className={`max-w-[85%] rounded-lg px-3 py-1.5 text-sm break-words whitespace-pre-wrap ${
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

              <div className="flex flex-col gap-2">
                {quotedMsg ? (
                  <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/50 px-2.5 py-1.5 text-xs">
                    <span className="truncate">
                      <Quote className="mr-1 inline size-3" />
                      引用 #{quotedMsg.index} {quotedMsg.sender}：
                      {quotedMsg.text}
                    </span>
                    <button
                      type="button"
                      onClick={() => setQuotedMsg(null)}
                      aria-label="取消引用"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                ) : null}

                <div className="flex items-center gap-2">
                  <AtSign className="size-3.5 shrink-0 text-muted-foreground" />
                  <Input
                    className="h-8 text-xs"
                    value={mention}
                    placeholder="可选：群聊 @成员名（如 全体成员 / Airy）"
                    onChange={(e) => setMention(e.target.value)}
                  />
                </div>

                <Textarea
                  rows={2}
                  value={draft}
                  placeholder="输入中文或英文消息（通过 hostdeck-agent 剪贴板粘贴发送，Ctrl/Cmd+Enter 发送）"
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                      e.preventDefault()
                      void handleSend()
                    }
                  }}
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-muted-foreground">
                    API: /api/android-qq/chats · /groups · /open · /send
                  </span>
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
            </CardContent>
          </Card>

          {/* 右栏：Mi 6 实时画面（可点击屏幕坐标直接操控） */}
          {showScreen ? (
            <Card className="flex min-h-[360px] flex-col">
              <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
                <CardTitle className="text-sm">实时画面（点击操作）</CardTitle>
                <RefreshButton
                  onRefresh={bumpScreen}
                  loading={actionMutation.isPending}
                />
              </CardHeader>
              <Separator />
              <CardContent className="flex flex-1 flex-col items-center justify-center gap-2 pt-3">
                {connected ? (
                  <button
                    type="button"
                    aria-label="点击手机 QQ 实时画面发送对应坐标点击"
                    className="w-full cursor-crosshair overflow-hidden rounded-md border bg-transparent p-0"
                    onClick={(e) => void handleTapScreenshot(e)}
                  >
                    <img
                      src={buildAndroidQqScreenUrl(activeSerial, screenNonce)}
                      alt="Mi 6 QQ 实时画面"
                      className="block max-h-[540px] w-full object-contain"
                    />
                  </button>
                ) : (
                  <p className="text-xs text-muted-foreground">未连接设备</p>
                )}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </main>
  )
}
