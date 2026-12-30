import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { Card, CardContent } from "@freewind-ui/primitives/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Input } from "@freewind-ui/primitives/input"
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@freewind-ui/primitives/popover"
import { Separator } from "@freewind-ui/primitives/separator"
import { Textarea } from "@freewind-ui/primitives/textarea"
import { describeError } from "@shared/format"
import { HOST_URL_PARAM, LOCAL_HOST_ID } from "@shared/hosts"
import {
  ExternalLink,
  Loader2,
  MessageSquare,
  Monitor,
  RefreshCw,
  Search,
  Send,
  Server,
  User,
  X,
} from "lucide-react"
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import {
  useLinuxQqHistory,
  useLinuxQqSessions,
  useOpenLinuxQqChat,
  useSearchLinuxQqContacts,
  useSendLinuxQqMessage,
  useSyncLinuxQqHistory,
} from "./queries"

const buildLinuxQqPageHref = (hostId?: string | null): string => {
  const params = new URLSearchParams()
  if (hostId && hostId !== LOCAL_HOST_ID) {
    params.set(HOST_URL_PARAM, hostId)
  }
  params.set("feature", "linux-qq")
  return `/?${params.toString()}`
}

const MiniAvatar = ({
  src,
  label,
  sizeClass = "size-7",
}: {
  src?: string | null
  label?: string | null
  sizeClass?: string
}) => {
  const clean = label?.trim() || ""
  if (src) {
    return (
      <img
        src={src}
        alt={clean || "QQ 头像"}
        className={`${sizeClass} shrink-0 rounded-full border bg-background object-cover`}
      />
    )
  }
  return (
    <div
      className={`${sizeClass} flex shrink-0 items-center justify-center rounded-full border bg-primary/10 text-[11px] font-semibold text-primary`}
    >
      {clean ? clean.slice(0, 1).toUpperCase() : <User className="size-3.5" />}
    </div>
  )
}

export type LinuxQqColumnProps = {
  hostId: string
  hostLabel: string
  instanceName: string
  displayName?: string | null
  state?: string | null
  focused?: boolean
  onRemove?: () => void
  headerSlot?: ReactNode
}

/**
 * 可复用的竖栏「Linux QQ」组件，尺寸与 NapcatInstanceColumn / AndroidQqColumn 对齐，
 * 用于在全局「群聊编排」页跨主机并排展示和发送消息。
 */
