import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@freewind-ui/primitives/context-menu"
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@freewind-ui/primitives/popover"
import type { AiGroupMessage, AiGroupPersonaState } from "@shared/api-contract"
import { cn } from "cn"
import {
  AtSign,
  Brain,
  ClipboardList,
  Copy,
  CornerUpLeft,
  Hash,
  MessageSquarePlus,
  MessageSquareWarning,
  Reply,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  User,
} from "lucide-react"
import { toast } from "sonner"
import { splitInlineFaces } from "./inline-faces"

/** 微信 `[旺柴]` 经典黄柴犬侧眼微笑狗头（替代易混淆的哈巴狗 🐶）。 */
export const ShibaFaceIcon = ({
  className = "h-[1.15em] w-[1.15em]",
}: {
  className?: string
}) => (
  <svg
    viewBox="0 0 32 32"
    fill="none"
    aria-label="旺柴"
    role="img"
    className={cn("inline-block shrink-0 align-middle", className)}
  >
    {/* 尖耳 */}
    <path
      d="M7 13L5.5 4.5L13 9.5Z"
      fill="#E39D3B"
      stroke="#7A4B16"
      strokeWidth="1.2"
      strokeLinejoin="round"
    />
    <path
      d="M25 13L26.5 4.5L19 9.5Z"
      fill="#E39D3B"
      stroke="#7A4B16"
      strokeWidth="1.2"
      strokeLinejoin="round"
    />
    <path d="M8.2 11.4L7.4 7L11.4 9.7Z" fill="#F4C78F" />
    <path d="M23.8 11.4L24.6 7L20.6 9.7Z" fill="#F4C78F" />
    {/* 圆润柴犬脸 */}
    <ellipse
      cx="16"
      cy="18"
      rx="11.5"
      ry="10"
      fill="#EEA947"
      stroke="#7A4B16"
      strokeWidth="1.2"
    />
    {/* 奶油白脸颊与额眉 */}
    <path
      d="M6.8 19.2C6.8 23.6 10.9 27.4 16 27.4C21.1 27.4 25.2 23.6 25.2 19.2C23.5 18 20.6 18.2 19.2 19.5C18 18.5 17.1 18 16 18C14.9 18 14 18.5 12.8 19.5C11.4 18.2 8.5 18 6.8 19.2Z"
      fill="#FFF2D6"
    />
    <ellipse
      cx="11.2"
      cy="12.6"
      rx="1.6"
      ry="1.1"
      fill="#FFF2D6"
      transform="rotate(-12 11.2 12.6)"
    />
    <ellipse
      cx="20.8"
      cy="12.6"
      rx="1.6"
      ry="1.1"
      fill="#FFF2D6"
      transform="rotate(12 20.8 12.6)"
    />
    {/* 侧眼斜视 */}
    <ellipse
      cx="11.4"
      cy="16.2"
      rx="1.8"
      ry="1.35"
      fill="#FFFFFF"
      stroke="#5A3610"
      strokeWidth="0.9"
    />
    <ellipse
      cx="20.6"
      cy="16.2"
      rx="1.8"
      ry="1.35"
      fill="#FFFFFF"
      stroke="#5A3610"
      strokeWidth="0.9"
    />
    <circle cx="12.2" cy="16.2" r="0.95" fill="#2A1B0E" />
    <circle cx="21.4" cy="16.2" r="0.95" fill="#2A1B0E" />
    {/* 鼻头与标志性歪嘴笑 */}
    <ellipse cx="16" cy="20.6" rx="2.1" ry="1.4" fill="#3B2412" />
    <path
      d="M16 22C15.5 23.7 13.4 24.4 12 23.5"
      stroke="#3B2412"
      strokeWidth="1.2"
      strokeLinecap="round"
    />
    <path
      d="M16 22C16.7 23.8 19.4 24.2 21.2 22.8"
      stroke="#3B2412"
      strokeWidth="1.2"
      strokeLinecap="round"
    />
  </svg>
)

