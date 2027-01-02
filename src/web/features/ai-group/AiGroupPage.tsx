import { PageHeader } from "@freewind-ui/components/page-header"
import { Alert, AlertDescription } from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@freewind-ui/primitives/empty"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Textarea } from "@freewind-ui/primitives/textarea"
import type {
  AiGroupMeme,
  AiGroupMessage,
  AiGroupPersonaState,
} from "@shared/api-contract"
import { useHistoryOverlay } from "@web/hooks/use-history-overlay"
import { cn } from "cn"
import {
  AlertCircle,
  ImagePlus,
  Send,
  Settings,
  Sparkles,
  Users,
  X,
} from "lucide-react"
import { type KeyboardEvent, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { QUICK_INLINE_FACES } from "./inline-faces"
import { MemePickerDialog } from "./MemePickerDialog"
import { MessageBubble, ShibaFaceIcon } from "./MessageBubble"
import { PersonaInspectorDialog } from "./PersonaInspectorDialog"
import {
  useAiGroupOverviewQuery,
  useDeleteAiGroupMessage,
  useSendAiGroupMessage,
  useSetAiGroupMessageReaction,
  useTriggerAiGroupRound,
} from "./queries"
import { SettingsDialog } from "./SettingsDialog"

const statusDotClass = (status: AiGroupPersonaState["activityStatus"]) => {
  if (status === "online") return "bg-emerald-500"
  if (status === "idle") return "bg-amber-500"
  if (status === "sleeping") return "bg-slate-400"
  return "bg-rose-400/60"
}

const PersonaList = ({
  personas,
  onSelect,
  onMention,
}: {
  personas: AiGroupPersonaState[]
  onSelect: (p: AiGroupPersonaState) => void
  onMention: (p: AiGroupPersonaState) => void
}) => (
  <div className="space-y-1">
    {personas.map((persona) => (
      <div
        key={persona.id}
        className={cn(
          "flex items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-subtle/70",
          !persona.enabled && "opacity-50"
        )}
      >
        <button
          type="button"
          onClick={() => onSelect(persona)}
          className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
          style={{ backgroundColor: persona.avatarColor }}
          title="查看状态与知识"
        >
          {persona.shortName}
          <span
            className={cn(
              "absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full border-2 border-background",
              statusDotClass(persona.activityStatus)
            )}
          />
        </button>
        <button
          type="button"
          onClick={() => onSelect(persona)}
          className="min-w-0 flex-1 text-left"
        >
          <div className="flex items-center gap-1">
            <span className="truncate text-xs font-medium">{persona.name}</span>
            <span className="shrink-0 text-[10px] text-muted-foreground">
              {persona.mood}
            </span>
          </div>
          <div className="truncate text-[11px] text-muted-foreground">
            {persona.activityLabel} · 熟{persona.familiarity} · 今日
            {persona.todayCount}/{persona.dailyCap}
          </div>
        </button>
        <Button
          size="sm"
          variant="ghost"
          className="h-6 px-1.5 text-[11px]"
          onClick={() => onMention(persona)}
          title={`@${persona.name}`}
        >
          @
        </Button>
      </div>
    ))}
  </div>
)

export const AiGroupPage = ({
  onOpenPersonas,
}: {
  onOpenPersonas?: () => void
}) => {
  const overviewQuery = useAiGroupOverviewQuery()
  const sendMutation = useSendAiGroupMessage()
  const triggerMutation = useTriggerAiGroupRound()
  const deleteMessageMutation = useDeleteAiGroupMessage()
  const reactionMutation = useSetAiGroupMessageReaction()

  const [text, setText] = useState("")
  const [replyTo, setReplyTo] = useState<AiGroupMessage | null>(null)
  const [pendingMeme, setPendingMeme] = useState<AiGroupMeme | null>(null)
  const [mentionedIds, setMentionedIds] = useState<string[]>([])
  const [coachTarget, setCoachTarget] = useState<AiGroupMessage | null>(null)
  const [coachText, setCoachText] = useState("")
  const [memeOpen, setMemeOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [rosterOpen, setRosterOpen] = useState(false)
  const [inspectPersonaId, setInspectPersonaId] = useState<string | null>(null)

  const bottomRef = useRef<HTMLDivElement | null>(null)
  const scrollContainerRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const didInitialScrollRef = useRef(false)
  const lastChatIdRef = useRef(0)

  useHistoryOverlay(memeOpen, () => setMemeOpen(false))
  useHistoryOverlay(settingsOpen, () => setSettingsOpen(false))
  useHistoryOverlay(rosterOpen, () => setRosterOpen(false))
  useHistoryOverlay(Boolean(inspectPersonaId), () => setInspectPersonaId(null))

  const data = overviewQuery.data
  const messages = data?.messages ?? []
  const visibleMessages = messages.filter((m) => m.senderType !== "coach")
  const coachNotesByTargetId = new Map<number, AiGroupMessage[]>()
  for (const m of messages) {
    if (m.senderType === "coach" && m.replyToId != null) {
      const list = coachNotesByTargetId.get(m.replyToId)
      if (list) list.push(m)
      else coachNotesByTargetId.set(m.replyToId, [m])
    }
  }
  const personas = data?.personas ?? []
  const memes = data?.memes ?? []
  const personaById = new Map(personas.map((p) => [p.id, p]))
  const messageById = new Map(visibleMessages.map((m) => [m.id, m]))
  const inspectPersona = inspectPersonaId
    ? (personaById.get(inspectPersonaId) ?? null)
    : null

  useEffect(() => {
    const lastChat = [...messages]
      .reverse()
      .find((m) => m.senderType !== "coach")
    const lastChatId = lastChat?.id ?? 0
    if (!didInitialScrollRef.current && messages.length > 0) {
      didInitialScrollRef.current = true
      lastChatIdRef.current = lastChatId
      bottomRef.current?.scrollIntoView({ behavior: "auto", block: "end" })
      return
    }
    if (lastChat && lastChatId > lastChatIdRef.current) {
      lastChatIdRef.current = lastChatId
      const container = scrollContainerRef.current
      const nearBottom = container
        ? container.scrollHeight -
            container.scrollTop -
            container.clientHeight <
          180
        : true
      // 场外点评绝不滚动；普通新消息只在用户本人刚发或本来就在底部时滚动，避免打断翻看历史。
      if (lastChat.senderType === "user" || nearBottom) {
        bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" })
      }
    }
  }, [messages])

  const onlineCount = personas.filter(
    (p) => p.activityStatus === "online"
  ).length

  const handleMention = (persona: AiGroupPersonaState) => {
    const token = `@${persona.name} `
    setText((prev) => (prev.includes(`@${persona.name}`) ? prev : prev + token))
    setMentionedIds((prev) =>
      prev.includes(persona.id) ? prev : [...prev, persona.id]
    )
    inputRef.current?.focus()
  }

  const handleSend = () => {
    const trimmed = text.trim()
    if (!trimmed && !pendingMeme) return
    sendMutation.mutate(
      {
        text: trimmed,
        replyToId: replyTo?.id ?? null,
        memeId: pendingMeme?.id ?? null,
        mentionPersonaIds: mentionedIds,
      },
      {
        onSuccess: () => {
          setText("")
          setReplyTo(null)
          setPendingMeme(null)
          setMentionedIds([])
        },
        onError: (err) =>
          toast.error(err instanceof Error ? err.message : "发送失败"),
      }
    )
  }

  const handleSubmitCoachNote = () => {
    const trimmed = coachText.trim()
    if (!coachTarget || !trimmed) return
    sendMutation.mutate(
      {
        text: trimmed,
        replyToId: coachTarget.id,
        isCoachNote: true,
      },
      {
        onSuccess: () => {
          setCoachTarget(null)
          setCoachText("")
          toast.success("点评已挂到该条消息旁（AI 看不到）")
        },
        onError: (err) =>
          toast.error(err instanceof Error ? err.message : "提交点评失败"),
      }
    )
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault()
      handleSend()
    }
  }

  const handleTrigger = () => {
    triggerMutation.mutate(
      {},
      {
        onSuccess: (res) => toast.success(res.message),
        onError: (err) =>
          toast.error(err instanceof Error ? err.message : "触发失败"),
      }
    )
  }

  if (overviewQuery.isLoading) {
    return (
      <div className="space-y-4 p-4">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-96 w-full" />
      </div>
    )
  }

  if (overviewQuery.isError || !data) {
    return (
      <div className="p-4">
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>
            读取 AI 群聊失败：
            {overviewQuery.error instanceof Error
              ? overviewQuery.error.message
              : "未知错误"}
          </AlertDescription>
        </Alert>
      </div>
    )
  }

  return (
    <div className="flex h-[calc(100dvh-4.5rem)] flex-col gap-2">
      <PageHeader
        title="AI 群聊"
        description={`${onlineCount}/${personas.length} 人活跃（${data.serverHour}:00）· 今日 ${data.todayAiCount}/${data.settings.dailyGroupCap} 条${
          data.humanActive && data.settings.groupMode === "warmup"
            ? " · 真人热聊中已退居二线"
            : ""
        }${data.resolvedModel ? ` · ${data.resolvedModel.modelId}` : ""}`}
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              variant="outline"
              disabled={triggerMutation.isPending || data.isGenerating}
              onClick={handleTrigger}
            >
              <Sparkles className="mr-1 h-3.5 w-3.5" />
              {data.isGenerating ? "酝酿中…" : "来一轮"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setMemeOpen(true)}
            >
              <ImagePlus className="mr-1 h-3.5 w-3.5" />
              梗图 ({memes.length})
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="md:hidden"
              onClick={() => setRosterOpen(true)}
            >
              <Users className="mr-1 h-3.5 w-3.5" />
              群友
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label="群聊设置"
              onClick={() => setSettingsOpen(true)}
            >
              <Settings className="h-4 w-4" />
            </Button>
          </div>
        }
      />

      {data.lastError ? (
        <Alert variant="destructive" className="mx-1 py-2">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription className="text-xs">
            {data.lastError}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="flex min-h-0 flex-1 gap-3 overflow-hidden">
        {/* 桌面端左侧常驻群友状态栏 */}
        <aside className="hidden w-64 shrink-0 flex-col overflow-hidden rounded-lg border bg-surface md:flex">
          <div className="flex items-center justify-between border-b px-3 py-2">
            <span className="text-xs font-semibold">
              群友（{personas.length}）
            </span>
            <Badge variant="secondary" className="text-[10px]">
              {data.settings.useScheduleGate ? "按作息" : "全员在线"}
            </Badge>
          </div>
          <div className="flex-1 overflow-y-auto p-2">
            <PersonaList
              personas={personas}
              onSelect={(p) => setInspectPersonaId(p.id)}
              onMention={handleMention}
            />
          </div>
          {data.lastSkipNote ? (
            <div className="border-t px-3 py-2 text-[11px] text-muted-foreground">
              {data.lastSkipNote}
            </div>
          ) : null}
        </aside>

        {/* 主聊天区 */}
        <section className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg border bg-surface">
          <div
            ref={scrollContainerRef}
            className="flex-1 overflow-y-auto px-2 py-3"
          >
            {visibleMessages.length === 0 ? (
              <Empty className="my-12">
                <EmptyHeader>
                  <EmptyTitle>群里暂时安静</EmptyTitle>
                  <EmptyDescription>
                    发一句话或者点右上角「来一轮」，把 10 个群友叫出来聊聊 AI
                    或日常。
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              visibleMessages.map((msg, idx) => {
                const prev = visibleMessages[idx - 1]
                const groupedWithPrev = Boolean(
                  prev &&
                    prev.senderType === msg.senderType &&
                    prev.senderId === msg.senderId &&
                    msg.ts - prev.ts < 90_000
                )
                return (
                  <MessageBubble
                    key={msg.id}
                    message={msg}
                    persona={personaById.get(msg.senderId)}
                    replyTarget={
                      msg.replyToId ? messageById.get(msg.replyToId) : undefined
                    }
                    coachNotes={coachNotesByTargetId.get(msg.id) ?? []}
                    groupedWithPrev={groupedWithPrev}
                    showThoughts={data.settings.showThoughts}
                    onReply={(m) => {
                      setReplyTo(m)
                      inputRef.current?.focus()
                    }}
                    onCoachReply={(m) => {
                      setCoachTarget(m)
                      setCoachText("")
                    }}
                    onFillComposer={(m) => {
                      setText(m.text)
                      inputRef.current?.focus()
                    }}
                    onMention={handleMention}
                    onInspectPersona={(p) => setInspectPersonaId(p.id)}
                    onTriggerPersona={(p) => {
                      triggerMutation.mutate(
                        { personaId: p.id },
                        {
                          onSuccess: (res) => toast.success(res.message),
                          onError: (err) =>
                            toast.error(
                              err instanceof Error ? err.message : "触发失败"
                            ),
                        }
                      )
                    }}
                    onTriggerFollowUp={(m) => {
                      triggerMutation.mutate(
                        {
                          topic: (
                            m.text ||
                            m.meme?.label ||
                            "接着刚才的话题"
                          ).slice(0, 80),
                        },
                        {
                          onSuccess: (res) => toast.success(res.message),
                          onError: (err) =>
                            toast.error(
                              err instanceof Error ? err.message : "触发失败"
                            ),
                        }
                      )
                    }}
                    onReact={(m, reaction) => {
                      reactionMutation.mutate(
                        { messageId: m.id, reaction },
                        {
                          onError: (err) =>
                            toast.error(
                              err instanceof Error ? err.message : "评价失败"
                            ),
                        }
                      )
                    }}
                    onDelete={(m) => {
                      deleteMessageMutation.mutate(m.id, {
                        onSuccess: () => {
                          if (replyTo?.id === m.id) setReplyTo(null)
                          if (coachTarget?.id === m.id) setCoachTarget(null)
                          toast.success("已删除这条消息")
                        },
                        onError: (err) =>
                          toast.error(
                            err instanceof Error ? err.message : "删除失败"
                          ),
                      })
                    }}
                  />
                )
              })
            )}
            {data.isGenerating ? (
              <div className="mt-2 px-4 text-xs text-muted-foreground">
                {data.statusNote || "群友可能在看消息…"}
              </div>
            ) : null}
            <div ref={bottomRef} />
          </div>

          {/* 输入区 */}
          <div className="border-t bg-background/80 p-2.5">
            {replyTo || pendingMeme ? (
              <div className="mb-2 flex flex-wrap items-center gap-2">
                {replyTo ? (
                  <div className="inline-flex max-w-full items-center gap-1 rounded-md bg-subtle px-2 py-1 text-xs">
                    <span className="truncate">
                      回复 {replyTo.senderName}：
                      {replyTo.text || replyTo.meme?.label || "消息"}
                    </span>
                    <button
                      type="button"
                      onClick={() => setReplyTo(null)}
                      aria-label="取消引用"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ) : null}
                {pendingMeme ? (
                  <div className="inline-flex items-center gap-1.5 rounded-md border bg-subtle/50 px-2 py-1 text-xs">
                    <img
                      src={pendingMeme.fileUrl}
                      alt={pendingMeme.label}
                      className="h-6 w-6 rounded object-contain"
                    />
                    <span>{pendingMeme.label}</span>
                    <button
                      type="button"
                      onClick={() => setPendingMeme(null)}
                      aria-label="取消梗图"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="mb-1.5 flex items-center gap-0.5 overflow-x-auto pb-0.5">
              {QUICK_INLINE_FACES.map((face) => (
                <button
                  key={face.token}
                  type="button"
                  title={face.label}
                  aria-label={`插入表情 ${face.label}`}
                  onClick={() => setText((prev) => prev + face.token)}
                  className="shrink-0 rounded px-1.5 py-0.5 text-base leading-none hover:bg-subtle"
                >
                  {face.token === "[旺柴]" ? <ShibaFaceIcon /> : face.icon}
                </button>
              ))}
            </div>

            <div className="flex items-end gap-2">
              <Button
                variant="outline"
                size="icon-md"
                aria-label="选择或上传梗图"
                onClick={() => setMemeOpen(true)}
              >
                <ImagePlus className="h-4 w-4" />
              </Button>
              <Textarea
                ref={inputRef}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={handleKeyDown}
                rows={1}
                placeholder="发句话试试，右键消息可复制/引用/点评/删除，Enter 发送"
                className="max-h-28 flex-1 resize-none"
              />
              <Button
                disabled={
                  sendMutation.isPending || (!text.trim() && !pendingMeme)
                }
                onClick={handleSend}
                aria-label="发送"
              >
                <Send className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </section>
      </div>

      {/* 手机端群友弹窗 */}
      <Dialog open={rosterOpen} onOpenChange={setRosterOpen}>
        <DialogContent className="max-h-[80vh] max-w-sm overflow-y-auto">
          <DialogHeader>
            <DialogTitle>群友（10）</DialogTitle>
            <DialogDescription>
              点击头像查看/修改心情与知识状态，点 @ 直接呼叫。
            </DialogDescription>
          </DialogHeader>
          <PersonaList
            personas={personas}
            onSelect={(p) => {
              setRosterOpen(false)
              setInspectPersonaId(p.id)
            }}
            onMention={(p) => {
              setRosterOpen(false)
              handleMention(p)
            }}
          />
        </DialogContent>
      </Dialog>

      <MemePickerDialog
        open={memeOpen}
        onOpenChange={setMemeOpen}
        memes={memes}
        onSelectForSend={(meme) => setPendingMeme(meme)}
      />

      <PersonaInspectorDialog
        persona={inspectPersona}
        open={Boolean(inspectPersona)}
        onOpenChange={(open) => {
          if (!open) setInspectPersonaId(null)
        }}
        onMention={handleMention}
        onOpenPersonas={onOpenPersonas}
      />

      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        settings={data.settings}
        resolvedModel={data.resolvedModel}
        models={data.models}
        consensus={data.consensus}
      />

      <Dialog
        open={Boolean(coachTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setCoachTarget(null)
            setCoachText("")
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>针对这条消息点评</DialogTitle>
            <DialogDescription>
              仅作本地人工评审批注，AI
              完全看不到（也不会进入自动共识），方便对照当前固定版本评估效果。
            </DialogDescription>
          </DialogHeader>
          {coachTarget ? (
            <div className="rounded-md border-l-2 border-amber-500/60 bg-subtle/60 px-2.5 py-1.5 text-xs text-muted-foreground">
              <span className="font-medium text-foreground/90">
                #{coachTarget.id} {coachTarget.senderName}：
              </span>
              {coachTarget.text || coachTarget.meme?.label || "消息"}
            </div>
          ) : null}
          <Textarea
            value={coachText}
            onChange={(e) => setCoachText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                handleSubmitCoachNote()
              }
            }}
            rows={3}
            placeholder="例如：这里应该多来一两个懂行的人聊聊各自体感，别敷衍一句就冷场"
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setCoachTarget(null)
                setCoachText("")
              }}
            >
              取消
            </Button>
            <Button
              size="sm"
              disabled={sendMutation.isPending || !coachText.trim()}
              onClick={handleSubmitCoachNote}
            >
              提交点评
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
