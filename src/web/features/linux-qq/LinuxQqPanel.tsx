import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Input } from "@freewind-ui/primitives/input"
import type {
  LinuxQqHistoryMessage,
  LinuxQqInstance,
} from "@shared/api-contract"
import { describeError } from "@shared/format"
import { buildHostFeatureHref } from "@shared/hosts"
import {
  QqChatShell,
  QqComposer,
  type QqEncodedImage,
  type QqMessage,
  QqMessageTimeline,
  type QqTarget,
  QqTargetPicker,
} from "@web/components/qq"
import { HostDisplay } from "@web/features/hosts/HostDisplay"
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  History,
  Loader2,
  Monitor,
  Play,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Terminal,
  X,
} from "lucide-react"
import { type ReactNode, useMemo, useRef, useState } from "react"
import { LinuxQqLogsDialog } from "./LinuxQqLogsDialog"
import { LinuxQqSettingsDialog } from "./LinuxQqSettingsDialog"
import {
  useLinuxQqAction,
  useLinuxQqContacts,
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

type ApiTraceEntry = {
  id: number
  at: string
  method: "GET" | "POST"
  endpoint: string
  ok: boolean
  durationMs: number
  summary: string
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

export type LinuxQqPanelProps = {
  layout: "split" | "column"
  instance: Pick<LinuxQqInstance, "name" | "displayName" | "state"> &
    Partial<LinuxQqInstance>
  hostId?: string
  hostLabel?: string
  focused?: boolean
  headerSlot?: ReactNode
  onOpenVnc?: () => void
  onRemove?: () => void
}

/**
 * 统一「Linux QQ」面板：
 * 同时服务独立网页版（`layout="split"`）与群聊编排多列（`layout="column"`），
 * 复用 `src/web/components/qq/` 公共聊天外壳与联系人下拉。
 */
export const LinuxQqPanel = ({
  layout,
  instance,
  hostId,
  hostLabel,
  focused = false,
  headerSlot,
  onOpenVnc,
  onRemove,
}: LinuxQqPanelProps) => {
  const isSplit = layout === "split"
  const running = instance.state === "running"
  const [selectedChat, setSelectedChat] = useState("")
  const [mobileShowChat, setMobileShowChat] = useState(false)
  const [remoteSearchMatches, setRemoteSearchMatches] = useState<string[]>([])
  const [inChatSearchOpen, setInChatSearchOpen] = useState(false)
  const [inChatQuery, setInChatQuery] = useState("")
  const [draft, setDraft] = useState("")
  const [pendingImage, setPendingImage] = useState<QqEncodedImage | null>(null)
  const [pendingSent, setPendingSent] = useState<PendingSentMessage[]>([])
  const [aiCandidates, setAiCandidates] = useState<string[]>([])
  const [traceOpen, setTraceOpen] = useState(false)
  const [showOfflineArchive, setShowOfflineArchive] = useState(false)
  const [traces, setTraces] = useState<ApiTraceEntry[]>([])
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [logsOpen, setLogsOpen] = useState(false)
  const traceIdRef = useRef(0)
  const pendingIdRef = useRef(0)

  const actionMutation = useLinuxQqAction()
  const sessionsQuery = useLinuxQqSessions(instance.name, running, hostId)
  const stage = sessionsQuery.data?.stage ?? null
  const online = running && stage === "main"
  const contactsQuery = useLinuxQqContacts(instance.name, online, hostId)
  const searchMutation = useSearchLinuxQqContacts(instance.name, hostId)
  const openMutation = useOpenLinuxQqChat(instance.name, hostId)
  const syncMutation = useSyncLinuxQqHistory(instance.name, hostId)
  const sendMutation = useSendLinuxQqMessage(instance.name, hostId)
  const aiMutation = useSuggestLinuxQqAiReply(instance.name)

  const appendTrace = (
    method: "GET" | "POST",
    endpoint: string,
    startedAt: number,
    ok: boolean,
    summary: string
  ) => {
    if (!isSplit) return
    traceIdRef.current += 1
    setTraces((prev) =>
      [
        {
          id: traceIdRef.current,
          at: formatClock(Date.now()),
          method,
          endpoint,
          ok,
          durationMs: Math.round(performance.now() - startedAt),
          summary,
        },
        ...prev,
      ].slice(0, 12)
    )
  }

  const sessionsData = sessionsQuery.data
  const selfName = sessionsData?.selfName ?? null
  const selfQq = sessionsData?.selfQq ?? null
  const selfAvatar = sessionsData?.selfAvatar ?? null
  const activeRemoteChat = sessionsData?.activeChat ?? null
  const isOfflineArchive = !running || stage === "login"
  const effectiveChat =
    selectedChat || activeRemoteChat || sessionsData?.sessions[0]?.name || ""

  const historyQuery = useLinuxQqHistory(
    instance.name,
    {
      ...(effectiveChat ? { chatName: effectiveChat } : {}),
      ...(inChatQuery.trim() ? { q: inChatQuery.trim() } : {}),
      limit: isSplit ? 120 : 60,
    },
    hostId
  )

  const chatName = effectiveChat || historyQuery.data?.chatName || ""
  const resolvedSelfName = selfName || historyQuery.data?.selfName || null
  const resolvedSelfQq = selfQq || historyQuery.data?.selfQq || null
  const syncStates = historyQuery.data?.chats ?? []
  const currentSyncState = syncStates.find((item) => item.chatName === chatName)
  const hasHistory = syncStates.length > 0

  const peerQqMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const [label, qq] of Object.entries(
      historyQuery.data?.peerQqs ?? {}
    )) {
      if (qq) map.set(label, qq)
    }
    if (sessionsData?.activeChat && sessionsData.activeChatQq) {
      map.set(sessionsData.activeChat, sessionsData.activeChatQq)
    }
    for (const session of sessionsData?.sessions ?? []) {
      if (session.qq) map.set(session.name, session.qq)
    }
    for (const friend of contactsQuery.data?.friends ?? []) {
      if (friend.qq) map.set(friend.name, friend.qq)
    }
    for (const group of contactsQuery.data?.groups ?? []) {
      if (group.qq) map.set(group.name, group.qq)
    }
    return map
  }, [
    contactsQuery.data?.friends,
    contactsQuery.data?.groups,
    historyQuery.data?.peerQqs,
    sessionsData?.activeChat,
    sessionsData?.activeChatQq,
    sessionsData?.sessions,
  ])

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
    for (const friend of contactsQuery.data?.friends ?? []) {
      if (friend.avatar) map.set(friend.name, friend.avatar)
    }
    for (const group of contactsQuery.data?.groups ?? []) {
      if (group.avatar) map.set(group.name, group.avatar)
    }
    return map
  }, [
    contactsQuery.data?.friends,
    contactsQuery.data?.groups,
    historyQuery.data?.avatars,
    selfAvatar,
    selfName,
    sessionsData?.sessions,
  ])

  const dropdownOptions = useMemo<QqTarget[]>(() => {
    const list: QqTarget[] = []
    const seen = new Set<string>()
    const add = (item: QqTarget) => {
      if (seen.has(item.key)) return
      seen.add(item.key)
      list.push(item)
    }
    for (const friend of contactsQuery.data?.friends ?? []) {
      const isSelf = Boolean(selfName && friend.name === selfName)
      add({
        key: friend.name,
        kind: "private",
        name: friend.name,
        idLabel: friend.qq ?? peerQqMap.get(friend.name) ?? null,
        meta:
          [friend.category, friend.status].filter(Boolean).join(" · ") || null,
        avatarUrl: friend.avatar ?? avatarMap.get(friend.name) ?? null,
        isSelf,
        badge: isSelf ? "本人" : null,
        badgeVariant: isSelf ? "info" : "outline",
      })
    }
    for (const group of contactsQuery.data?.groups ?? []) {
      add({
        key: group.name,
        kind: "group",
        name: group.name,
        idLabel: group.qq ?? peerQqMap.get(group.name) ?? null,
        meta: group.category || null,
        avatarUrl: group.avatar ?? avatarMap.get(group.name) ?? null,
      })
    }
    for (const session of sessionsData?.sessions ?? []) {
      add({
        key: session.name,
        kind: "unknown",
        name: session.name,
        idLabel: session.qq ?? peerQqMap.get(session.name) ?? null,
        meta: "最近会话",
        avatarUrl: session.avatar ?? avatarMap.get(session.name) ?? null,
        preview: session.preview || null,
        lastTime: session.lastTime || null,
        live: true,
      })
    }
    for (const name of remoteSearchMatches) {
      add({
        key: name,
        kind: "unknown",
        name,
        idLabel: peerQqMap.get(name) ?? null,
        meta: "搜索结果",
        avatarUrl: avatarMap.get(name) ?? null,
      })
    }
    return list
  }, [
    avatarMap,
    contactsQuery.data?.friends,
    contactsQuery.data?.groups,
    peerQqMap,
    remoteSearchMatches,
    selfName,
    sessionsData?.sessions,
  ])

  const conversationList = useMemo<QqTarget[]>(() => {
    const items: QqTarget[] = []
    const seen = new Set<string>()
    for (const session of sessionsData?.sessions ?? []) {
      seen.add(session.name)
      items.push({
        key: session.name,
        kind: "unknown",
        name: session.name,
        idLabel: session.qq ?? peerQqMap.get(session.name) ?? null,
        avatarUrl: session.avatar ?? avatarMap.get(session.name) ?? null,
        lastTime: session.lastTime || null,
        preview: session.preview || null,
        live: true,
      })
    }
    for (const chat of syncStates) {
      if (seen.has(chat.chatName)) continue
      seen.add(chat.chatName)
      items.push({
        key: chat.chatName,
        kind: "unknown",
        name: chat.chatName,
        idLabel: peerQqMap.get(chat.chatName) ?? null,
        avatarUrl: avatarMap.get(chat.chatName) ?? null,
        preview: `已存 ${chat.totalCount} 条`,
        badge: "归档",
        badgeVariant: "outline",
        live: false,
      })
    }
    return items
  }, [avatarMap, peerQqMap, sessionsData?.sessions, syncStates])

  const timelineMessages = useMemo<QqMessage[]>(() => {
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
    const combined: Array<LinuxQqHistoryMessage & { pendingSync?: boolean }> =
      pending.length > 0 ? [...archived, ...pending] : archived
    return combined.map((msg) => {
      const isSelf = Boolean(
        resolvedSelfName && msg.sender === resolvedSelfName
      )
      return {
        id: String(msg.id),
        senderName: msg.sender,
        senderAvatar: isSelf
          ? (selfAvatar ?? avatarMap.get(msg.sender) ?? null)
          : (avatarMap.get(msg.sender) ?? avatarMap.get(chatName) ?? null),
        isSelf,
        text: msg.content,
        dateLabel: msg.msgDate || null,
        timeLabel: msg.msgTime || null,
        pending: Boolean(msg.pendingSync),
      }
    })
  }, [
    avatarMap,
    chatName,
    historyQuery.data?.items,
    inChatQuery,
    instance.name,
    pendingSent,
    resolvedSelfName,
    selfAvatar,
  ])

  const activeTarget = useMemo<QqTarget | null>(() => {
    if (!chatName) return null
    const fromOptions = dropdownOptions.find((item) => item.key === chatName)
    if (fromOptions) return fromOptions
    return {
      key: chatName,
      kind: "unknown",
      name: chatName,
      idLabel: peerQqMap.get(chatName) ?? null,
      avatarUrl: avatarMap.get(chatName) ?? null,
      badge: isOfflineArchive ? "离线存档" : null,
    }
  }, [avatarMap, chatName, dropdownOptions, isOfflineArchive, peerQqMap])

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

  const handleRefreshContacts = async () => {
    const started = performance.now()
    const res = await contactsQuery.refetch()
    if (res.data) {
      appendTrace(
        "GET",
        "/contacts",
        started,
        true,
        `${res.data.friends.length} 好友 / ${res.data.groups.length} 群`
      )
    } else if (res.error) {
      appendTrace("GET", "/contacts", started, false, describeError(res.error))
    }
  }

  const handleRemoteSearch = async (query: string) => {
    const trimmed = query.trim()
    if (!trimmed) return
    const started = performance.now()
    try {
      const res = await searchMutation.mutateAsync({ query: trimmed })
      setRemoteSearchMatches((prev) => {
        const merged = new Set([...res.candidates, ...prev])
        return Array.from(merged)
      })
      appendTrace(
        "POST",
        "/search",
        started,
        true,
        `"${trimmed}" -> ${res.candidates.length} 个候选`
      )
    } catch (error) {
      appendTrace("POST", "/search", started, false, describeError(error))
    }
  }

  const handleSelectTarget = async (target: QqTarget | null) => {
    if (!target) {
      setSelectedChat("")
      return
    }
    const trimmed = target.name.trim()
    if (!trimmed) return
    setSelectedChat(trimmed)
    setMobileShowChat(true)
    setAiCandidates([])
    if (!running || isOfflineArchive || target.live === false) return

    const started = performance.now()
    try {
      const res = await openMutation.mutateAsync({ query: trimmed })
      const resolved = res.activeChat || res.target || trimmed
      if (res.opened) {
        setSelectedChat(resolved)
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

  const handleSend = async () => {
    if (!chatName) return
    const text = draft
    if (pendingImage) {
      const started = performance.now()
      try {
        const res = await sendMutation.mutateAsync({
          kind: "image",
          target: chatName,
          imageBase64: pendingImage.previewUrl,
          autoOpen: true,
        })
        setPendingImage(null)
        appendTrace(
          "POST",
          "/send",
          started,
          true,
          `image ->「${res.activeChat}」`
        )
      } catch (error) {
        appendTrace("POST", "/send", started, false, describeError(error))
        return
      }
    }

    if (!text.trim()) return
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
      void handleSync("incremental", res.activeChat, 0)
    } catch (error) {
      appendTrace("POST", "/send", started, false, describeError(error))
    }
  }

  const handleAiSuggest = async () => {
    const context = timelineMessages
      .slice(-20)
      .map(
        (m) =>
          `[${m.dateLabel ?? ""} ${m.timeLabel ?? ""}] ${m.senderName}: ${m.text}`
      )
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

  const title = selfName || instance.displayName || instance.name
  const statusLabel = !running
    ? "已停止"
    : sessionsQuery.isPending
      ? "检测中"
      : stage === "main"
        ? "在线"
        : stage === "login"
          ? "未登录"
          : "状态未知"
  const statusVariant = online
    ? "default"
    : running && stage === "unknown"
      ? "outline"
      : "outline"
  const pageHref = buildHostFeatureHref("linux-qq", hostId)
  const busy =
    openMutation.isPending ||
    syncMutation.isPending ||
    sendMutation.isPending ||
    searchMutation.isPending
  const subtitle = [
    instance.name,
    instance.memoryUsage ? instance.memoryUsage.split("/")[0]?.trim() : null,
  ]
    .filter(Boolean)
    .join(" · ")
  const syncTitle = currentSyncState
    ? `上次同步 ${formatSyncTime(currentSyncState.lastSyncAt)}（共 ${currentSyncState.totalCount} 条${currentSyncState.reachedEnd ? "，已达最早记录" : ""}）`
    : undefined

  const offlineState =
    running && sessionsQuery.isPending && !showOfflineArchive ? (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        正在检查登录状态...
      </div>
    ) : sessionsQuery.error && !isSplit ? (
      <p className="text-xs text-destructive">
        {describeError(sessionsQuery.error)}
      </p>
    ) : isOfflineArchive && !showOfflineArchive ? (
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
            isSplit ? (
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
              <Button
                size="sm"
                variant="outline"
                nativeButton={false}
                render={<a href={pageHref} />}
              >
                打开 Linux QQ
              </Button>
            )
          ) : (
            <>
              {onOpenVnc ? (
                <Button size="sm" onClick={onOpenVnc}>
                  打开容器画面登录
                </Button>
              ) : (
                <Button
                  size="sm"
                  nativeButton={false}
                  render={<a href={pageHref} />}
                >
                  去登录
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                disabled={sessionsQuery.isFetching}
                onClick={() => void handleRefreshSessions()}
              >
                <RefreshCw
                  className={sessionsQuery.isFetching ? "animate-spin" : ""}
                />
                刷新状态
              </Button>
            </>
          )}
          {isSplit && hasHistory ? (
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
    ) : null

  const headerActions = (
    <>
      {!isSplit ? (
        <Button
          size="icon-sm"
          variant="ghost"
          nativeButton={false}
          aria-label={`打开 ${hostLabel ?? ""} ${instance.name}`.trim()}
          title="跳转到 Linux QQ 页面"
          render={<a href={pageHref} />}
        >
          <ExternalLink />
        </Button>
      ) : null}
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label={
          isSplit
            ? "刷新会话"
            : `刷新 ${hostLabel ?? ""} ${instance.name}`.trim()
        }
        disabled={!running || sessionsQuery.isFetching}
        onClick={() => {
          void handleRefreshSessions()
          void historyQuery.refetch()
        }}
      >
        <RefreshCw className={sessionsQuery.isFetching ? "animate-spin" : ""} />
      </Button>
      {isSplit ? (
        <>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="容器日志"
            onClick={() => setLogsOpen(true)}
          >
            <Terminal />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="实例设置"
            onClick={() => setSettingsOpen(true)}
          >
            <Settings />
          </Button>
        </>
      ) : null}
      {onRemove ? (
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={`移除 ${hostLabel ?? ""} ${instance.name}`.trim()}
          title="移除此分栏"
          onClick={onRemove}
        >
          <X />
        </Button>
      ) : null}
    </>
  )

  const pickerNode = (
    <QqTargetPicker
      mode={isSplit ? "list" : "combobox"}
      ariaLabel={`${instance.name} 选择联系人或群`}
      options={dropdownOptions}
      listItems={conversationList}
      selectedKey={chatName || null}
      onSelect={(target) => void handleSelectTarget(target)}
      disabled={!online}
      loading={contactsQuery.isPending && online}
      onRefresh={online ? () => void handleRefreshContacts() : undefined}
      refreshing={contactsQuery.isFetching}
      onRemoteSearch={online ? handleRemoteSearch : undefined}
      remoteSearching={searchMutation.isPending}
      hidePicker={isOfflineArchive}
      listEmptyText={
        sessionsQuery.error
          ? describeError(sessionsQuery.error)
          : "暂无会话，可从上方下拉选择联系人或群"
      }
      belowPickerSlot={
        contactsQuery.error && online ? (
          <p className="text-[11px] text-destructive">
            {describeError(contactsQuery.error)}
          </p>
        ) : null
      }
    />
  )

  const alertsNode =
    isSplit && isOfflineArchive && showOfflineArchive ? (
      <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-subtle/30 px-3 py-2 text-xs">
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
          ) : onOpenVnc ? (
            <Button size="sm" onClick={onOpenVnc}>
              去登录
            </Button>
          ) : null}
        </div>
      </div>
    ) : null

  const chatHeaderActions = activeTarget ? (
    <>
      {isSplit && inChatSearchOpen ? (
        <div className="flex items-center gap-1">
          <Input
            value={inChatQuery}
            placeholder="搜聊天记录…"
            className="h-7 w-36 text-xs"
            onChange={(e) => setInChatQuery(e.target.value)}
          />
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="关闭聊天记录搜索"
            onClick={() => {
              setInChatQuery("")
              setInChatSearchOpen(false)
            }}
          >
            <X />
          </Button>
        </div>
      ) : isSplit ? (
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="搜索聊天记录"
          onClick={() => setInChatSearchOpen(true)}
        >
          <Search />
        </Button>
      ) : null}
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label="增量同步消息"
        title="增量同步当前会话"
        disabled={!online || syncMutation.isPending}
        onClick={() =>
          void handleSync("incremental", chatName, isSplit ? 5 : 5)
        }
      >
        <RefreshCw className={syncMutation.isPending ? "animate-spin" : ""} />
      </Button>
      {isSplit && online ? (
        <Button
          size="sm"
          variant="outline"
          disabled={syncMutation.isPending}
          onClick={() => void handleSync("backfill", chatName, 60)}
        >
          <History className="size-3.5" />
          全量同步
        </Button>
      ) : null}
    </>
  ) : null

  const composerNode =
    !isOfflineArchive && activeTarget ? (
      <QqComposer
        idPrefix={`linux-qq-composer-${hostId ?? "local"}-${instance.name}-${activeTarget.key}`}
        value={draft}
        onChange={setDraft}
        disabled={!online}
        sending={sendMutation.isPending}
        placeholder={`发给「${activeTarget.name}」（Ctrl/Cmd + Enter 发送）`}
        image={pendingImage}
        onImageChange={isSplit ? setPendingImage : undefined}
        enableImageUrl={false}
        onSend={handleSend}
        sendContext={{
          senderName: resolvedSelfName || title,
          senderAvatar: selfAvatar,
          senderFallbackIcon: <Monitor className="size-2.5" />,
          targetLabel:
            activeTarget.kind === "group"
              ? `群 · ${activeTarget.name}`
              : activeTarget.kind === "private"
                ? `好友 · ${activeTarget.name}`
                : activeTarget.name,
        }}
        topSlot={
          isSplit && aiCandidates.length > 0 ? (
            <div className="flex flex-col gap-1 border-b pb-1.5">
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
                    className="rounded border bg-subtle/40 px-2 py-1 text-left text-xs hover:bg-accent"
                    onClick={() => setDraft(candidate)}
                  >
                    {candidate}
                  </button>
                ))}
              </div>
            </div>
          ) : null
        }
        extraActions={
          isSplit ? (
            <Button
              size="sm"
              variant="outline"
              disabled={aiMutation.isPending || (!chatName && !draft.trim())}
              onClick={() => void handleAiSuggest()}
            >
              {aiMutation.isPending ? (
                <Loader2 className="animate-spin" />
              ) : (
                <Sparkles />
              )}
              AI 候选
            </Button>
          ) : null
        }
      />
    ) : null

  const footerSlot =
    isSplit && !isOfflineArchive ? (
      <div className="border-t bg-subtle/30">
        <button
          type="button"
          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11px] font-medium text-muted-foreground hover:bg-subtle/50"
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
                执行拉取联系人、搜索、切换会话、同步历史或发送消息后，这里会实时记录
                API 耗时。
              </p>
            ) : (
              <ul className="flex flex-col gap-1">
                {traces.map((t) => (
                  <li
                    key={t.id}
                    className="flex flex-wrap items-center gap-1.5"
                  >
                    <span className="text-muted-foreground">{t.at}</span>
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
                      className={t.ok ? "text-foreground" : "text-destructive"}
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
    ) : null

  return (
    <>
      <QqChatShell
        layout={layout}
        focused={focused}
        identity={{
          title,
          idLabel: resolvedSelfQq,
          subtitle,
          avatarUrl: selfAvatar,
          avatarFallbackIcon: <Monitor className="size-4" />,
          statusLabel,
          statusVariant,
          hostLabel: hostLabel ?? null,
          hostNode: hostLabel ? (
            <HostDisplay
              hostId={hostId}
              name={hostLabel}
              iconClassName="size-3 shrink-0"
            />
          ) : undefined,
        }}
        headerBadgesSlot={headerSlot}
        headerActions={headerActions}
        offlineState={offlineState}
        alerts={alertsNode}
        sidebar={isSplit ? pickerNode : undefined}
        columnPicker={!isSplit ? pickerNode : undefined}
        mobileShowChat={mobileShowChat}
        chatHeader={
          activeTarget
            ? {
                target: activeTarget,
                subtitle:
                  syncTitle ?? (isOfflineArchive ? "离线只读存档" : undefined),
                actions: chatHeaderActions,
                onBack: isSplit ? () => setMobileShowChat(false) : undefined,
              }
            : null
        }
        emptyChatState={
          isSplit
            ? "从左侧下拉选择联系人/群，或点击最近会话开始聊天"
            : "点击上方下拉选择一个联系人或群"
        }
        timeline={
          <QqMessageTimeline
            messages={timelineMessages}
            loading={historyQuery.isPending}
            error={
              historyQuery.error ? describeError(historyQuery.error) : null
            }
            emptyText="暂无消息，可点右上角「同步」抓取"
            scrollKey={chatName}
            textSize={isSplit ? "sm" : "xs"}
          />
        }
        composer={composerNode}
        footerSlot={footerSlot}
        className={isSplit ? "md:h-[calc(100dvh-160px)]" : undefined}
      />

      {isSplit && instance.image ? (
        <LinuxQqSettingsDialog
          instance={instance as LinuxQqInstance}
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
        />
      ) : null}
      {isSplit ? (
        <LinuxQqLogsDialog
          name={instance.name}
          open={logsOpen}
          onOpenChange={setLogsOpen}
        />
      ) : null}
    </>
  )
}
