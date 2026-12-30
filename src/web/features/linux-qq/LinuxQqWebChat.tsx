import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { Card } from "@freewind-ui/primitives/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Input } from "@freewind-ui/primitives/input"
import { Textarea } from "@freewind-ui/primitives/textarea"
import type {
  LinuxQqHistoryMessage,
  LinuxQqInstance,
} from "@shared/api-contract"
import { describeError } from "@shared/format"
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  History,
  ImagePlus,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Send,
  Settings,
  Sparkles,
  Terminal,
  User,
  X,
} from "lucide-react"
import {
  type ChangeEvent,
  type KeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { LinuxQqLogsDialog } from "./LinuxQqLogsDialog"
import { LinuxQqSettingsDialog } from "./LinuxQqSettingsDialog"
import {
  useLinuxQqAction,
  useLinuxQqHistory,
  useLinuxQqSessions,
  useOpenLinuxQqChat,
  useSearchLinuxQqContacts,
  useSendLinuxQqMessage,
  useSuggestLinuxQqAiReply,
  useSyncLinuxQqHistory,
} from "./queries"

type PendingSentMessage = LinuxQqHistoryMessage & {
  pendingSync: true
}

type TimelineMessage = LinuxQqHistoryMessage & {
  pendingSync?: boolean
}

const formatMsgDate = (ts: number): string => {
  const d = new Date(ts)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${y}/${m}/${day}`
}

const formatMsgTime = (ts: number): string => {
  const d = new Date(ts)
  const h = String(d.getHours()).padStart(2, "0")
  const min = String(d.getMinutes()).padStart(2, "0")
  return `${h}:${min}`
}

type ApiTraceEntry = {
  id: number
  at: string
  method: "GET" | "POST"
  endpoint: string
  ok: boolean
  durationMs: number
  summary: string
}

const formatClock = (ts: number): string =>
  new Date(ts).toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })

const formatSyncTime = (ts: number): string =>
  new Date(ts).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  })

const getInitial = (label: string): string => {
  const trimmed = label.trim()
  return trimmed ? trimmed.slice(0, 1).toUpperCase() : "?"
}

const QqAvatar = ({
  src,
  label,
  sizeClass = "size-9",
}: {
  src?: string | null | undefined
  label?: string | null | undefined
  sizeClass?: string
}) => {
  const cleanLabel = label?.trim() || ""
  if (src) {
    return (
      <img
        src={src}
        alt={cleanLabel || "QQ 头像"}
        className={`${sizeClass} shrink-0 rounded-full border bg-background object-cover`}
      />
    )
  }
  return (
    <div
      className={`${sizeClass} flex shrink-0 items-center justify-center rounded-full border bg-primary/10 text-xs font-semibold text-primary`}
    >
      {cleanLabel ? getInitial(cleanLabel) : <User className="size-4" />}
    </div>
  )
}

/** 网页版 QQ（纯 HostDeck API 驱动，验证全链路接口可用）。 */
export const LinuxQqWebChat = ({
  instance,
  onOpenVnc,
}: {
  instance: LinuxQqInstance
  onOpenVnc: () => void
}) => {
  const running = instance.state === "running"
  const [selectedChat, setSelectedChat] = useState("")
  const [mobileShowChat, setMobileShowChat] = useState(false)
  const [searchInput, setSearchInput] = useState("")
  const [searchResults, setSearchResults] = useState<string[] | null>(null)
  const [inChatSearchOpen, setInChatSearchOpen] = useState(false)
  const [inChatQuery, setInChatQuery] = useState("")
  const [draft, setDraft] = useState("")
  const [pendingSent, setPendingSent] = useState<PendingSentMessage[]>([])
  const [aiCandidates, setAiCandidates] = useState<string[]>([])
  const [traceOpen, setTraceOpen] = useState(false)
  const [showOfflineArchive, setShowOfflineArchive] = useState(false)
  const [traces, setTraces] = useState<ApiTraceEntry[]>([])
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [logsOpen, setLogsOpen] = useState(false)
  const traceIdRef = useRef(0)
  const pendingIdRef = useRef(0)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const timelineRef = useRef<HTMLDivElement | null>(null)

  const actionMutation = useLinuxQqAction()
  const sessionsQuery = useLinuxQqSessions(instance.name, running)
  const searchMutation = useSearchLinuxQqContacts(instance.name)
  const openMutation = useOpenLinuxQqChat(instance.name)
  const syncMutation = useSyncLinuxQqHistory(instance.name)
  const sendMutation = useSendLinuxQqMessage(instance.name)
  const aiMutation = useSuggestLinuxQqAiReply(instance.name)

  const appendTrace = (
    method: "GET" | "POST",
    endpoint: string,
    startedAt: number,
    ok: boolean,
    summary: string
  ) => {
    traceIdRef.current += 1
    const entry: ApiTraceEntry = {
      id: traceIdRef.current,
      at: formatClock(Date.now()),
      method,
      endpoint,
      ok,
      durationMs: Math.round(performance.now() - startedAt),
      summary,
    }
    setTraces((prev) => [entry, ...prev].slice(0, 12))
  }

  const sessionsData = sessionsQuery.data
  const selfName = sessionsData?.selfName ?? null
  const selfAvatar = sessionsData?.selfAvatar ?? null
  const activeRemoteChat = sessionsData?.activeChat ?? null
  const isOfflineArchive = !running || sessionsData?.stage === "login"
  const effectiveChat =
    selectedChat || activeRemoteChat || sessionsData?.sessions[0]?.name || ""

  const historyQuery = useLinuxQqHistory(instance.name, {
    ...(effectiveChat ? { chatName: effectiveChat } : {}),
    ...(inChatQuery.trim() ? { q: inChatQuery.trim() } : {}),
    limit: 120,
  })

  const chatName = effectiveChat || historyQuery.data?.chatName || ""
  const resolvedSelfName = selfName || historyQuery.data?.selfName || null
  const syncStates = historyQuery.data?.chats ?? []
  const currentSyncState = syncStates.find((item) => item.chatName === chatName)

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

  // SQLite 查询默认最新在前，聊天时间线转为旧 -> 新展示，并追加刚确认发出的待同步消息
  const timelineMessages = useMemo<TimelineMessage[]>(() => {
    const archived = [...(historyQuery.data?.items ?? [])].reverse()
    const keyword = inChatQuery.trim().toLowerCase()
    const pending = pendingSent.filter((item) => {
      if (item.instanceName !== instance.name || item.chatName !== chatName) {
        return false
      }
      if (!keyword) return true
      return (
        item.content.toLowerCase().includes(keyword) ||
        item.sender.toLowerCase().includes(keyword)
      )
    })
    return pending.length > 0 ? [...archived, ...pending] : archived
  }, [
    chatName,
    historyQuery.data?.items,
    inChatQuery,
    instance.name,
    pendingSent,
  ])

  const conversationList = useMemo(() => {
    const items: Array<{
      name: string
      avatar: string | null | undefined
      lastTime: string | null
      preview: string | null
      live: boolean
    }> = []
    const seen = new Set<string>()
    for (const session of sessionsData?.sessions ?? []) {
      seen.add(session.name)
      items.push({
        name: session.name,
        avatar: session.avatar ?? avatarMap.get(session.name),
        lastTime: session.lastTime || null,
        preview: session.preview || null,
        live: true,
      })
    }
    for (const chat of syncStates) {
      if (seen.has(chat.chatName)) continue
      seen.add(chat.chatName)
      items.push({
        name: chat.chatName,
        avatar: avatarMap.get(chat.chatName),
        lastTime: null,
        preview: null,
        live: false,
      })
    }
    return items
  }, [avatarMap, sessionsData?.sessions, syncStates])

  useEffect(() => {
    const el = timelineRef.current
    if (el && chatName && timelineMessages.length > 0) {
      el.scrollTop = el.scrollHeight
    }
  }, [chatName, timelineMessages.length])

  const handleRefreshSessions = async () => {
    const started = performance.now()
    const res = await sessionsQuery.refetch()
    if (res.data) {
      appendTrace(
        "GET",
        "/sessions",
        started,
        true,
        `stage=${res.data.stage} · active=${res.data.activeChat ?? "无"} · ${res.data.sessions.length} 会话`
      )
    } else if (res.error) {
      appendTrace("GET", "/sessions", started, false, describeError(res.error))
    }
  }

  const handleSearch = async () => {
    const query = searchInput.trim()
    if (!query) {
      setSearchResults(null)
      return
    }
    const started = performance.now()
    try {
      const res = await searchMutation.mutateAsync({ query })
      setSearchResults(res.candidates)
      appendTrace(
        "POST",
        "/search",
        started,
        true,
        `"${query}" -> ${res.candidates.length} 个候选`
      )
    } catch (error) {
      appendTrace("POST", "/search", started, false, describeError(error))
    }
  }

  const handleOpenChat = async (target: string, fromSearch = false) => {
    const trimmed = target.trim()
    if (!trimmed) return
    setSelectedChat(trimmed)
    setMobileShowChat(true)
    setAiCandidates([])
    if (!running) return

    const started = performance.now()
    try {
      const res = await openMutation.mutateAsync({ query: trimmed })
      const resolved = res.activeChat || res.target || trimmed
      if (res.opened) {
        setSelectedChat(resolved)
        if (fromSearch) setSearchResults(null)
      }
      appendTrace(
        "POST",
        "/open",
        started,
        res.opened,
        res.opened
          ? `已打开「${resolved}」`
          : `未命中「${trimmed}」（候选 ${res.candidates.length}）`
      )
    } catch (error) {
      appendTrace("POST", "/open", started, false, describeError(error))
    }
  }

  const handleSync = async (
    mode: "incremental" | "backfill",
    targetOverride?: string,
    maxScrollsOverride?: number
  ) => {
    const target = targetOverride ?? chatName
    const syncStartedAt = Date.now()
    const started = performance.now()
    try {
      const res = await syncMutation.mutateAsync({
        mode,
        ...(target ? { chatName: target } : {}),
        maxScrolls: maxScrollsOverride ?? (mode === "backfill" ? 60 : 5),
      })
      setSelectedChat(res.chatName)
      // 同步并刷新归档查询完成后，原子移除该会话此前已上屏的待同步气泡
      setPendingSent((prev) =>
        prev.filter(
          (item) =>
            !(
              item.instanceName === instance.name &&
              item.chatName === res.chatName &&
              item.capturedAt <= syncStartedAt
            )
        )
      )
      appendTrace(
        "POST",
        "/history/sync",
        started,
        true,
        `${mode} · 新增 ${res.inserted} / 跳过 ${res.skipped} / 共 ${res.total}`
      )
    } catch (error) {
      appendTrace("POST", "/history/sync", started, false, describeError(error))
    }
  }

  const handleSendText = async () => {
    const text = draft
    if (!text.trim() || !chatName) return
    const started = performance.now()
    try {
      const res = await sendMutation.mutateAsync({
        kind: "text",
        target: chatName,
        text,
        autoOpen: true,
      })
      const sentAt = Date.now()
      pendingIdRef.current += 1
      setPendingSent((prev) => [
        ...prev,
        {
          id: -pendingIdRef.current,
          instanceName: instance.name,
          chatName: res.activeChat,
          msgDate: formatMsgDate(sentAt),
          msgTime: formatMsgTime(sentAt),
          sender: selfName || "我",
          content: text.trim(),
          capturedAt: sentAt,
          pendingSync: true,
        },
      ])
      setDraft("")
      setAiCandidates([])
      appendTrace(
        "POST",
        "/send",
        started,
        true,
        `text ->「${res.activeChat}」`
      )
      // 弹窗常开复用，发送后只需抓首屏增量，无需滚动或关窗
      void handleSync("incremental", res.activeChat, 0)
    } catch (error) {
      appendTrace("POST", "/send", started, false, describeError(error))
    }
  }

  const handleImagePick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file || !chatName) return
    const reader = new FileReader()
    reader.onload = async () => {
      if (typeof reader.result !== "string") return
      const started = performance.now()
      try {
        const res = await sendMutation.mutateAsync({
          kind: "image",
          target: chatName,
          imageBase64: reader.result,
          autoOpen: true,
        })
        appendTrace(
          "POST",
          "/send",
          started,
          true,
          `image ->「${res.activeChat}」`
        )
      } catch (error) {
        appendTrace("POST", "/send", started, false, describeError(error))
      }
    }
    reader.readAsDataURL(file)
  }

  const handleAiSuggest = async () => {
    const context = timelineMessages
      .slice(-20)
      .map((m) => `[${m.msgDate} ${m.msgTime}] ${m.sender}: ${m.content}`)
      .join("\n")
    const started = performance.now()
    try {
      const res = await aiMutation.mutateAsync({
        prompt: draft.trim(),
        ocrContext: context,
      })
      setAiCandidates(res.candidates)
      appendTrace(
        "POST",
        "/ai-suggest",
        started,
        true,
        `生成 ${res.candidates.length} 条候选（${res.modelId}）`
      )
    } catch (error) {
      appendTrace("POST", "/ai-suggest", started, false, describeError(error))
    }
  }

  const handleComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      void handleSendText()
    }
  }

  const title = instance.displayName || instance.name
  const busy =
    openMutation.isPending ||
    syncMutation.isPending ||
    sendMutation.isPending ||
    searchMutation.isPending
  const hasHistory = syncStates.length > 0
  const syncTitle = currentSyncState
    ? `上次同步 ${formatSyncTime(currentSyncState.lastSyncAt)}（共 ${currentSyncState.totalCount} 条${currentSyncState.reachedEnd ? "，已达最早记录" : ""}）`
    : undefined

  // 首次探测登录态时先显示轻量加载卡片，避免未登录时闪出整套聊天界面
  if (running && sessionsQuery.isPending && !showOfflineArchive) {
    return (
      <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col gap-2.5">
        <Card className="flex min-h-[360px] flex-1 items-center justify-center p-6">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            正在检查登录状态...
          </div>
        </Card>
      </div>
    )
  }

  // 未运行 / 未登录时默认只展示聚焦状态页，避免把空会话和离线存档铺满屏幕
  if (isOfflineArchive && !showOfflineArchive) {
    return (
      <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col gap-2.5">
        <Card className="flex min-h-[360px] flex-1 items-center justify-center p-6">
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{!running ? "容器未运行" : "当前未登录"}</EmptyTitle>
              <EmptyDescription>
                {!running
                  ? `${title} 当前已停止，启动后即可使用网页版 QQ。`
                  : `${title} 停在登录页，请先在容器画面完成扫码或密码登录。`}
              </EmptyDescription>
            </EmptyHeader>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {!running ? (
                <Button
                  size="sm"
                  disabled={actionMutation.isPending}
                  onClick={() =>
                    void actionMutation.mutateAsync({
                      name: instance.name,
                      action: "start",
                    })
                  }
                >
                  <Play className="size-3.5" />
                  启动容器
                </Button>
              ) : (
                <>
                  <Button size="sm" onClick={onOpenVnc}>
                    打开容器画面登录
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={sessionsQuery.isFetching}
                    onClick={() => void handleRefreshSessions()}
                  >
                    <RefreshCw
                      className={
                        sessionsQuery.isFetching
                          ? "size-3.5 animate-spin"
                          : "size-3.5"
                      }
                    />
                    刷新状态
                  </Button>
                </>
              )}
              {hasHistory ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setShowOfflineArchive(true)}
                >
                  <History className="size-3.5" />
                  查看历史记录
                </Button>
              ) : null}
            </div>
          </Empty>
        </Card>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col gap-2.5">
      {isOfflineArchive ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-xs">
          <span className="text-muted-foreground">
            {!running
              ? "容器未运行，当前仅浏览历史记录"
              : "当前未登录，当前仅浏览历史记录"}
          </span>
          <div className="ml-auto flex items-center gap-1.5">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setShowOfflineArchive(false)}
            >
              返回
            </Button>
            {!running ? (
              <Button
                size="sm"
                disabled={actionMutation.isPending}
                onClick={() =>
                  void actionMutation.mutateAsync({
                    name: instance.name,
                    action: "start",
                  })
                }
              >
                <Play className="size-3.5" />
                启动容器
              </Button>
            ) : (
              <Button size="sm" onClick={onOpenVnc}>
                去登录
              </Button>
            )}
          </div>
        </div>
      ) : null}

      <Card className="flex min-h-[540px] flex-1 flex-col gap-0 overflow-hidden py-0 md:h-[calc(100dvh-160px)] md:flex-row">
        {/* 左侧栏：登录账号 + 搜索联系人/群 + 会话列表 */}
        <aside
          className={`flex min-h-0 w-full flex-col border-b bg-muted/20 md:w-72 md:shrink-0 md:border-r md:border-b-0 lg:w-80 ${
            mobileShowChat ? "hidden md:flex" : "flex"
          }`}
        >
          {/* 顶部账号栏 */}
          <div className="flex items-center gap-2 border-b px-3 py-2.5">
            <QqAvatar
              src={selfAvatar}
              label={resolvedSelfName}
              sizeClass="size-8"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-xs font-semibold">
                  {selfName || title}
                </span>
                <Badge
                  variant={
                    running && sessionsData?.stage === "main"
                      ? "default"
                      : "outline"
                  }
                  className="shrink-0"
                >
                  {running
                    ? sessionsData?.stage === "main"
                      ? "在线"
                      : sessionsData?.stage === "login"
                        ? "未登录"
                        : "连接中"
                    : "已停止"}
                </Badge>
              </div>
              <p className="truncate text-[11px] text-muted-foreground">
                {instance.name}
                {instance.memoryUsage
                  ? ` · ${instance.memoryUsage.split("/")[0]?.trim()}`
                  : ""}
              </p>
            </div>
            <Button
              size="sm"
              variant="ghost"
              aria-label="刷新会话"
              disabled={!running || sessionsQuery.isFetching}
              onClick={() => void handleRefreshSessions()}
            >
              <RefreshCw
                className={
                  sessionsQuery.isFetching
                    ? "size-3.5 animate-spin"
                    : "size-3.5"
                }
              />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label="容器日志"
              onClick={() => setLogsOpen(true)}
            >
              <Terminal className="size-3.5" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label="实例设置"
              onClick={() => setSettingsOpen(true)}
            >
              <Settings className="size-3.5" />
            </Button>
          </div>

          {/* 搜索栏（仅在线时显示） */}
          {!isOfflineArchive ? (
            <div className="flex flex-col gap-2 border-b p-2.5">
              <div className="flex items-center gap-1.5">
                <Input
                  value={searchInput}
                  placeholder="搜联系人或群..."
                  className="min-w-0 flex-1 bg-background"
                  onChange={(e) => {
                    setSearchInput(e.target.value)
                    if (!e.target.value.trim()) setSearchResults(null)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void handleSearch()
                  }}
                />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={
                    !running || !searchInput.trim() || searchMutation.isPending
                  }
                  onClick={() => void handleSearch()}
                >
                  {searchMutation.isPending ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Search className="size-3.5" />
                  )}
                  搜索
                </Button>
              </div>

              {searchResults ? (
                <div className="flex flex-col gap-1 rounded-md border bg-background p-2">
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>搜索候选（{searchResults.length}）</span>
                    <button
                      type="button"
                      aria-label="关闭搜索候选"
                      onClick={() => setSearchResults(null)}
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                  {searchResults.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      未找到匹配联系人或群
                    </p>
                  ) : (
                    <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto">
                      {searchResults.map((candidate) => (
                        <li key={candidate}>
                          <button
                            type="button"
                            className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs hover:bg-accent"
                            onClick={() => void handleOpenChat(candidate, true)}
                          >
                            <Search className="size-3 shrink-0 text-muted-foreground" />
                            <span className="truncate">{candidate}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* 统一会话列表 */}
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            {sessionsQuery.isPending &&
            running &&
            conversationList.length === 0 ? (
              <p className="px-3 py-3 text-xs text-muted-foreground">
                读取会话列表中...
              </p>
            ) : sessionsQuery.error && conversationList.length === 0 ? (
              <p className="px-3 py-3 text-xs text-destructive">
                {describeError(sessionsQuery.error)}
              </p>
            ) : conversationList.length === 0 ? (
              <p className="px-3 py-3 text-xs text-muted-foreground">
                暂无会话，可尝试上方搜索
              </p>
            ) : (
              <ul className="flex flex-col">
                {conversationList.map((chat) => {
                  const isSelected = chat.name === chatName
                  return (
                    <li key={chat.name} className="shrink-0">
                      <button
                        type="button"
                        className={`flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors ${
                          isSelected
                            ? "bg-primary/10 text-foreground"
                            : "hover:bg-accent"
                        }`}
                        onClick={() => {
                          if (chat.live && !isOfflineArchive) {
                            void handleOpenChat(chat.name)
                          } else {
                            setSelectedChat(chat.name)
                            setMobileShowChat(true)
                          }
                        }}
                      >
                        <QqAvatar src={chat.avatar} label={chat.name} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-medium">
                              {chat.name}
                            </span>
                            {chat.lastTime ? (
                              <span className="ml-auto shrink-0 font-mono text-[10px] text-muted-foreground">
                                {chat.lastTime}
                              </span>
                            ) : null}
                          </div>
                          {chat.preview ? (
                            <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                              {chat.preview}
                            </p>
                          ) : null}
                        </div>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </aside>

        {/* 右侧主聊天区 */}
        <section
          className={`flex min-h-0 min-w-0 flex-1 flex-col ${
            mobileShowChat ? "flex" : "hidden md:flex"
          }`}
        >
          {/* 聊天顶栏 */}
          <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5">
            <Button
              size="sm"
              variant="ghost"
              aria-label="返回会话列表"
              className="md:hidden"
              onClick={() => setMobileShowChat(false)}
            >
              <ArrowLeft className="size-4" />
            </Button>

            {chatName ? (
              <>
                <QqAvatar
                  src={avatarMap.get(chatName)}
                  label={chatName}
                  sizeClass="size-8"
                />
                <h2 className="min-w-0 truncate text-sm font-semibold">
                  {chatName}
                </h2>

                <div className="ml-auto flex flex-wrap items-center gap-1.5">
                  {!isOfflineArchive ? (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        title={syncTitle}
                        disabled={!running || syncMutation.isPending}
                        onClick={() => void handleSync("incremental")}
                      >
                        {syncMutation.isPending &&
                        syncMutation.variables?.mode === "incremental" ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="size-3.5" />
                        )}
                        增量同步
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        title={syncTitle}
                        disabled={!running || syncMutation.isPending}
                        onClick={() => void handleSync("backfill")}
                      >
                        {syncMutation.isPending &&
                        syncMutation.variables?.mode === "backfill" ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <History className="size-3.5" />
                        )}
                        全量同步
                      </Button>
                    </>
                  ) : null}
                  <Button
                    size="sm"
                    variant={inChatSearchOpen ? "secondary" : "ghost"}
                    aria-label="搜索消息"
                    onClick={() => {
                      setInChatSearchOpen((prev) => {
                        if (prev) setInChatQuery("")
                        return !prev
                      })
                    }}
                  >
                    <Search className="size-3.5" />
                  </Button>
                </div>
              </>
            ) : (
              <span className="text-xs text-muted-foreground">
                请选择一个会话
              </span>
            )}
          </div>

          {inChatSearchOpen ? (
            <div className="flex items-center gap-2 border-b bg-muted/20 px-3 py-2">
              <Search className="size-3.5 shrink-0 text-muted-foreground" />
              <Input
                value={inChatQuery}
                placeholder="搜索消息内容或发送人..."
                className="min-w-0 flex-1 bg-background"
                onChange={(e) => setInChatQuery(e.target.value)}
              />
              {inChatQuery ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setInChatQuery("")}
                >
                  清空
                </Button>
              ) : null}
            </div>
          ) : null}

          {/* 消息时间线 */}
          <div
            ref={timelineRef}
            className="flex min-h-[260px] flex-1 flex-col gap-2 overflow-y-auto bg-muted/10 p-3 sm:p-4"
          >
            {!chatName ? (
              <div className="flex flex-1 items-center justify-center">
                <Empty>
                  <EmptyHeader>
                    <EmptyTitle>未选择会话</EmptyTitle>
                    <EmptyDescription>
                      从左侧选择会话，或在上方搜索联系人 / 群。
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              </div>
            ) : historyQuery.isPending ? (
              <p className="text-xs text-muted-foreground">加载消息中...</p>
            ) : historyQuery.error ? (
              <p className="text-xs text-destructive">
                读取历史消息失败：{describeError(historyQuery.error)}
              </p>
            ) : timelineMessages.length === 0 ? (
              <div className="flex flex-1 items-center justify-center">
                <Empty>
                  <EmptyHeader>
                    <EmptyTitle>
                      {inChatQuery ? "未命中匹配消息" : "暂无消息"}
                    </EmptyTitle>
                    <EmptyDescription>
                      {inChatQuery
                        ? "尝试更换关键词，或清空搜索词查看全部记录。"
                        : isOfflineArchive
                          ? "该会话还没有已保存的记录。"
                          : "点击「全量同步」从 QQ 聊天记录中抓取历史消息。"}
                    </EmptyDescription>
                  </EmptyHeader>
                  {!inChatQuery && !isOfflineArchive && running ? (
                    <Button
                      size="sm"
                      disabled={syncMutation.isPending}
                      onClick={() => void handleSync("backfill")}
                    >
                      <History className="size-3.5" />
                      全量同步
                    </Button>
                  ) : null}
                </Empty>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                {timelineMessages.map((msg, idx) => {
                  const prev = timelineMessages[idx - 1]
                  const showDate = !prev || prev.msgDate !== msg.msgDate
                  const isSelf = Boolean(
                    msg.pendingSync ||
                      (resolvedSelfName && msg.sender === resolvedSelfName)
                  )
                  return (
                    <div key={msg.id} className="flex flex-col gap-2">
                      {showDate && msg.msgDate ? (
                        <div className="flex justify-center">
                          <span className="rounded-full border bg-background px-2.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                            {msg.msgDate}
                          </span>
                        </div>
                      ) : null}
                      <div
                        className={`flex items-start gap-2 ${
                          isSelf ? "flex-row-reverse" : "flex-row"
                        }`}
                      >
                        <QqAvatar
                          src={
                            isSelf
                              ? (selfAvatar ?? avatarMap.get(msg.sender))
                              : (avatarMap.get(msg.sender) ??
                                avatarMap.get(chatName))
                          }
                          label={msg.sender}
                          sizeClass="size-8"
                        />
                        <div
                          className={`flex min-w-0 max-w-[82%] flex-col gap-0.5 sm:max-w-[70%] ${
                            isSelf ? "items-end" : "items-start"
                          }`}
                        >
                          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                            <span className="font-medium text-foreground/80">
                              {msg.sender}
                            </span>
                            <span className="font-mono">{msg.msgTime}</span>
                            {msg.pendingSync ? (
                              <span className="text-[10px] text-muted-foreground">
                                已发·同步中
                              </span>
                            ) : null}
                          </div>
                          <div
                            className={`rounded-lg px-3 py-2 text-sm break-words whitespace-pre-wrap ${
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
                })}
              </div>
            )}
          </div>

          {/* 底部发送栏与 API 调用实录（仅在线时显示） */}
          {!isOfflineArchive ? (
            <>
              <div className="flex flex-col gap-2 border-t bg-background p-2.5 sm:p-3">
                {aiCandidates.length > 0 ? (
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>AI 候选回复（点击填入，不自动发送）</span>
                      <button
                        type="button"
                        aria-label="收起候选回复"
                        onClick={() => setAiCandidates([])}
                      >
                        <X className="size-3.5" />
                      </button>
                    </div>
                    <div className="flex flex-col gap-1">
                      {aiCandidates.map((candidate) => (
                        <button
                          key={candidate}
                          type="button"
                          className="rounded border bg-muted/40 px-2.5 py-1.5 text-left text-xs hover:bg-accent"
                          onClick={() => setDraft(candidate)}
                        >
                          {candidate}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleImagePick}
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!running || !chatName || sendMutation.isPending}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <ImagePlus className="size-3.5" />
                    发图片
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={
                      aiMutation.isPending || (!chatName && !draft.trim())
                    }
                    onClick={() => void handleAiSuggest()}
                  >
                    {aiMutation.isPending ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="size-3.5" />
                    )}
                    AI 候选
                  </Button>
                </div>

                <div className="flex items-end gap-2">
                  <Textarea
                    rows={2}
                    value={draft}
                    disabled={!chatName}
                    placeholder={
                      chatName
                        ? `发送给「${chatName}」（Ctrl/Cmd + Enter 发送）`
                        : "请先选择会话..."
                    }
                    className="min-h-0 flex-1 resize-none"
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={handleComposerKeyDown}
                  />
                  <Button
                    disabled={
                      !running ||
                      !chatName ||
                      !draft.trim() ||
                      sendMutation.isPending
                    }
                    onClick={() => void handleSendText()}
                  >
                    {sendMutation.isPending ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Send className="size-4" />
                    )}
                    发送
                  </Button>
                </div>
              </div>

              <div className="border-t bg-muted/30">
                <button
                  type="button"
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11px] font-medium text-muted-foreground hover:bg-muted/50"
                  onClick={() => setTraceOpen((prev) => !prev)}
                >
                  <CheckCircle2 className="size-3.5 text-primary" />
                  <span>API 调用实录（{traces.length}）</span>
                  {busy ? (
                    <Loader2 className="size-3 animate-spin text-primary" />
                  ) : null}
                  <span className="ml-auto">
                    {traceOpen ? (
                      <ChevronDown className="size-3.5" />
                    ) : (
                      <ChevronUp className="size-3.5" />
                    )}
                  </span>
                </button>
                {traceOpen ? (
                  <div className="max-h-28 overflow-y-auto border-t px-3 py-1.5 font-mono text-[11px]">
                    {traces.length === 0 ? (
                      <p className="text-muted-foreground">
                        执行搜索、切换会话、同步历史、发送消息或 AI
                        候选后，这里会实时记录对应 API 响应与耗时。
                      </p>
                    ) : (
                      <ul className="flex flex-col gap-1">
                        {traces.map((t) => (
                          <li
                            key={t.id}
                            className="flex flex-wrap items-center gap-1.5"
                          >
                            <span className="text-muted-foreground">
                              {t.at}
                            </span>
                            <Badge
                              variant={t.ok ? "secondary" : "destructive"}
                              className="text-[10px]"
                            >
                              {t.method} {t.endpoint}
                            </Badge>
                            <span className="text-muted-foreground">
                              {t.durationMs}ms
                            </span>
                            <span
                              className={
                                t.ok ? "text-foreground" : "text-destructive"
                              }
                            >
                              {t.summary}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : null}
              </div>
            </>
          ) : null}
        </section>
      </Card>

      <LinuxQqSettingsDialog
        instance={instance}
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
      />
      <LinuxQqLogsDialog
        name={instance.name}
        open={logsOpen}
        onOpenChange={setLogsOpen}
      />
    </div>
  )
}
