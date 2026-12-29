import { Button } from "@freewind-ui/primitives/button"
import { Label } from "@freewind-ui/primitives/label"
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@freewind-ui/primitives/popover"
import { Textarea } from "@freewind-ui/primitives/textarea"
import type { NapcatChatType } from "@shared/api-contract"
import { describeError } from "@shared/format"
import { Loader2, RefreshCw, Sparkles } from "lucide-react"
import { useState } from "react"
import { useGenerateNapcatAiReply } from "./queries"

const MAX_EXCLUDE_CANDIDATES = 30

type NapcatAiSuggestPopoverProps = {
  instanceName: string
  hostId?: string
  type: NapcatChatType
  targetId: string
  disabled: boolean
  onSelectCandidate: (text: string) => void
}

/**
 * 聊天栏下方的「AI 生成」浮层：
 * 支持填写可选参考材料，结合当前上下文一次生成 3 个候选回复；
 * 点击任意候选填入发送框（不自动发送），点击「换一批」保留参考材料并排除已展示候选。
 */
export const NapcatAiSuggestPopover = ({
  instanceName,
  hostId,
  type,
  targetId,
  disabled,
  onSelectCandidate,
}: NapcatAiSuggestPopoverProps) => {
  const [open, setOpen] = useState(false)
  const [referenceMaterial, setReferenceMaterial] = useState("")
  const [candidates, setCandidates] = useState<string[]>([])
  const [seenCandidates, setSeenCandidates] = useState<string[]>([])
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [lastModelId, setLastModelId] = useState<string | null>(null)

  const mutation = useGenerateNapcatAiReply(instanceName, hostId)
  const refInputId = `napcat-ai-ref-${hostId ? `${hostId}-` : ""}${instanceName}-${type}-${targetId}`

  const handleGenerate = async (isRegenerate: boolean) => {
    setErrorMessage(null)
    const excludeCandidates = isRegenerate
      ? seenCandidates.slice(-MAX_EXCLUDE_CANDIDATES)
      : []
    try {
      const res = await mutation.mutateAsync({
        type,
        targetId,
        referenceMaterial: referenceMaterial.trim(),
        excludeCandidates,
      })
      setCandidates(res.candidates)
      setLastModelId(res.modelId)
      setSeenCandidates((prev) => {
        const next = isRegenerate ? [...prev] : []
        for (const item of res.candidates) {
          if (!next.includes(item)) next.push(item)
        }
        return next.slice(-MAX_EXCLUDE_CANDIDATES)
      })
    } catch (error) {
      setErrorMessage(describeError(error))
    }
  }

  const hasCandidates = candidates.length > 0

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button size="sm" variant="outline" disabled={disabled} />}
      >
        <Sparkles />
        AI 生成
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        className="flex w-[min(22rem,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] flex-col gap-2.5 p-3"
      >
        <PopoverHeader>
          <PopoverTitle className="flex items-center gap-1.5 text-sm">
            <Sparkles className="size-3.5 shrink-0" />
            <span>AI 生成候选回复</span>
            {lastModelId ? (
              <span className="ml-auto truncate font-mono text-[10px] font-normal text-muted-foreground">
                {lastModelId}
              </span>
            ) : null}
          </PopoverTitle>
        </PopoverHeader>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={refInputId} className="text-xs">
            参考材料（可选）
          </Label>
          <Textarea
            id={refInputId}
            rows={3}
            value={referenceMaterial}
            placeholder="粘贴要参考的信息、要点或背景；留空则仅结合最近聊天上下文生成…"
            disabled={mutation.isPending}
            onChange={(e) => setReferenceMaterial(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault()
                if (!mutation.isPending) {
                  void handleGenerate(hasCandidates)
                }
              }
            }}
          />
        </div>

        <div className="flex items-center justify-end gap-1.5">
          <Button
            size="sm"
            variant={hasCandidates ? "outline" : "default"}
            disabled={mutation.isPending || disabled}
            onClick={() => void handleGenerate(hasCandidates)}
          >
            {mutation.isPending ? (
              <Loader2 className="animate-spin" />
            ) : hasCandidates ? (
              <RefreshCw />
            ) : (
              <Sparkles />
            )}
            {hasCandidates ? "换一批" : "生成 3 个候选"}
          </Button>
        </div>

        {errorMessage ? (
          <p className="text-xs break-words text-destructive">{errorMessage}</p>
        ) : null}

        {hasCandidates ? (
          <div className="flex max-h-60 flex-col gap-1.5 overflow-y-auto">
            <p className="text-[11px] text-muted-foreground">
              点击任意候选填入发送框（不会自动发送）
            </p>
            {candidates.map((text) => (
              <button
                key={text}
                type="button"
                className="w-full rounded-md border bg-background px-2.5 py-2 text-left text-xs leading-relaxed break-words whitespace-pre-wrap transition-colors hover:border-primary/50 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                onClick={() => {
                  onSelectCandidate(text)
                  setOpen(false)
                }}
              >
                {text}
              </button>
            ))}
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}
