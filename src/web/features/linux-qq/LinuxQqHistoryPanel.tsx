import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { Input } from "@freewind-ui/primitives/input"
import { describeError } from "@shared/format"
import {
  History,
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
  Sparkles,
} from "lucide-react"
import { useState } from "react"
import {
  useLinuxQqHistory,
  useLinuxQqSessions,
  useOpenLinuxQqChat,
  useSyncLinuxQqHistory,
} from "./queries"

const formatSyncTime = (ts: number): string =>
  new Date(ts).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  })

export const LinuxQqHistoryPanel = ({
  name,
  running,
  onUseAiContext,
}: {
  name: string
  running: boolean
  onUseAiContext: (context: string) => void
}) => {
  const [searchTarget, setSearchTarget] = useState("")
  const [selectedChat, setSelectedChat] = useState("")
  const [historyFilter, setHistoryFilter] = useState("")

  const sessionsQuery = useLinuxQqSessions(name, running)
  const openChatMutation = useOpenLinuxQqChat(name)
  const syncMutation = useSyncLinuxQqHistory(name)

  const activeChat = selectedChat || sessionsQuery.data?.activeChat || undefined
  const historyQuery = useLinuxQqHistory(name, {
    ...(activeChat ? { chatName: activeChat } : {}),
    ...(historyFilter.trim() ? { q: historyFilter.trim() } : {}),
    limit: 60,
  })

  const effectiveChat = activeChat || historyQuery.data?.chatName || ""
  const syncState = historyQuery.data?.chats.find(
    (c) => c.chatName === effectiveChat
  )
  const items = historyQuery.data?.items ?? []

  const handleOpen = async (query: string) => {
    const trimmed = query.trim()
    if (!trimmed) return
    const res = await openChatMutation.mutateAsync({ query: trimmed })
    if (res.opened) {
      setSelectedChat(res.activeChat || trimmed)
    }
  }

  const handleSync = async (mode: "backfill" | "incremental") => {
    const res = await syncMutation.mutateAsync({
      mode,
      ...(effectiveChat ? { chatName: effectiveChat } : {}),
      maxScrolls: mode === "backfill" ? 60 : 5,
    })
    setSelectedChat(res.chatName)
  }

  const handleFillAiContext = () => {
    const latest = [...items]
      .slice(0, 20)
      .reverse()
      .map((m) => `[${m.msgDate} ${m.msgTime}] ${m.sender}: ${m.content}`)
      .join("\n")
    if (latest) onUseAiContext(latest)
  }

  return (
    <div className="flex flex-col gap-2.5 rounded-md border p-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium">
          <History className="size-3.5" />
          <span>AT-SPI 会话与消息归档</span>
        </div>
        {sessionsQuery.data ? (
          <Badge variant="outline">
            {sessionsQuery.data.stage === "main"
              ? `当前：${sessionsQuery.data.activeChat || "未打开会话"}`
              : sessionsQuery.data.stage === "login"
                ? "登录页"
                : "未识别"}
          </Badge>
        ) : null}
        {syncState ? (
          <span className="text-xs text-muted-foreground">
            已归档 {syncState.totalCount} 条 · 上次同步{" "}
            {formatSyncTime(syncState.lastSyncAt)}
            {syncState.reachedEnd ? "（已达最早记录）" : ""}
          </span>
        ) : null}
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto"
          disabled={!running || sessionsQuery.isFetching}
          onClick={() => void sessionsQuery.refetch()}
        >
          <RefreshCw
            className={
              sessionsQuery.isFetching ? "size-3.5 animate-spin" : "size-3.5"
            }
          />
          读取会话
        </Button>
      </div>

      {/* 快速搜索/切换联系人或群 */}
      <div className="flex flex-wrap items-center gap-1.5">
        <Input
          value={searchTarget}
          placeholder="输入联系人或群名称，通过 AT-SPI 打开..."
          className="min-w-[180px] flex-1"
          onChange={(e) => setSearchTarget(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void handleOpen(searchTarget)
          }}
        />
        <Button
          size="sm"
          variant="outline"
          disabled={
            !running || !searchTarget.trim() || openChatMutation.isPending
          }
          onClick={() => void handleOpen(searchTarget)}
        >
          {openChatMutation.isPending ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Search className="size-3.5" />
          )}
          打开会话
        </Button>
      </div>

      {/* 最近会话标签 */}
      {sessionsQuery.data && sessionsQuery.data.sessions.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {sessionsQuery.data.sessions.map((session) => (
            <button
              key={session.name}
              type="button"
              className={
                session.name === effectiveChat
                  ? "inline-flex items-center gap-1 rounded border border-primary bg-primary/10 px-2 py-0.5 text-xs font-medium"
                  : "inline-flex items-center gap-1 rounded border bg-background px-2 py-0.5 text-xs hover:bg-accent"
              }
              onClick={() => {
                setSelectedChat(session.name)
                if (running) void handleOpen(session.name)
              }}
            >
              <MessageSquare className="size-3" />
              <span>{session.name}</span>
              {session.lastTime ? (
                <span className="text-muted-foreground">
                  {session.lastTime}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      ) : sessionsQuery.error ? (
        <p className="text-xs text-destructive">
          {describeError(sessionsQuery.error)}
        </p>
      ) : null}

      {/* 同步动作按钮 */}
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          size="sm"
          disabled={!running || syncMutation.isPending}
          onClick={() => void handleSync("incremental")}
        >
          {syncMutation.isPending &&
          syncMutation.variables?.mode === "incremental" ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <RefreshCw className="size-3.5" />
          )}
          增量同步新消息
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!running || syncMutation.isPending}
          onClick={() => void handleSync("backfill")}
        >
          {syncMutation.isPending &&
          syncMutation.variables?.mode === "backfill" ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <History className="size-3.5" />
          )}
          滚动同步全部历史
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="ml-auto"
          disabled={items.length === 0}
          onClick={handleFillAiContext}
        >
          <Sparkles className="size-3.5" />
          填入 AI 上下文
        </Button>
      </div>

      {/* 已归档历史检索与展示 */}
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <Input
            value={historyFilter}
            placeholder="检索本地 SQLite 归档消息（内容或发送人）..."
            className="min-w-[180px] flex-1"
            onChange={(e) => setHistoryFilter(e.target.value)}
          />
          {historyQuery.data && historyQuery.data.chats.length > 1 ? (
            <div className="flex flex-wrap gap-1">
              {historyQuery.data.chats.map((chat) => (
                <Button
                  key={chat.chatName}
                  size="sm"
                  variant={
                    chat.chatName === effectiveChat ? "secondary" : "ghost"
                  }
                  onClick={() => setSelectedChat(chat.chatName)}
                >
                  {chat.chatName} ({chat.totalCount})
                </Button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="max-h-56 overflow-y-auto rounded border bg-muted/30 p-2">
          {historyQuery.isPending ? (
            <p className="text-xs text-muted-foreground">读取归档记录中...</p>
          ) : historyQuery.error ? (
            <p className="text-xs text-destructive">
              {describeError(historyQuery.error)}
            </p>
          ) : items.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              暂无归档消息。登录并打开会话后点击「滚动同步全部历史」即可抓取入库。
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5 text-xs">
              {items.map((msg) => (
                <li
                  key={msg.id}
                  className="flex flex-col gap-0.5 rounded border bg-background px-2 py-1"
                >
                  <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
                    <span className="font-medium text-foreground">
                      {msg.sender}
                    </span>
                    <span className="font-mono">
                      {msg.msgDate} {msg.msgTime}
                    </span>
                  </div>
                  <p className="break-words whitespace-pre-wrap">
                    {msg.content}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}
