import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import { Input } from "@freewind-ui/primitives/input"
import { Label } from "@freewind-ui/primitives/label"
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@freewind-ui/primitives/popover"
import { Skeleton } from "@freewind-ui/primitives/skeleton"
import { Textarea } from "@freewind-ui/primitives/textarea"
import { describeError } from "@shared/format"
import {
  ArrowRight,
  AtSign,
  ImagePlus,
  Loader2,
  Reply,
  Send,
  Smile,
  Upload,
  X,
} from "lucide-react"
import {
  type ChangeEvent,
  type ClipboardEvent,
  type ReactNode,
  useMemo,
  useRef,
  useState,
} from "react"
import { toast } from "sonner"
import { isQqHttpImageUrl, readQqImageFileAsBase64 } from "./image-utils"
import { QqAvatar } from "./QqAvatar"
import type {
  QqComposerMentionCandidate,
  QqComposerReplyQuote,
  QqComposerSendContext,
  QqEncodedImage,
} from "./types"

const QQ_COMMON_EMOJIS = [
  "😀",
  "😃",
  "😄",
  "😁",
  "😆",
  "😅",
  "😂",
  "🤣",
  "😊",
  "😇",
  "😉",
  "😍",
  "😘",
  "😜",
  "🤔",
  "🤨",
  "😐",
  "🙄",
  "😏",
  "😣",
  "😥",
  "😮",
  "😫",
  "😴",
  "😌",
  "😛",
  "😢",
  "😭",
  "😤",
  "😡",
  "😱",
  "😳",
  "🥳",
  "🥺",
  "😎",
  "🤡",
  "🤝",
  "👍",
  "👎",
  "👌",
  "✌️",
  "🙏",
  "💪",
  "❤️",
  "💔",
  "🔥",
  "✨",
  "🎉",
  "💯",
  "⚡",
  "🚀",
  "🍺",
  "☕",
  "🍉",
  "🐶",
  "🐱",
]

const detectTrailingAtQuery = (
  text: string,
  cursor: number
): { start: number; query: string } | null => {
  const before = text.slice(0, cursor)
  const atIndex = before.lastIndexOf("@")
  if (atIndex < 0) return null
  if (atIndex > 0 && !/\s/.test(before[atIndex - 1] ?? "")) return null
  const query = before.slice(atIndex + 1)
  if (/\s/.test(query) || query.length > 24) return null
  return { start: atIndex, query }
}

