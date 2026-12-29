import { Button } from "@freewind-ui/primitives/button"
import type { AiGroupMessage, AiGroupPersonaState } from "@shared/api-contract"
import { cn } from "cn"
import { Reply } from "lucide-react"
import { splitInlineFaces } from "./inline-faces"

type MessageBubbleProps = {
  message: AiGroupMessage
  persona?: AiGroupPersonaState
  replyTarget?: AiGroupMessage
  groupedWithPrev: boolean
  showThoughts: boolean
  onReply: (message: AiGroupMessage) => void
  onMention: (persona: AiGroupPersonaState) => void
  onInspectPersona: (persona: AiGroupPersonaState) => void
}

const formatTime = (ts: number): string =>
  new Date(ts).toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
  })

const renderRichText = (text: string) =>
  splitInlineFaces(text).map((seg) =>
    seg.type === "face" ? (
      <span
        key={`${seg.raw}-${seg.offset}`}
        title={seg.raw}
        className="mx-0.5 inline-block text-base leading-none align-middle"
      >
        {seg.value}
      </span>
    ) : (
      <span key={`t-${seg.offset}`}>{seg.value}</span>
    )
  )

export const MessageBubble = ({
  message,
  persona,
  replyTarget,
  groupedWithPrev,
  showThoughts,
  onReply,
  onMention,
  onInspectPersona,
}: MessageBubbleProps) => {
  const isMe = message.senderType === "user"
  const isPureMeme = !message.text && Boolean(message.meme)

  if (message.senderType === "system") {
    return (
      <div className="my-2 text-center text-xs text-muted-foreground">
        {message.text}
      </div>
    )
  }

  if (message.senderType === "coach") {
    return (
      <div className="mx-2 my-3 rounded-lg border border-dashed border-amber-500/60 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
        <div className="mb-0.5 flex items-center justify-between gap-2 text-[10px] font-medium opacity-80">
          <span>场外点评 · 仅用于改进气氛与角色表现（不当聊天回复）</span>
          <span>{formatTime(message.ts)}</span>
        </div>
        {replyTarget ? (
          <div className="mb-1 truncate border-l-2 border-amber-500/50 pl-2 text-[11px] opacity-80">
            针对 #{replyTarget.id} {replyTarget.senderName}：
            {replyTarget.text || replyTarget.meme?.label || "消息"}
          </div>
        ) : null}
        <div className="whitespace-pre-wrap break-words leading-relaxed">
          {message.text}
        </div>
      </div>
    )
  }

  return (
    <div
      className={cn(
        "group flex items-start gap-2.5 px-2",
        isMe ? "flex-row-reverse" : "flex-row",
        groupedWithPrev ? "mt-1" : "mt-3.5"
      )}
    >
      {isMe ? null : groupedWithPrev ? (
        <div className="w-8 shrink-0" />
      ) : (
        <button
          type="button"
          onClick={() => persona && onInspectPersona(persona)}
          title={
            persona ? `查看 ${persona.name} 的状态与知识` : message.senderName
          }
          style={{ backgroundColor: persona?.avatarColor ?? "#64748b" }}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white transition-opacity hover:opacity-90"
        >
          {persona?.shortName ?? message.senderName.slice(0, 1)}
        </button>
      )}

      <div
        className={cn(
          "flex max-w-[82%] flex-col md:max-w-[70%]",
          isMe ? "items-end" : "items-start"
        )}
      >
        {!isMe && !groupedWithPrev ? (
          <div className="mb-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            <button
              type="button"
              onClick={() => persona && onMention(persona)}
              className="font-medium text-foreground/90 hover:underline"
              title="点击 @TA"
            >
              {message.senderName}
            </button>
            {persona ? (
              <span className="rounded bg-muted px-1 py-0.5 text-[10px]">
                {persona.badge}
              </span>
            ) : null}
            <span className="text-[10px] opacity-70">
              {formatTime(message.ts)}
            </span>
          </div>
        ) : null}

        {replyTarget ? (
          <div
            className={cn(
              "mb-1 max-w-full truncate rounded border-l-2 border-primary/50 bg-muted/60 px-2 py-0.5 text-[11px] text-muted-foreground"
            )}
          >
            {replyTarget.senderName}：
            {replyTarget.text ||
              (replyTarget.meme ? `[梗图:${replyTarget.meme.label}]` : "消息")}
          </div>
        ) : null}

        <div className="flex items-end gap-1.5">
          {isMe ? (
            <Button
              variant="ghost"
              size="icon-sm"
              className="opacity-0 transition-opacity group-hover:opacity-100"
              aria-label="引用回复"
              onClick={() => onReply(message)}
            >
              <Reply className="h-3.5 w-3.5" />
            </Button>
          ) : null}

          <div className="flex flex-col gap-1.5">
            {message.text ? (
              <div
                className={cn(
                  "rounded-2xl px-3 py-1.5 text-sm leading-relaxed break-words whitespace-pre-wrap",
                  isMe
                    ? "rounded-tr-sm bg-primary text-primary-foreground"
                    : "rounded-tl-sm bg-muted text-foreground"
                )}
              >
                {renderRichText(message.text)}
              </div>
            ) : null}

            {message.meme ? (
              <div
                className={cn(
                  "overflow-hidden rounded-xl border bg-background",
                  isPureMeme ? "p-1" : "p-0.5"
                )}
              >
                <img
                  src={message.meme.fileUrl}
                  alt={message.meme.label}
                  title={
                    message.meme.description
                      ? `${message.meme.label}：${message.meme.description}`
                      : message.meme.label
                  }
                  className="max-h-36 max-w-36 rounded-lg object-contain"
                />
              </div>
            ) : null}
          </div>

          {!isMe ? (
            <Button
              variant="ghost"
              size="icon-sm"
              className="opacity-0 transition-opacity group-hover:opacity-100"
              aria-label="引用回复"
              onClick={() => onReply(message)}
            >
              <Reply className="h-3.5 w-3.5" />
            </Button>
          ) : null}
        </div>

        {showThoughts && message.thought ? (
          <div className="mt-0.5 text-[11px] italic text-muted-foreground">
            OS：{message.thought}
          </div>
        ) : null}
      </div>
    </div>
  )
}