export const LinuxQqColumn = ({
  hostId,
  hostLabel,
  instanceName,
  displayName,
  state,
  focused = false,
  onRemove,
  headerSlot,
}: LinuxQqColumnProps) => {
  const running = state === "running"
  const [selectedChat, setSelectedChat] = useState("")
  const [pickerOpen, setPickerOpen] = useState(false)
  const [searchInput, setSearchInput] = useState("")
  const [searchResults, setSearchResults] = useState<string[] | null>(null)
  const [draft, setDraft] = useState("")
  const timelineRef = useRef<HTMLDivElement | null>(null)

  const sessionsQuery = useLinuxQqSessions(instanceName, running, hostId)
  const searchMutation = useSearchLinuxQqContacts(instanceName, hostId)
  const openMutation = useOpenLinuxQqChat(instanceName, hostId)
  const syncMutation = useSyncLinuxQqHistory(instanceName, hostId)
  const sendMutation = useSendLinuxQqMessage(instanceName, hostId)

  const sessionsData = sessionsQuery.data
  const selfName = sessionsData?.selfName ?? null
  const selfAvatar = sessionsData?.selfAvatar ?? null
  const stage = sessionsData?.stage ?? null
  const effectiveChat =
    selectedChat ||
    sessionsData?.activeChat ||
    sessionsData?.sessions[0]?.name ||
    ""

  const historyQuery = useLinuxQqHistory(
    instanceName,
    {
      ...(effectiveChat ? { chatName: effectiveChat } : {}),
      limit: 60,
    },
    hostId
  )

  const chatName = effectiveChat || historyQuery.data?.chatName || ""
  const resolvedSelfName = selfName || historyQuery.data?.selfName || null
  const avatarMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const [label, url] of Object.entries(
      historyQuery.data?.avatars ?? {}
    )) {
      map.set(label, url)
    }
    if (selfName && selfAvatar) map.set(selfName, selfAvatar)
    for (const session of sessionsData?.sessions ?? []) {
      if (session.avatar) map.set(session.name, session.avatar)
    }
    return map
  }, [historyQuery.data?.avatars, selfAvatar, selfName, sessionsData?.sessions])

  const messages = useMemo(
    () => [...(historyQuery.data?.items ?? [])].reverse(),
    [historyQuery.data?.items]
  )

  useEffect(() => {
    const el = timelineRef.current
    if (el && chatName && messages.length > 0) {
      el.scrollTop = el.scrollHeight
    }
  }, [chatName, messages.length])

  const handleSearch = async () => {
    const query = searchInput.trim()
    if (!query) {
      setSearchResults(null)
      return
    }
    const res = await searchMutation.mutateAsync({ query })
    setSearchResults(res.candidates)
  }

  const handleOpenChat = async (target: string) => {
    const trimmed = target.trim()
    if (!trimmed) return
    setSelectedChat(trimmed)
    setPickerOpen(false)
    setSearchResults(null)
    if (!running || stage !== "main") return
    const res = await openMutation.mutateAsync({ query: trimmed })
    if (res.opened) {
      setSelectedChat(res.activeChat || res.target || trimmed)
    }
  }

  const handleSend = async () => {
    const text = draft.trim()
    if (!text || !chatName) return
    const res = await sendMutation.mutateAsync({
      kind: "text",
      target: chatName,
      text,
      autoOpen: true,
    })
    setDraft("")
    void syncMutation.mutateAsync({
      mode: "incremental",
      chatName: res.activeChat,
      maxScrolls: 0,
    })
  }

  const handleComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      void handleSend()
    }
  }

  const title = selfName || displayName || instanceName
  const pageHref = buildLinuxQqPageHref(hostId)
  const statusLabel = !running
    ? "已停止"
    : sessionsQuery.isPending
      ? "检测中"
      : stage === "main"
        ? "在线"
        : stage === "login"
          ? "未登录"
          : "状态未知"

  return (
    <Card
      size="sm"
      className={`flex min-h-[520px] min-w-0 flex-1 flex-col overflow-hidden md:h-full md:min-h-0 md:min-w-[340px] ${
        focused ? "border-primary/60" : ""
      }`}
    >
      <div className="flex min-w-0 flex-col gap-2 px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          {selfAvatar ? (
            <MiniAvatar
              src={selfAvatar}
              label={selfName || title}
              sizeClass="size-9"
            />
          ) : (
            <div className="flex size-9 shrink-0 items-center justify-center rounded-full border bg-muted text-muted-foreground">
              <Monitor className="size-4" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-baseline gap-1.5">
              <span className="truncate text-sm font-semibold">{title}</span>
              <span className="shrink-0 font-mono text-xs text-muted-foreground">
                {instanceName}
              </span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              size="icon-sm"
              variant="ghost"
              nativeButton={false}
              aria-label={`打开 ${hostLabel} ${instanceName}`}
              title="跳转到 Linux QQ 页面"
              render={<a href={pageHref} />}
            >
              <ExternalLink />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`刷新 ${hostLabel} ${instanceName}`}
              disabled={!running || sessionsQuery.isFetching}
              onClick={() => {
                void sessionsQuery.refetch()
                void historyQuery.refetch()
              }}
            >
              <RefreshCw
                className={sessionsQuery.isFetching ? "animate-spin" : ""}
              />
            </Button>
            {onRemove ? (
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`移除 ${hostLabel} ${instanceName}`}
                title="移除此分栏"
                onClick={onRemove}
              >
                <X />
              </Button>
            ) : null}
          </div>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Badge variant="outline" className="shrink-0">
            <Server className="size-3" />
            {hostLabel}
          </Badge>
          <Badge
            variant={running && stage === "main" ? "default" : "outline"}
            className="shrink-0"
          >
            {statusLabel}
          </Badge>
          {headerSlot}
        </div>
      </div>

      <Separator />

      <CardContent className="flex min-h-0 flex-1 flex-col gap-0 p-0">
        {!running ? (
          <div className="flex flex-1 items-center justify-center p-4">
            <Empty>
              <EmptyHeader>
                <EmptyTitle className="text-sm">容器未运行</EmptyTitle>
                <EmptyDescription className="text-xs">
                  请在 Linux QQ 页面或 Docker 中启动 {instanceName}。
                </EmptyDescription>
              </EmptyHeader>
              <Button
                size="sm"
                variant="outline"
                nativeButton={false}
                render={<a href={pageHref} />}
              >
                打开 Linux QQ
              </Button>
            </Empty>
          </div>
        ) : sessionsQuery.isPending ? (
          <div className="flex flex-1 items-center justify-center gap-2 p-4 text-xs text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            正在检查登录状态...
          </div>
        ) : sessionsQuery.error ? (
          <div className="flex flex-1 items-center justify-center p-4 text-xs text-destructive">
            {describeError(sessionsQuery.error)}
          </div>
        ) : stage === "login" ? (
          <div className="flex flex-1 items-center justify-center p-4">
            <Empty>
              <EmptyHeader>
                <EmptyTitle className="text-sm">当前未登录</EmptyTitle>
                <EmptyDescription className="text-xs">
                  请先打开 Linux QQ 页面完成扫码或密码登录。
                </EmptyDescription>
              </EmptyHeader>
              <Button
                size="sm"
                nativeButton={false}
                render={<a href={pageHref} />}
              >
                去登录
              </Button>
            </Empty>
          </div>
        ) : (
          <>
            {/* 会话选择条 */}
            <div className="flex shrink-0 items-center gap-1.5 border-b bg-muted/20 px-3 py-2">
              <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
                <PopoverTrigger
                  render={
                    <Button
                      size="sm"
                      variant="outline"
                      className="min-w-0 flex-1 justify-start"
                    >
                      <MessageSquare className="size-3.5 shrink-0" />
                      <span className="truncate">
                        {chatName || "选择联系人或群"}
                      </span>
                    </Button>
                  }
                />
                <PopoverContent align="start" className="w-72">
                  <PopoverHeader>
                    <PopoverTitle className="text-xs">切换会话</PopoverTitle>
                  </PopoverHeader>
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center gap-1.5">
                      <Input
                        value={searchInput}
                        placeholder="搜联系人或群..."
                        className="min-w-0 flex-1"
                        onChange={(e) => {
                          setSearchInput(e.target.value)
                          if (!e.target.value.trim()) setSearchResults(null)
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void handleSearch()
                        }}
                      />
                      <Button
                        size="icon-sm"
                        variant="outline"
                        aria-label="搜索联系人或群"
                        disabled={
                          !searchInput.trim() || searchMutation.isPending
                        }
                        onClick={() => void handleSearch()}
                      >
                        {searchMutation.isPending ? (
                          <Loader2 className="animate-spin" />
                        ) : (
                          <Search />
                        )}
                      </Button>
                    </div>
                    <ul className="flex max-h-52 flex-col gap-0.5 overflow-y-auto">
                      {(searchResults
                        ? searchResults.map((name) => ({
                            name,
                            preview: "",
                            avatar: avatarMap.get(name) ?? null,
                          }))
                        : (sessionsData?.sessions ?? []).map((s) => ({
                            name: s.name,
                            preview: s.preview,
                            avatar: s.avatar ?? avatarMap.get(s.name) ?? null,
                          }))
                      ).map((item) => (
                        <li key={item.name}>
                          <button
                            type="button"
                            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs hover:bg-accent"
                            onClick={() => void handleOpenChat(item.name)}
                          >
                            <MiniAvatar
                              src={item.avatar}
                              label={item.name}
                              sizeClass="size-6"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-medium">
                                {item.name}
                              </div>
                              {item.preview ? (
                                <div className="truncate text-[11px] text-muted-foreground">
                                  {item.preview}
                                </div>
                              ) : null}
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                </PopoverContent>
              </Popover>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="同步消息"
                title="增量同步当前会话"
                disabled={!chatName || syncMutation.isPending}
                onClick={() =>
                  void syncMutation.mutateAsync({
                    mode: "incremental",
                    chatName,
                    maxScrolls: 5,
                  })
                }
              >
                <RefreshCw
                  className={syncMutation.isPending ? "animate-spin" : ""}
                />
              </Button>
            </div>

            {/* 消息列表 */}
            <div
              ref={timelineRef}
              className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto bg-muted/10 p-3"
            >
              {!chatName ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  点击上方选择一个会话
                </p>
              ) : historyQuery.isPending ? (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  加载消息中...
                </p>
              ) : messages.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  暂无消息
                </p>
              ) : (
                messages.map((msg, idx) => {
                  const prev = messages[idx - 1]
                  const showDate = !prev || prev.msgDate !== msg.msgDate
                  const isSelf = Boolean(
                    resolvedSelfName && msg.sender === resolvedSelfName
                  )
                  return (
                    <div key={msg.id} className="flex flex-col gap-1.5">
                      {showDate && msg.msgDate ? (
                        <div className="flex justify-center">
                          <span className="rounded-full border bg-background px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                            {msg.msgDate}
                          </span>
                        </div>
                      ) : null}
                      <div
                        className={`flex items-start gap-2 ${
                          isSelf ? "flex-row-reverse" : "flex-row"
                        }`}
                      >
                        <MiniAvatar
                          src={
                            isSelf
                              ? (selfAvatar ?? avatarMap.get(msg.sender))
                              : (avatarMap.get(msg.sender) ??
                                avatarMap.get(chatName))
                          }
                          label={msg.sender}
                          sizeClass="size-6"
                        />
                        <div
                          className={`flex min-w-0 max-w-[82%] flex-col gap-0.5 ${
                            isSelf ? "items-end" : "items-start"
                          }`}
                        >
                          <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                            <span className="truncate font-medium text-foreground/80">
                              {msg.sender}
                            </span>
                            <span className="font-mono">{msg.msgTime}</span>
                          </div>
                          <div
                            className={`rounded-lg px-2.5 py-1.5 text-xs break-words whitespace-pre-wrap ${
                              isSelf
                                ? "bg-primary text-primary-foreground"
                                : "border bg-background text-foreground"
                            }`}
                          >
                            {msg.content}
                          </div>
                        </div>
                      </div>
                    </div>
                  )
                })
              )}
            </div>

            {/* 发送区 */}
            <div className="flex shrink-0 items-end gap-2 border-t bg-background p-2.5">
              <Textarea
                rows={2}
                value={draft}
                disabled={!chatName}
                placeholder={
                  chatName
                    ? `发给「${chatName}」（Ctrl/Cmd+Enter）`
                    : "先选择会话..."
                }
                className="min-h-0 flex-1 resize-none text-xs"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={handleComposerKeyDown}
              />
              <Button
                size="sm"
                disabled={!chatName || !draft.trim() || sendMutation.isPending}
                onClick={() => void handleSend()}
              >
                {sendMutation.isPending ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Send className="size-3.5" />
                )}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