export const QqComposer = ({
  idPrefix,
  value,
  onChange,
  disabled = false,
  sending = false,
  placeholder = "输入消息内容…（Ctrl/Cmd + Enter 发送，支持粘贴图片）",
  enableEmoji = true,
  replyTo = null,
  onClearReply,
  image = null,
  onImageChange,
  enableImageUrl = true,
  enableMentions = false,
  mentionIds = [],
  onMentionIdsChange,
  mentionCandidates = [],
  mentionsLoading = false,
  onMentionMenuOpenChange,
  onSend,
  sendContext = null,
  topSlot,
  extraActions,
}: {
  idPrefix: string
  value: string
  onChange: (next: string) => void
  disabled?: boolean
  sending?: boolean
  placeholder?: string
  enableEmoji?: boolean
  replyTo?: QqComposerReplyQuote | null
  onClearReply?: () => void
  image?: QqEncodedImage | null
  onImageChange?: (next: QqEncodedImage | null) => void
  /** 是否在图片弹窗里允许输入 HTTP/HTTPS 图片链接（AT-SPI 类渠道仅支持本地文件/剪贴板）。 */
  enableImageUrl?: boolean
  enableMentions?: boolean
  mentionIds?: string[]
  onMentionIdsChange?: (next: string[]) => void
  mentionCandidates?: QqComposerMentionCandidate[]
  mentionsLoading?: boolean
  onMentionMenuOpenChange?: (open: boolean) => void
  onSend: () => void | Promise<void>
  /** 发送按钮左侧的发送身份与目标核对条（防止发错账号或会话）。 */
  sendContext?: QqComposerSendContext | null
  /** 输入框上方扩展区（如 AI 候选回复列表或文本 @ 输入框）。 */
  topSlot?: ReactNode
  extraActions?: ReactNode
}) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const imageFileInputRef = useRef<HTMLInputElement | null>(null)

  const [emojiOpen, setEmojiOpen] = useState(false)
  const [imagePopoverOpen, setImagePopoverOpen] = useState(false)
  const [imageUrlInput, setImageUrlInput] = useState("")
  const [atPopoverOpen, setAtPopoverOpen] = useState(false)
  const [atSearch, setAtSearch] = useState("")
  const [inlineAtRange, setInlineAtRange] = useState<{
    start: number
    end: number
  } | null>(null)

  const setMentionOpen = (open: boolean) => {
    setAtPopoverOpen(open)
    onMentionMenuOpenChange?.(open)
    if (!open) {
      setInlineAtRange(null)
    }
  }

  const candidateNameMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const item of mentionCandidates) {
      map.set(item.id, item.name)
    }
    return map
  }, [mentionCandidates])

  const filteredCandidates = useMemo(() => {
    const keyword = atSearch.trim().toLowerCase()
    if (!keyword) return mentionCandidates
    return mentionCandidates.filter(
      (item) =>
        item.id.toLowerCase().includes(keyword) ||
        item.name.toLowerCase().includes(keyword) ||
        (item.subtitle?.toLowerCase().includes(keyword) ?? false)
    )
  }, [mentionCandidates, atSearch])

  const insertTextAtCursor = (snippet: string) => {
    const el = textareaRef.current
    if (!el) {
      onChange(`${value}${snippet}`)
      return
    }
    const start = el.selectionStart ?? value.length
    const end = el.selectionEnd ?? value.length
    const next = `${value.slice(0, start)}${snippet}${value.slice(end)}`
    onChange(next)
    const nextPos = start + snippet.length
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(nextPos, nextPos)
    })
  }

  const handleTextareaChange = (e: ChangeEvent<HTMLTextAreaElement>) => {
    const nextValue = e.target.value
    const cursor = e.target.selectionStart ?? nextValue.length
    onChange(nextValue)

    if (!enableMentions || !onMentionIdsChange) return
    const match = detectTrailingAtQuery(nextValue, cursor)
    if (match) {
      setInlineAtRange({ start: match.start, end: cursor })
      setAtSearch(match.query)
      if (!atPopoverOpen) {
        setAtPopoverOpen(true)
        onMentionMenuOpenChange?.(true)
      }
    } else if (inlineAtRange) {
      setMentionOpen(false)
      setAtSearch("")
    }
  }

  const handleSelectMention = (id: string) => {
    if (!onMentionIdsChange) return
    if (inlineAtRange) {
      const nextText = `${value.slice(0, inlineAtRange.start)}${value.slice(inlineAtRange.end)}`
      onChange(nextText)
    }
    if (!mentionIds.includes(id)) {
      onMentionIdsChange([...mentionIds, id])
    }
    setAtSearch("")
    setMentionOpen(false)
    requestAnimationFrame(() => {
      textareaRef.current?.focus()
    })
  }

  const handleRemoveMention = (id: string) => {
    onMentionIdsChange?.(mentionIds.filter((item) => item !== id))
  }

  const handlePaste = async (e: ClipboardEvent<HTMLTextAreaElement>) => {
    if (!onImageChange || disabled) return
    const items = Array.from(e.clipboardData?.items ?? [])
    const imageItem = items.find((item) => item.type.startsWith("image/"))
    if (!imageItem) return
    const file = imageItem.getAsFile()
    if (!file) return
    e.preventDefault()
    try {
      const encoded = await readQqImageFileAsBase64(file)
      onImageChange(encoded)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handlePickImageFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ""
    if (!file || !onImageChange) return
    try {
      const encoded = await readQqImageFileAsBase64(file)
      onImageChange(encoded)
      setImageUrlInput("")
      setImagePopoverOpen(false)
    } catch (error) {
      toast.error(describeError(error))
    }
  }

  const handleConfirmImageUrl = () => {
    if (!onImageChange) return
    const trimmed = imageUrlInput.trim()
    if (!isQqHttpImageUrl(trimmed)) {
      toast.error("请输入有效的 http:// 或 https:// 图片链接")
      return
    }
    onImageChange({
      source: trimmed,
      previewUrl: trimmed,
      label: trimmed,
    })
    setImageUrlInput("")
    setImagePopoverOpen(false)
  }

  const hasAttachments = Boolean(replyTo || mentionIds.length > 0 || image)
  const canSend =
    !disabled && !sending && (Boolean(value.trim()) || Boolean(image))
  const imageUrlId = `${idPrefix}-img-url`

  return (
    <div className="flex min-w-0 shrink-0 flex-col gap-1.5 rounded-md border bg-background p-2">
      {topSlot}
      {hasAttachments ? (
        <div className="flex flex-col gap-1.5">
          {replyTo ? (
            <div className="flex min-w-0 items-center gap-2 rounded-md border-l-2 border-primary bg-subtle/40 px-2 py-1 text-xs">
              <Reply className="size-3.5 shrink-0 text-primary" />
              <span className="min-w-0 flex-1 truncate">
                <span className="font-medium">回复 {replyTo.senderName}</span>
                <span className="text-muted-foreground">
                  ：{replyTo.text.slice(0, 60)}
                  {replyTo.text.length > 60 ? "…" : ""}
                </span>
              </span>
              {onClearReply ? (
                <button
                  type="button"
                  aria-label="取消引用"
                  className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
                  onClick={onClearReply}
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </div>
          ) : null}

          {mentionIds.length > 0 || image ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {mentionIds.map((id) => (
                <Badge key={id} variant="secondary" className="gap-1 pr-1">
                  <AtSign className="size-3 shrink-0" />
                  <span>
                    {id === "all"
                      ? "全体成员"
                      : (candidateNameMap.get(id) ?? id)}
                  </span>
                  <button
                    type="button"
                    aria-label={`移除 @${id}`}
                    className="ml-0.5 rounded hover:bg-background/70"
                    onClick={() => handleRemoveMention(id)}
                  >
                    <X className="size-3" />
                  </button>
                </Badge>
              ))}

              {image ? (
                <div className="flex max-w-full items-center gap-2 rounded-md border bg-subtle/30 p-1 pr-1.5 text-xs">
                  <img
                    src={image.previewUrl}
                    alt="待发送图片预览"
                    referrerPolicy="no-referrer"
                    className="size-10 shrink-0 rounded object-cover"
                  />
                  <span className="max-w-[160px] truncate text-muted-foreground">
                    {image.label}
                  </span>
                  {onImageChange ? (
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      className="size-6 shrink-0"
                      aria-label="移除待发送图片"
                      onClick={() => onImageChange(null)}
                    >
                      <X className="size-3.5" />
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      <Textarea
        ref={textareaRef}
        rows={2}
        disabled={disabled}
        value={value}
        placeholder={placeholder}
        className="resize-none border-0 bg-transparent px-1 py-1 shadow-none focus-visible:ring-0"
        onChange={handleTextareaChange}
        onPaste={(e) => void handlePaste(e)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && atPopoverOpen) {
            setMentionOpen(false)
            return
          }
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            e.preventDefault()
            if (canSend) {
              void onSend()
            }
          }
        }}
      />

      <div className="flex flex-wrap items-center justify-between gap-1.5 border-t pt-1.5">
        <div className="flex shrink-0 items-center gap-1">
          {enableEmoji ? (
            <Popover open={emojiOpen} onOpenChange={setEmojiOpen}>
              <PopoverTrigger
                render={
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="插入表情"
                    title="表情"
                    disabled={disabled}
                  />
                }
              >
                <Smile />
              </PopoverTrigger>
              <PopoverContent align="start" className="w-72">
                <PopoverHeader>
                  <PopoverTitle>选择表情</PopoverTitle>
                </PopoverHeader>
                <div className="grid grid-cols-8 gap-1">
                  {QQ_COMMON_EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      aria-label={`表情 ${emoji}`}
                      className="flex size-7 items-center justify-center rounded text-base transition-colors hover:bg-accent"
                      onClick={() => {
                        insertTextAtCursor(emoji)
                        setEmojiOpen(false)
                      }}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
          ) : null}

          {onImageChange ? (
            enableImageUrl ? (
              <Popover
                open={imagePopoverOpen}
                onOpenChange={setImagePopoverOpen}
              >
                <PopoverTrigger
                  render={
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label="添加图片"
                      title="发送图片（也支持直接粘贴图片）"
                      disabled={disabled}
                    />
                  }
                >
                  <ImagePlus />
                </PopoverTrigger>
                <PopoverContent align="start" className="w-72">
                  <PopoverHeader>
                    <PopoverTitle>添加图片</PopoverTitle>
                  </PopoverHeader>
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={imageUrlId}>图片链接（HTTP/HTTPS）</Label>
                      <div className="flex items-center gap-1.5">
                        <Input
                          id={imageUrlId}
                          className="min-w-0 flex-1 font-mono"
                          value={imageUrlInput}
                          placeholder="https://example.com/pic.jpg"
                          onChange={(e) => setImageUrlInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleConfirmImageUrl()
                          }}
                        />
                        <Button size="sm" onClick={handleConfirmImageUrl}>
                          确定
                        </Button>
                      </div>
                    </div>
                    <input
                      ref={imageFileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => void handlePickImageFile(e)}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => imageFileInputRef.current?.click()}
                    >
                      <Upload />
                      选择本地图片（≤ 5 MB）
                    </Button>
                    <p className="text-[11px] text-muted-foreground">
                      也可以直接在输入框 Ctrl/Cmd + V 粘贴截图。
                    </p>
                  </div>
                </PopoverContent>
              </Popover>
            ) : (
              <>
                <input
                  ref={imageFileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => void handlePickImageFile(e)}
                />
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="添加图片"
                  title="选择或粘贴本地图片（≤ 5 MB）"
                  disabled={disabled}
                  onClick={() => imageFileInputRef.current?.click()}
                >
                  <ImagePlus />
                </Button>
              </>
            )
          ) : null}

          {enableMentions && onMentionIdsChange ? (
            <Popover open={atPopoverOpen} onOpenChange={setMentionOpen}>
              <PopoverTrigger
                render={
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="@ 群成员"
                    title="@ 成员（也可在输入框键入 @）"
                    disabled={disabled}
                  />
                }
              >
                <AtSign />
              </PopoverTrigger>
              <PopoverContent
                align="start"
                className="w-72"
                initialFocus={false}
              >
                <PopoverHeader>
                  <PopoverTitle>选择要 @ 的成员</PopoverTitle>
                </PopoverHeader>
                <div className="flex flex-col gap-2">
                  <Input
                    aria-label="搜索 @ 成员"
                    value={atSearch}
                    placeholder="搜索昵称 / 名片 / QQ…"
                    onChange={(e) => setAtSearch(e.target.value)}
                  />
                  <Button
                    size="sm"
                    variant={
                      mentionIds.includes("all") ? "secondary" : "outline"
                    }
                    className="justify-start"
                    onClick={() => handleSelectMention("all")}
                  >
                    <AtSign />
                    全体成员
                  </Button>
                  <div className="flex max-h-56 flex-col gap-1 overflow-y-auto">
                    {mentionsLoading ? (
                      <Skeleton className="h-20" />
                    ) : filteredCandidates.length === 0 ? (
                      <p className="py-3 text-center text-xs text-muted-foreground">
                        无匹配成员
                      </p>
                    ) : (
                      filteredCandidates.slice(0, 80).map((item) => {
                        const checked = mentionIds.includes(item.id)
                        return (
                          <Button
                            key={item.id}
                            size="sm"
                            variant={checked ? "secondary" : "ghost"}
                            className="justify-start"
                            onClick={() => handleSelectMention(item.id)}
                          >
                            <QqAvatar
                              src={item.avatarUrl}
                              name={item.name}
                              fallbackText={item.id}
                              size="sm"
                            />
                            <span className="truncate">{item.name}</span>
                            <span className="ml-auto font-mono text-[11px] text-muted-foreground">
                              {item.subtitle ?? item.id}
                            </span>
                          </Button>
                        )
                      })
                    )}
                  </div>
                </div>
              </PopoverContent>
            </Popover>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-1.5">
          {extraActions}
          {sendContext ? (
            <div
              title={`发送身份：${sendContext.senderName} → 发送对象：${sendContext.targetLabel}`}
              className="flex max-w-full min-w-0 items-center gap-1.5 rounded-md border bg-subtle/40 px-2 py-1 text-[11px] text-muted-foreground"
            >
              <QqAvatar
                src={sendContext.senderAvatar}
                name={sendContext.senderName}
                fallbackText={sendContext.senderFallbackText}
                fallbackIcon={sendContext.senderFallbackIcon}
                size="sm"
                className="size-4 text-[9px]"
              />
              <span className="max-w-28 shrink-0 truncate font-medium text-foreground">
                {sendContext.senderName}
              </span>
              <ArrowRight
                className="size-3 shrink-0 opacity-60"
                aria-hidden="true"
              />
              <span className="min-w-0 truncate font-medium text-foreground">
                {sendContext.targetLabel}
              </span>
            </div>
          ) : null}
          <Button
            size="sm"
            className="shrink-0"
            disabled={!canSend}
            onClick={() => void onSend()}
          >
            {sending ? <Loader2 className="animate-spin" /> : <Send />}
            发送
          </Button>
        </div>
      </div>
    </div>
  )
}
