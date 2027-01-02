import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import { Textarea } from "@freewind-ui/primitives/textarea"
import { downloadFileUrl, previewFileUrl } from "@shared/client-api"
import { formatBytes, formatTimestamp } from "@shared/format"
import { RecycleActionButton } from "@web/components/custom/RecycleActionButton"
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FolderOpen,
  Pencil,
  Save,
} from "lucide-react"
import { useEffect, useState } from "react"
import { getKindLabel, getPreviewKind } from "./domain"
import { FileKindIcon } from "./FileKindIcon"
import {
  useFinderDirTopChildrenQuery,
  useFinderTextContentQuery,
} from "./queries"
import type { FinderItem } from "./types"

type Props = {
  item: FinderItem | null
  hasPrev: boolean
  hasNext: boolean
  saving: boolean
  onClose: () => void
  onPrev: () => void
  onNext: () => void
  onOpenDirectory: (path: string) => void
  onSaveText: (path: string, content: string) => Promise<void>
  onDelete?: (item: FinderItem, permanent?: boolean) => void
}

export const QuickLookDialog = ({
  item,
  hasPrev,
  hasNext,
  saving,
  onClose,
  onPrev,
  onNext,
  onOpenDirectory,
  onSaveText,
  onDelete,
}: Props) => {
  const previewKind = item ? getPreviewKind(item) : "other"
  const [editingPath, setEditingPath] = useState<string | null>(null)
  const [draft, setDraft] = useState("")
  const editing = Boolean(item && editingPath === item.path)

  const textQuery = useFinderTextContentQuery(
    item?.path ?? null,
    Boolean(item && previewKind === "text")
  )
  const dirTopQuery = useFinderDirTopChildrenQuery(
    item?.path ?? null,
    Boolean(item && item.kind === "dir")
  )

  useEffect(() => {
    if (!item || editing) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft" && hasPrev) {
        event.preventDefault()
        onPrev()
      } else if (event.key === "ArrowRight" && hasNext) {
        event.preventDefault()
        onNext()
      } else if (event.key === " ") {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [item, editing, hasPrev, hasNext, onPrev, onNext, onClose])

  if (!item) return null

  const maxChildSize = Math.max(
    1,
    ...(dirTopQuery.data ?? []).map((c) => c.size)
  )

  return (
    <Dialog open={Boolean(item)} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="flex max-h-[88vh] flex-col gap-3 sm:max-w-4xl">
        <DialogHeader className="flex-row items-center justify-between gap-2 space-y-0 pr-6">
          <div className="flex min-w-0 items-center gap-2">
            <FileKindIcon item={item} className="size-5" />
            <DialogTitle className="truncate text-base">
              {item.name}
            </DialogTitle>
            <Badge variant="secondary" className="shrink-0 text-[11px]">
              {getKindLabel(item)}
            </Badge>
            <span className="hidden shrink-0 font-mono text-xs text-muted-foreground sm:inline">
              {formatBytes(item.size)}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              disabled={!hasPrev}
              onClick={onPrev}
              aria-label="上一项"
            >
              <ChevronLeft className="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              disabled={!hasNext}
              onClick={onNext}
              aria-label="下一项"
            >
              <ChevronRight className="size-3.5" />
            </Button>
            {previewKind === "text" && textQuery.data ? (
              editing ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={saving}
                  onClick={async () => {
                    await onSaveText(item.path, draft)
                    setEditingPath(null)
                  }}
                  className="gap-1"
                >
                  <Save className="size-3" />
                  {saving ? "保存中…" : "保存"}
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setDraft(textQuery.data?.content ?? "")
                    setEditingPath(item.path)
                  }}
                  className="gap-1"
                >
                  <Pencil className="size-3" />
                  编辑
                </Button>
              )
            ) : null}
            {item.kind === "dir" ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  onOpenDirectory(item.path)
                  onClose()
                }}
                className="gap-1"
              >
                <FolderOpen className="size-3" />
                进入目录
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  render={
                    <a
                      href={previewFileUrl(item.path)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink className="size-3" />
                    </a>
                  }
                  title="新标签页打开"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  render={
                    <a href={downloadFileUrl(item.path)} download={item.name}>
                      <Download className="size-3" />
                      下载
                    </a>
                  }
                />
              </>
            )}
            {onDelete ? (
              <RecycleActionButton
                size="sm"
                variant="outline"
                onRecycle={() => onDelete(item, false)}
                onPermanentDelete={() => onDelete(item, true)}
              />
            ) : null}
          </div>
        </DialogHeader>

        {/* 路径提示 */}
        <div className="truncate font-mono text-[11px] text-muted-foreground">
          {item.path}
        </div>

        {/* 预览主体 */}
        <div className="min-h-[320px] flex-1 overflow-auto rounded-lg border bg-subtle/25 p-3">
          {previewKind === "image" ? (
            <div className="flex h-full min-h-[320px] items-center justify-center">
              <img
                src={previewFileUrl(item.path)}
                alt={item.name}
                className="max-h-[65vh] max-w-full rounded object-contain"
              />
            </div>
          ) : previewKind === "video" ? (
            <div className="flex h-full min-h-[320px] items-center justify-center rounded bg-black/90">
              <video
                key={item.path}
                src={previewFileUrl(item.path)}
                controls
                autoPlay={false}
                className="max-h-[65vh] w-full"
              >
                <track kind="captions" />
              </video>
            </div>
          ) : previewKind === "audio" ? (
            <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-4">
              <FileKindIcon item={item} className="size-16" />
              <audio
                key={item.path}
                src={previewFileUrl(item.path)}
                controls
                className="w-full max-w-md"
              >
                <track kind="captions" />
              </audio>
            </div>
          ) : previewKind === "pdf" ? (
            <iframe
              src={previewFileUrl(item.path)}
              title={item.name}
              className="h-[65vh] w-full rounded border-0 bg-white"
            />
          ) : previewKind === "text" ? (
            textQuery.isLoading ? (
              <div className="py-12 text-center text-xs text-muted-foreground">
                正在读取文件内容…
              </div>
            ) : textQuery.isError ? (
              <div className="py-12 text-center text-xs text-destructive">
                无法读取文本内容（可能超过 2 MB 或非 UTF-8 文本）
              </div>
            ) : editing ? (
              <Textarea
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                className="min-h-[55vh] font-mono text-xs leading-relaxed"
              />
            ) : (
              <pre className="max-h-[62vh] overflow-auto whitespace-pre-wrap break-all font-mono text-xs leading-relaxed">
                {textQuery.data?.content ?? ""}
              </pre>
            )
          ) : item.kind === "dir" ? (
            <div className="flex flex-col gap-4 p-2">
              <div className="flex flex-wrap items-center gap-4">
                <FileKindIcon item={item} className="size-14" />
                <div>
                  <div className="text-base font-semibold">{item.name}</div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    递归大小：{formatBytes(item.size)}
                    {item.allocatedSize !== null
                      ? ` · 占用 ${formatBytes(item.allocatedSize)}`
                      : ""}
                    {item.fileCount !== null
                      ? ` · ${item.fileCount.toLocaleString()} 文件 / ${(item.dirCount ?? 0).toLocaleString()} 目录`
                      : ""}
                  </div>
                </div>
              </div>
              {(dirTopQuery.data?.length ?? 0) > 0 ? (
                <div className="space-y-2">
                  <div className="text-xs font-medium text-muted-foreground">
                    最大子项分布
                  </div>
                  {(dirTopQuery.data ?? []).map((child) => {
                    const pct = Math.max(
                      3,
                      Math.round((child.size / maxChildSize) * 100)
                    )
                    return (
                      <div
                        key={child.path}
                        className="rounded-md border bg-background p-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex min-w-0 items-center gap-2">
                            <FileKindIcon item={child} className="size-4" />
                            <span className="truncate font-medium">
                              {child.name}
                            </span>
                          </span>
                          <span className="shrink-0 font-mono text-muted-foreground">
                            {formatBytes(child.size)}
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-subtle">
                          <div
                            className="h-full rounded-full bg-sky-500"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    )
                  })}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="flex min-h-[260px] flex-col items-center justify-center gap-3 text-center">
              <FileKindIcon item={item} className="size-16" />
              <div className="text-sm font-medium">{item.name}</div>
              <div className="text-xs text-muted-foreground">
                {getKindLabel(item)} · {formatBytes(item.size)} · 修改于{" "}
                {item.modified > 0 ? formatTimestamp(item.modified) : "—"}
              </div>
              <p className="text-xs text-muted-foreground">
                浏览器不支持直接播放此格式，可下载到本地查看。
              </p>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                render={
                  <a href={downloadFileUrl(item.path)} download={item.name}>
                    <Download className="mr-1.5 size-4" />
                    下载此文件
                  </a>
                }
              />
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
