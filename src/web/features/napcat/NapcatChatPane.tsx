import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@freewind-ui/primitives/alert-dialog"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import type { NapcatChatType, NapcatMessage } from "@shared/api-contract"
import {
  QqAvatar,
  QqComposer,
  type QqComposerMentionCandidate,
  type QqEncodedImage,
  type QqMessage,
  QqMessageTimeline,
} from "@web/components/qq"
import { ArrowLeft, RefreshCw, Reply, Shield, Undo2 } from "lucide-react"
import { useMemo, useState } from "react"
import { getQqAvatarUrl } from "./avatar"
import { NapcatAiSuggestPopover } from "./NapcatAiSuggestPopover"
import { NapcatFriendPopover } from "./NapcatFriendPopover"
import {
  useNapcatGroupMembers,
  useNapcatMessages,
  useRecallNapcatMessage,
  useSendNapcatMessage,
} from "./queries"

export type SelectedChatTarget = {
  type: NapcatChatType
  targetId: string
  title: string
}

const formatMsgTime = (ms: number): string => {
  if (!ms) return ""
  return new Date(ms).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })
}

export const NapcatChatPane = ({
  instanceName,
  hostId,
  effectiveHostId,
  selected,
  selectedMeta,
  selectedIsSelf,
  selectedRemark,
  selfId,
  selfNickname,
  connected,
  hasBoundModel,
  onBack,
  onOpenGroupDialog,
  atUserIds,
  onAtUserIdsChange,
}: {
  instanceName: string
  hostId?: string
  effectiveHostId: string
  selected: SelectedChatTarget
  selectedMeta: string
  selectedIsSelf: boolean
  selectedRemark: string
  selfId: string | null
  selfNickname: string | null
  connected: boolean
  hasBoundModel: boolean
  onBack?: () => void
  onOpenGroupDialog: () => void
  atUserIds: string[]
  onAtUserIdsChange: (next: string[]) => void
}) => {
  const [draft, setDraft] = useState("")
  const [replyTo, setReplyTo] = useState<NapcatMessage | null>(null)
  const [recallTarget, setRecallTarget] = useState<NapcatMessage | null>(null)
  const [pendingImage, setPendingImage] = useState<QqEncodedImage | null>(null)
  const [loadMembers, setLoadMembers] = useState(false)

  const messagesQuery = useNapcatMessages(
    instanceName,
    {
      instance: instanceName,
      type: selected.type,
      targetId: selected.targetId,
      count: 30,
    },
    connected,
    hostId
  )
  const membersQuery = useNapcatGroupMembers(
    instanceName,
    selected.targetId,
    connected &&
      selected.type === "group" &&
      (loadMembers || atUserIds.length > 0),
    hostId
  )
  const sendMutation = useSendNapcatMessage(instanceName, hostId)
  const recallMutation = useRecallNapcatMessage(instanceName, hostId)

  const mentionCandidates = useMemo<QqComposerMentionCandidate[]>(
    () =>
      (membersQuery.data?.members ?? []).map((m) => ({
        id: m.userId,
        name: m.card || m.nickname || m.userId,
        subtitle: m.userId,
        avatarUrl: getQqAvatarUrl("private", m.userId),
      })),
    [membersQuery.data?.members]
  )

  const rawMsgMap = useMemo(() => {
    const map = new Map<string, NapcatMessage>()
    for (const msg of messagesQuery.data?.messages ?? []) {
      map.set(msg.messageId, msg)
    }
    return map
  }, [messagesQuery.data?.messages])

  const timelineMessages = useMemo<QqMessage[]>(
    () =>
      (messagesQuery.data?.messages ?? []).map((msg) => {
        const senderQq = msg.isSelf
          ? msg.senderId || selfId
          : msg.senderId ||
            (selected.type === "private" ? selected.targetId : null)
        return {
          id: msg.messageId,
          senderName: msg.isSelf ? selfNickname || "我" : msg.senderName,
          senderAvatar: getQqAvatarUrl("private", senderQq),
          isSelf: msg.isSelf,
          text: msg.text,
          timeLabel: formatMsgTime(msg.time),
        }
      }),
    [
      messagesQuery.data?.messages,
      selected.targetId,
      selected.type,
      selfId,
      selfNickname,
    ]
  )

  const handleSend = async () => {
    const text = draft.trim()
    if (!text && !pendingImage) return
    await sendMutation.mutateAsync({
      type: selected.type,
      targetId: selected.targetId,
      message: text,
      ...(replyTo && /^-?\d+$/.test(replyTo.messageId)
        ? { replyToMessageId: replyTo.messageId }
        : {}),
      ...(selected.type === "group" && atUserIds.length > 0
        ? { atUserIds }
        : {}),
      ...(pendingImage ? { image: pendingImage.source } : {}),
    })
    setDraft("")
    setReplyTo(null)
    setPendingImage(null)
    onAtUserIdsChange([])
  }

  const handleConfirmRecall = async () => {
    if (!recallTarget) return
    await recallMutation.mutateAsync({
      messageId: recallTarget.messageId,
      type: selected.type,
      targetId: selected.targetId,
    })
    setRecallTarget(null)
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-md border bg-subtle/20">
        <div className="flex min-w-0 shrink-0 items-center gap-2 border-b bg-background/80 px-2.5 py-2">
          {onBack ? (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="返回联系人列表"
              onClick={onBack}
            >
              <ArrowLeft />
            </Button>
          ) : null}
          <QqAvatar
            src={getQqAvatarUrl(selected.type, selected.targetId)}
            name={selected.title}
            fallbackText={selected.targetId}
            size="md"
          />
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm leading-tight font-medium">
              {selected.title}
            </span>
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate font-mono text-[11px] text-muted-foreground">
                {selected.type === "private" ? "好友" : "群聊"} · {selectedMeta}
              </span>
              {selectedIsSelf ? (
                <Badge variant="info" size="sm" className="shrink-0">
                  本人
                </Badge>
              ) : null}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {selected.type === "group" ? (
              <Button
                size="sm"
                variant="outline"
                disabled={!connected}
                onClick={onOpenGroupDialog}
              >
                <Shield />
                群管理
              </Button>
            ) : !selectedIsSelf ? (
              <NapcatFriendPopover
                instanceName={instanceName}
                hostId={hostId}
                userId={selected.targetId}
                displayName={selected.title}
                currentRemark={selectedRemark}
                disabled={!connected}
              />
            ) : null}
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`刷新 ${selected.title} 消息`}
              disabled={messagesQuery.isFetching || !connected}
              onClick={() => void messagesQuery.refetch()}
            >
              <RefreshCw
                className={messagesQuery.isFetching ? "animate-spin" : ""}
              />
            </Button>
          </div>
        </div>

        <QqMessageTimeline
          messages={timelineMessages}
          loading={messagesQuery.isPending}
          note={messagesQuery.data?.note ?? null}
          scrollKey={`${selected.type}:${selected.targetId}`}
          renderMessageActions={(item) => {
            const msg = rawMsgMap.get(item.id)
            if (!msg) return null
            const hasNumericId = /^-?\d+$/.test(msg.messageId)
            const canRecall =
              connected &&
              hasNumericId &&
              (msg.isSelf || selected.type === "group")
            return (
              <>
                {hasNumericId ? (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    className="size-5 text-muted-foreground"
                    aria-label={`回复 ${msg.isSelf ? "我" : msg.senderName} 的消息`}
                    title="引用回复"
                    onClick={() => setReplyTo(msg)}
                  >
                    <Reply className="size-3" />
                  </Button>
                ) : null}
                {canRecall ? (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    className="size-5 text-muted-foreground"
                    aria-label={`撤回 ${msg.isSelf ? "我" : msg.senderName} 的消息`}
                    title="撤回"
                    onClick={() => setRecallTarget(msg)}
                  >
                    <Undo2 className="size-3" />
                  </Button>
                ) : null}
              </>
            )
          }}
        />
      </div>

      <QqComposer
        idPrefix={`napcat-composer-${hostId ?? "local"}-${instanceName}-${selected.targetId}`}
        value={draft}
        onChange={setDraft}
        disabled={!connected}
        sending={sendMutation.isPending}
        replyTo={
          replyTo
            ? {
                id: replyTo.messageId,
                senderName: replyTo.isSelf ? "我" : replyTo.senderName,
                text: replyTo.text,
              }
            : null
        }
        onClearReply={() => setReplyTo(null)}
        image={pendingImage}
        onImageChange={setPendingImage}
        enableMentions={selected.type === "group"}
        mentionIds={atUserIds}
        onMentionIdsChange={onAtUserIdsChange}
        mentionCandidates={mentionCandidates}
        mentionsLoading={membersQuery.isPending}
        onMentionMenuOpenChange={(open) => {
          if (open) setLoadMembers(true)
        }}
        onSend={handleSend}
        sendContext={{
          senderName: selfNickname || selfId || instanceName,
          senderAvatar: getQqAvatarUrl("private", selfId),
          senderFallbackText: selfId ?? instanceName,
          targetLabel: `${selected.type === "group" ? "群" : "好友"} · ${selected.title}`,
        }}
        extraActions={
          <NapcatAiSuggestPopover
            key={`${effectiveHostId}:${selected.type}:${selected.targetId}`}
            instanceName={instanceName}
            hostId={hostId}
            type={selected.type}
            targetId={selected.targetId}
            disabled={!connected || !hasBoundModel || sendMutation.isPending}
            onSelectCandidate={(text) => setDraft(text)}
          />
        }
      />

      <AlertDialog
        open={recallTarget !== null}
        onOpenChange={(next) => {
          if (!next) setRecallTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>撤回这条消息？</AlertDialogTitle>
            <AlertDialogDescription>
              将尝试撤回消息「{recallTarget?.text.slice(0, 40)}
              {(recallTarget?.text.length ?? 0) > 40 ? "…" : ""}
              」。超过时限或无管理员权限时可能会失败。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={recallMutation.isPending}
              onClick={() => void handleConfirmRecall()}
            >
              确认撤回
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