type MessageBubbleProps = {
  message: AiGroupMessage
  persona?: AiGroupPersonaState
  replyTarget?: AiGroupMessage
  coachNotes?: readonly AiGroupMessage[]
  groupedWithPrev: boolean
  showThoughts: boolean
  onReply: (message: AiGroupMessage) => void
  onCoachReply: (message: AiGroupMessage) => void
  onFillComposer: (message: AiGroupMessage) => void
  onMention: (persona: AiGroupPersonaState) => void
  onInspectPersona: (persona: AiGroupPersonaState) => void
  onTriggerPersona: (persona: AiGroupPersonaState) => void
  onTriggerFollowUp: (message: AiGroupMessage) => void
  onReact: (message: AiGroupMessage, reaction: 1 | -1 | null) => void
  onDelete: (message: AiGroupMessage) => void
}

const formatTime = (ts: number): string =>
  new Date(ts).toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
  })

const copyText = async (value: string, successLabel: string): Promise<void> => {
  try {
    await navigator.clipboard.writeText(value)
    toast.success(successLabel)
  } catch {
    toast.error("复制失败，请检查剪贴板权限")
  }
}

const renderRichText = (text: string) =>
  splitInlineFaces(text).map((seg) =>
    seg.type === "face" ? (
      <span
        key={`${seg.raw}-${seg.offset}`}
        title={seg.raw}
        className="mx-0.5 inline-block text-base leading-none align-middle"
      >
        {seg.raw === "[旺柴]" ? <ShibaFaceIcon /> : seg.value}
      </span>
    ) : (
      <span key={`t-${seg.offset}`}>{seg.value}</span>
    )
  )

const MessageContextMenuItems = ({
  message,
  persona,
  onReply,
  onCoachReply,
  onFillComposer,
  onMention,
  onInspectPersona,
  onTriggerPersona,
  onTriggerFollowUp,
  onReact,
  onDelete,
}: Omit<
  MessageBubbleProps,
  "replyTarget" | "coachNotes" | "groupedWithPrev" | "showThoughts"
>) => {
  const isAi = message.senderType === "ai"
  const formattedFull = `[${formatTime(message.ts)}] ${message.senderName}: ${
    message.text || (message.meme ? `[梗图:${message.meme.label}]` : "")
  }`

  return (
    <ContextMenuContent className="min-w-52">
      <ContextMenuGroup>
        <ContextMenuLabel className="flex items-center justify-between gap-2 text-[11px]">
          <span className="truncate">{message.senderName}</span>
          <span className="font-mono text-[10px] opacity-70">
            #{message.id}
          </span>
        </ContextMenuLabel>
      </ContextMenuGroup>
      <ContextMenuSeparator />

      <ContextMenuItem
        disabled={!message.text}
        onClick={() => void copyText(message.text, "已复制正文")}
      >
        <Copy />
        复制正文
      </ContextMenuItem>
      <ContextMenuItem
        onClick={() => void copyText(formattedFull, "已复制完整消息")}
      >
        <ClipboardList />
        复制（含发言人与时间）
      </ContextMenuItem>
      <ContextMenuItem onClick={() => onReply(message)}>
        <Reply />
        引用回复
      </ContextMenuItem>
      {isAi ? (
        <>
          <ContextMenuItem
            onClick={() => onReact(message, message.reaction === 1 ? null : 1)}
          >
            <ThumbsUp />
            {message.reaction === 1 ? "取消点赞" : "点赞这条回复"}
          </ContextMenuItem>
          <ContextMenuItem
            onClick={() =>
              onReact(message, message.reaction === -1 ? null : -1)
            }
          >
            <ThumbsDown />
            {message.reaction === -1 ? "取消点踩" : "点踩这条回复"}
          </ContextMenuItem>
        </>
      ) : null}
      <ContextMenuItem onClick={() => onCoachReply(message)}>
        <MessageSquareWarning />
        针对这条点评
      </ContextMenuItem>

      {persona ? (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem onClick={() => onMention(persona)}>
            <AtSign />@{persona.name}
          </ContextMenuItem>
          <ContextMenuItem onClick={() => onTriggerPersona(persona)}>
            <Sparkles />让 {persona.name} 再说一句
          </ContextMenuItem>
          <ContextMenuItem onClick={() => onTriggerFollowUp(message)}>
            <MessageSquarePlus />
            让其他群友接这句
          </ContextMenuItem>
          <ContextMenuItem onClick={() => onInspectPersona(persona)}>
            <User />
            查看角色状态与知识
          </ContextMenuItem>
        </>
      ) : (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem onClick={() => onTriggerFollowUp(message)}>
            <MessageSquarePlus />
            叫群友接这句话
          </ContextMenuItem>
        </>
      )}

      <ContextMenuSeparator />
      {message.text ? (
        <ContextMenuItem onClick={() => onFillComposer(message)}>
          <CornerUpLeft />
          填入输入框改写/重发
        </ContextMenuItem>
      ) : null}
      {message.thought ? (
        <ContextMenuItem
          onClick={() => void copyText(message.thought ?? "", "已复制内心 OS")}
        >
          <Brain />
          复制内心 OS
        </ContextMenuItem>
      ) : null}
      <ContextMenuItem
        onClick={() => void copyText(`#${message.id}`, "已复制消息 ID")}
      >
        <Hash />
        复制消息 ID（#{message.id}）
      </ContextMenuItem>

      <ContextMenuSeparator />
      <ContextMenuItem variant="destructive" onClick={() => onDelete(message)}>
        <Trash2 />
        删除这条消息
      </ContextMenuItem>
    </ContextMenuContent>
  )
}

