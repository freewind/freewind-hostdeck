import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import { Input } from "@freewind-ui/primitives/input"
import { Label } from "@freewind-ui/primitives/label"
import { Textarea } from "@freewind-ui/primitives/textarea"
import type { AiGroupMeme } from "@shared/api-contract"
import { Pencil, Send, Sparkles, Trash2, Upload, X } from "lucide-react"
import { type ChangeEvent, useEffect, useState } from "react"
import { toast } from "sonner"
import {
  useAnalyzeAiGroupMeme,
  useCreateAiGroupMeme,
  useDeleteAiGroupMeme,
  useUpdateAiGroupMeme,
} from "./queries"

type MemePickerDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  memes: AiGroupMeme[]
  onSelectForSend: (meme: AiGroupMeme) => void
}

const SUPPORTED_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
])

type DraftUpload = {
  dataUrl: string
  mime: "image/png" | "image/jpeg" | "image/gif" | "image/webp"
  label: string
  description: string
  tagsText: string
  modelLabel?: string
}

const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ""))
    reader.onerror = () => reject(new Error("读取图片失败"))
    reader.readAsDataURL(file)
  })

const parseTags = (text: string): string[] =>
  text
    .split(/[,，\s/]+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 12)

export const MemePickerDialog = ({
  open,
  onOpenChange,
  memes,
  onSelectForSend,
}: MemePickerDialogProps) => {
  const [search, setSearch] = useState("")
  const [draft, setDraft] = useState<DraftUpload | null>(null)
  const [editing, setEditing] = useState<AiGroupMeme | null>(null)
  const [editLabel, setEditLabel] = useState("")
  const [editDesc, setEditDesc] = useState("")
  const [editTags, setEditTags] = useState("")

  const analyzeMutation = useAnalyzeAiGroupMeme()
  const createMutation = useCreateAiGroupMeme()
  const updateMutation = useUpdateAiGroupMeme()
  const deleteMutation = useDeleteAiGroupMeme()

  const handleIncomingFile = async (file: File) => {
    if (!SUPPORTED_MIMES.has(file.type)) {
      toast.error("只支持 PNG / JPG / GIF / WEBP 图片")
      return
    }
    const dataUrl = await readFileAsDataUrl(file)
    const mime = file.type as DraftUpload["mime"]
    const fallbackLabel =
      file.name.replace(/\.[^.]+$/, "").slice(0, 16) || "新梗图"
    setDraft({
      dataUrl,
      mime,
      label: fallbackLabel,
      description: "",
      tagsText: "",
    })
    // 上传后自动触发 AI 识图填描述，用户可直接微调或保存。
    try {
      const analyzed = await analyzeMutation.mutateAsync({
        data: dataUrl,
        mime,
      })
      setDraft((prev) =>
        prev && prev.dataUrl === dataUrl
          ? {
              ...prev,
              label: analyzed.label,
              description: analyzed.description,
              tagsText: analyzed.tags.join(" "),
              modelLabel: analyzed.modelLabel,
            }
          : prev
      )
      toast.success("AI 已识别梗图内容并填好描述")
    } catch (error) {
      toast.error(
        `自动识图失败，可手动填描述：${
          error instanceof Error ? error.message : String(error)
        }`
      )
    }
  }

  useEffect(() => {
    if (!open) return
    const onPaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items
      if (!items) return
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile()
          if (file) {
            void handleIncomingFile(file)
            break
          }
        }
      }
    }
    window.addEventListener("paste", onPaste)
    return () => window.removeEventListener("paste", onPaste)
  })

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (file) void handleIncomingFile(file)
  }

  const handleReAnalyzeDraft = async () => {
    if (!draft) return
    try {
      const analyzed = await analyzeMutation.mutateAsync({
        data: draft.dataUrl,
        mime: draft.mime,
      })
      setDraft({
        ...draft,
        label: analyzed.label,
        description: analyzed.description,
        tagsText: analyzed.tags.join(" "),
        modelLabel: analyzed.modelLabel,
      })
      toast.success("已重新识别梗图")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "识图失败")
    }
  }

  const handleSaveDraft = async () => {
    if (!draft?.label.trim()) {
      toast.error("请先填一个梗图短名")
      return
    }
    try {
      await createMutation.mutateAsync({
        label: draft.label.trim(),
        description: draft.description.trim(),
        tags: parseTags(draft.tagsText),
        data: draft.dataUrl,
        mime: draft.mime,
      })
      toast.success("梗图已入库，群友现在就能按描述选用")
      setDraft(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "保存梗图失败")
    }
  }

  const startEdit = (meme: AiGroupMeme) => {
    setEditing(meme)
    setEditLabel(meme.label)
    setEditDesc(meme.description)
    setEditTags(meme.tags.join(" "))
  }

  const handleSaveEdit = async () => {
    if (!editing || !editLabel.trim()) return
    try {
      await updateMutation.mutateAsync({
        memeId: editing.id,
        input: {
          label: editLabel.trim(),
          description: editDesc.trim(),
          tags: parseTags(editTags),
        },
      })
      toast.success("梗图描述已更新")
      setEditing(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "更新失败")
    }
  }

  const handleDelete = async (meme: AiGroupMeme) => {
    try {
      await deleteMutation.mutateAsync(meme.id)
      toast.success(`已删除「${meme.label}」`)
      if (editing?.id === meme.id) setEditing(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "删除失败")
    }
  }

  const kw = search.trim().toLowerCase()
  const filtered = kw
    ? memes.filter(
        (m) =>
          m.label.toLowerCase().includes(kw) ||
          m.description.toLowerCase().includes(kw) ||
          m.tags.some((t) => t.toLowerCase().includes(kw))
      )
    : memes

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] max-w-2xl flex-col gap-3 overflow-hidden">
        <DialogHeader>
          <DialogTitle>群聊梗图库（{memes.length}）</DialogTitle>
          <DialogDescription>
            上传或直接 Ctrl+V 粘贴图片，AI
            会自动识图生成描述与标签；点击图片即可直接发送。
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜梗图名称、描述或标签…"
            className="min-w-0 flex-1"
          />
          <Label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border bg-secondary px-3 py-1.5 text-xs font-medium text-secondary-foreground hover:bg-secondary/80">
            <Upload className="h-3.5 w-3.5" />
            上传新梗图
            <input
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp"
              onChange={handleFileChange}
              className="hidden"
            />
          </Label>
        </div>

        {draft ? (
          <div className="flex flex-col gap-3 rounded-lg border bg-muted/40 p-3 md:flex-row">
            <img
              src={draft.dataUrl}
              alt="待上传梗图"
              className="h-28 w-28 shrink-0 rounded-md border bg-background object-contain"
            />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <Input
                  value={draft.label}
                  onChange={(e) =>
                    setDraft({ ...draft, label: e.target.value })
                  }
                  placeholder="梗图短名（2-6字）"
                />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={analyzeMutation.isPending}
                  onClick={() => void handleReAnalyzeDraft()}
                >
                  <Sparkles className="mr-1 h-3.5 w-3.5" />
                  {analyzeMutation.isPending ? "识图中…" : "AI 识图"}
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="取消上传"
                  onClick={() => setDraft(null)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
              <Textarea
                value={draft.description}
                onChange={(e) =>
                  setDraft({ ...draft, description: e.target.value })
                }
                rows={2}
                placeholder="描述这张图里是什么、群里什么场景适合甩它…"
              />
              <div className="flex items-center gap-2">
                <Input
                  value={draft.tagsText}
                  onChange={(e) =>
                    setDraft({ ...draft, tagsText: e.target.value })
                  }
                  placeholder="标签（空格或逗号分隔）"
                  className="flex-1"
                />
                <Button
                  size="sm"
                  disabled={createMutation.isPending}
                  onClick={() => void handleSaveDraft()}
                >
                  {createMutation.isPending ? "保存中…" : "入库"}
                </Button>
              </div>
              {draft.modelLabel ? (
                <div className="text-[11px] text-muted-foreground">
                  由 {draft.modelLabel} 自动识别，可直接修改后再入库
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {editing ? (
          <div className="flex flex-col gap-2 rounded-lg border bg-muted/40 p-3">
            <div className="flex items-center justify-between text-xs font-medium">
              <span>编辑「{editing.label}」描述</span>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="关闭编辑"
                onClick={() => setEditing(null)}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
            <Input
              value={editLabel}
              onChange={(e) => setEditLabel(e.target.value)}
              placeholder="梗图短名"
            />
            <Textarea
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              rows={2}
              placeholder="适用场景描述（AI 会据此决定什么时候选用）"
            />
            <div className="flex items-center gap-2">
              <Input
                value={editTags}
                onChange={(e) => setEditTags(e.target.value)}
                placeholder="标签（空格分隔）"
                className="flex-1"
              />
              <Button
                size="sm"
                disabled={updateMutation.isPending}
                onClick={() => void handleSaveEdit()}
              >
                保存
              </Button>
            </div>
          </div>
        ) : null}

        <div className="grid flex-1 grid-cols-2 gap-2.5 overflow-y-auto pr-1 md:grid-cols-3">
          {filtered.map((meme) => (
            <div
              key={meme.id}
              className="group flex flex-col gap-1.5 rounded-lg border bg-card p-2"
            >
              <button
                type="button"
                onClick={() => {
                  onSelectForSend(meme)
                  onOpenChange(false)
                }}
                className="relative flex h-24 items-center justify-center overflow-hidden rounded-md bg-muted/40 transition-colors hover:bg-muted"
                title="点击发送这张梗图"
              >
                <img
                  src={meme.fileUrl}
                  alt={meme.label}
                  className="max-h-24 max-w-full object-contain"
                />
                <span className="absolute right-1 bottom-1 inline-flex items-center rounded bg-background/90 px-1 py-0.5 text-[10px] opacity-0 transition-opacity group-hover:opacity-100">
                  <Send className="mr-0.5 h-2.5 w-2.5" /> 发
                </span>
              </button>
              <div className="flex items-center justify-between gap-1">
                <span className="truncate text-xs font-medium">
                  {meme.label}
                </span>
                <div className="flex shrink-0 items-center gap-0.5">
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    className="h-6 w-6"
                    aria-label={`编辑 ${meme.label}`}
                    onClick={() => startEdit(meme)}
                  >
                    <Pencil className="h-3 w-3" />
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    className="h-6 w-6 text-destructive"
                    aria-label={`删除 ${meme.label}`}
                    onClick={() => void handleDelete(meme)}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              </div>
              {meme.description ? (
                <p className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                  {meme.description}
                </p>
              ) : null}
              {meme.tags.length > 0 ? (
                <div className="flex flex-wrap gap-1">
                  {meme.tags.slice(0, 3).map((tag) => (
                    <Badge
                      key={tag}
                      variant="secondary"
                      className="px-1 py-0 text-[10px]"
                    >
                      {tag}
                    </Badge>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