export const MessageBubble = ({
  message,
  persona,
  replyTarget,
  coachNotes = [],
  groupedWithPrev,
  showThoughts,
  onReply,
  onCoachReply,
  onFillComposer,
  onMention,
  onInspectPersona,
  onTriggerPersona,
  onTriggerFollowUp,
  onReact,
  onDelete,
}: MessageBubbleProps) => {
  const isMe = message.senderType === "user"
  const isAi = message.senderType === "ai"
  const isPureMeme = !message.text && Boolean(message.meme)

  if (message.senderType === "system") {
    return (
      <div className="my-2 text-center text-xs text-muted-foreground">
        {message.text}
      </div>
    )
  }

  const menuItems = (
    <MessageContextMenuItems
      message={message}
      persona={persona}
      onReply={onReply}
      onCoachReply={onCoachReply}
      onFillComposer={onFillComposer}
      onMention={onMention}
      onInspectPersona={onInspectPersona}
      onTriggerPersona={onTriggerPersona}
      onTriggerFollowUp={onTriggerFollowUp}
      onReact={onReact}
      onDelete={onDelete}
    />
  )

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
              <span className="rounded bg-subtle px-1 py-0.5 text-[10px]">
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
              "mb-1 max-w-full truncate rounded border-l-2 border-primary/50 bg-subtle/60 px-2 py-0.5 text-[11px] text-muted-foreground"
            )}
          >
            {replyTarget.senderName}：
            {replyTarget.text ||
              (replyTarget.meme ? `[梗图:${replyTarget.meme.label}]` : "消息")}
          </div>
        ) : null}

        <div
          className={cn(
            "flex items-end gap-1.5",
            isMe ? "flex-row-reverse" : "flex-row"
          )}
        >
          <ContextMenu>
            <ContextMenuTrigger
              render={
                <div className="flex flex-col gap-1.5">
                  {message.text ? (
                    <div
                      className={cn(
                        "select-text cursor-text rounded-2xl px-3 py-1.5 text-sm leading-relaxed break-words whitespace-pre-wrap",
                        isMe
                          ? "rounded-tr-sm bg-primary text-primary-foreground selection:bg-primary-foreground/35 selection:text-primary-foreground"
                          : "rounded-tl-sm bg-subtle text-foreground"
                      )}
                    >
                      {renderRichText(message.text)}
                    </div>
                  ) : null}

                  {message.meme ? (
                    <div
                      className={cn(
                        "overflow-hidden rounded-lg border bg-background",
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
              }
            />
            {menuItems}
          </ContextMenu>

          {coachNotes.length > 0 ? (
            <Popover>
              <PopoverTrigger
                render={
                  <button
                    type="button"
                    aria-label={`查看 ${coachNotes.length} 条场外点评`}
                    title={`有 ${coachNotes.length} 条场外点评（点击查看）`}
                    className="inline-flex h-6 shrink-0 items-center gap-0.5 rounded-full border border-amber-500/40 bg-amber-500/12 px-1.5 text-[10px] font-medium text-amber-700 transition-colors hover:bg-amber-500/20 dark:text-amber-300"
                  >
                    <MessageSquareWarning className="h-3 w-3" />
                    {coachNotes.length > 1 ? (
                      <span>{coachNotes.length}</span>
                    ) : null}
                  </button>
                }
              />
              <PopoverContent
                side={isMe ? "left" : "right"}
                align="end"
                className="w-80 max-w-[calc(100vw-2rem)] space-y-2.5 p-3"
              >
                <PopoverHeader className="flex-row items-center justify-between gap-2">
                  <PopoverTitle className="text-xs">
                    场外点评（{coachNotes.length}）· AI 不可见
                  </PopoverTitle>
                  <button
                    type="button"
                    onClick={() => onCoachReply(message)}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-amber-700 hover:bg-amber-500/15 dark:text-amber-300"
                  >
                    <MessageSquarePlus className="h-3 w-3" />
                    新增
                  </button>
                </PopoverHeader>
                <div className="max-h-64 space-y-2 overflow-y-auto pr-0.5">
                  {coachNotes.map((note) => (
                    <div
                      key={note.id}
                      className="rounded-md border border-amber-500/30 bg-amber-500/8 p-2 text-xs text-foreground"
                    >
                      <div className="mb-1 flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                        <span>{formatTime(note.ts)}</span>
                        <button
                          type="button"
                          aria-label="删除这条点评"
                          title="删除这条点评"
                          onClick={() => onDelete(note)}
                          className="rounded p-0.5 text-muted-foreground hover:bg-subtle hover:text-destructive"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                      <div className="select-text cursor-text whitespace-pre-wrap break-words leading-relaxed">
                        {note.text}
                      </div>
                    </div>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
          ) : null}
        </div>

        {(showThoughts && message.thought) || isAi ? (
          <div className="mt-0.5 flex items-center gap-2 text-[11px] text-muted-foreground">
            {showThoughts && message.thought ? (
              <span className="italic">OS：{message.thought}</span>
            ) : null}
            {isAi ? (
              <span
                className={cn(
                  "inline-flex items-center gap-0.5 transition-opacity",
                  message.reaction
                    ? "opacity-100"
                    : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
                )}
              >
                <button
                  type="button"
                  aria-label="点赞"
                  title={message.reaction === 1 ? "取消点赞" : "点赞"}
                  onClick={() =>
                    onReact(message, message.reaction === 1 ? null : 1)
                  }
                  className={cn(
                    "rounded p-0.5 transition-colors hover:bg-subtle",
                    message.reaction === 1 &&
                      "text-emerald-600 dark:text-emerald-400"
                  )}
                >
                  <ThumbsUp className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  aria-label="点踩"
                  title={message.reaction === -1 ? "取消点踩" : "点踩"}
                  onClick={() =>
                    onReact(message, message.reaction === -1 ? null : -1)
                  }
                  className={cn(
                    "rounded p-0.5 transition-colors hover:bg-subtle",
                    message.reaction === -1 &&
                      "text-rose-600 dark:text-rose-400"
                  )}
                >
                  <ThumbsDown className="h-3 w-3" />
                </button>
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}
