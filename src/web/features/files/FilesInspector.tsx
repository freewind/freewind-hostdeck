import { downloadFileUrl, previewFileUrl } from "@shared/client-api"
import { formatBytes, formatTimestamp } from "@shared/format"
import { RecycleActionButton } from "@web/components/custom/RecycleActionButton"
import { Badge } from "@web/components/ui/badge"
import { Button } from "@web/components/ui/button"
import { ScrollArea } from "@web/components/ui/scroll-area"
import { Separator } from "@web/components/ui/separator"
import { cn } from "@web/lib/utils"
import {
  Check,
  Copy,
  Download,
  Eye,
  FolderHeart,
  FolderInput,
  FolderOpen,
  Pencil,
  RefreshCw,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { FINDER_TAGS, getKindLabel, getPreviewKind } from "./domain"
import { FileKindIcon } from "./FileKindIcon"
import {
  useFinderDirTopChildrenQuery,
  useFinderTextContentQuery,
} from "./queries"
import type { FinderItem, FinderTagColor } from "./types"

type Props = {
  item: FinderItem | null
  selectedCount: number
  selectedTotalSize: number
  tags: FinderTagColor[]
  isFavorite: boolean
  onQuickLook: (item: FinderItem) => void
  onOpen: (item: FinderItem) => void
  onRevealParent: (item: FinderItem) => void
  onRename: (item: FinderItem) => void
  onDelete: (item: FinderItem, permanent?: boolean) => void
  onMove: (item: FinderItem) => void
  onToggleFavorite: (item: FinderItem) => void
  onUpdateDirIndex?: (item: FinderItem) => void
  updatingDirIndex?: boolean
  onToggleTag: (path: string, color: FinderTagColor) => void
}

export const FilesInspector = ({
  item,
  selectedCount,
  selectedTotalSize,
  tags,
  isFavorite,
  onQuickLook,
  onOpen,
  onRevealParent,
  onRename,
  onDelete,
  onMove,
  onToggleFavorite,
  onUpdateDirIndex,
  updatingDirIndex,
  onToggleTag,
}: Props) => {
  const [copied, setCopied] = useState(false)
  const previewKind = item ? getPreviewKind(item) : "other"

  const textQuery = useFinderTextContentQuery(
    item?.path ?? null,
    Boolean(item && previewKind === "text" && item.size <= 512 * 1024)
  )
  const dirTopQuery = useFinderDirTopChildrenQuery(
    item?.path ?? null,
    Boolean(item && item.kind === "dir")
  )

  if (!item) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-4 text-center text-xs text-muted-foreground">
        {selectedCount > 1 ? (
          <>
            <div className="text-base font-semibold text-foreground">
              已选中 {selectedCount} 项
            </div>
            <div className="mt-1">总大小：{formatBytes(selectedTotalSize)}</div>
          </>
        ) : (
          <div>选中文件或文件夹以查看详情与实时预览</div>
        )}
      </div>
    )
  }

  const copyPath = async () => {
    try {
      await navigator.clipboard.writeText(item.path)
      setCopied(true)
      toast.success("已复制路径")
      setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error("复制路径失败")
    }
  }

  const maxChildSize = Math.max(
    1,
    ...(dirTopQuery.data ?? []).map((c) => c.size)
  )

  return (
    <ScrollArea className="h-full">
      <div className="flex flex-col gap-3 p-3 text-xs">
        {/* 预览区 */}
        <div className="flex min-h-36 flex-col items-center justify-center overflow-hidden rounded-lg border bg-muted/30 p-2">
          {previewKind === "image" ? (
            <img
              src={previewFileUrl(item.path)}
              alt={item.name}
              className="max-h-48 w-full rounded object-contain"
              loading="lazy"
            />
          ) : previewKind === "video" ? (
            <video
              key={item.path}
              src={previewFileUrl(item.path)}
              controls
              preload="metadata"
              className="max-h-48 w-full rounded bg-black"
            >
              <track kind="captions" />
            </video>
          ) : previewKind === "audio" ? (
            <div className="flex w-full flex-col items-center gap-2 py-3">
              <FileKindIcon item={item} className="size-10" />
              <audio
                key={item.path}
                src={previewFileUrl(item.path)}
                controls
                preload="metadata"
                className="w-full"
              >
                <track kind="captions" />
              </audio>
            </div>
          ) : previewKind === "text" && textQuery.data ? (
            <pre className="max-h-44 w-full overflow-hidden whitespace-pre-wrap break-all rounded bg-background p-2 font-mono text-[10px] leading-relaxed text-foreground/90">
              {textQuery.data.content.slice(0, 1200)}
            </pre>
          ) : (
            <div className="flex flex-col items-center gap-2 py-4">
              <FileKindIcon item={item} className="size-14" />
              {item.folded ? (
                <Badge variant="secondary" className="text-[10px]">
                  索引折叠目录
                </Badge>
              ) : null}
            </div>
          )}
        </div>

        {/* 标题与种类 */}
        <div>
          <div className="break-all text-sm font-semibold leading-snug">
            {item.name}
          </div>
          <div className="mt-0.5 text-muted-foreground">
            {getKindLabel(item)}
            {item.size > 0 ? ` · ${formatBytes(item.size)}` : ""}
          </div>
        </div>

        {/* 快捷操作 */}
        <div className="flex flex-wrap gap-1.5">
          <Button
            type="button"
            size="xs"
            variant="secondary"
            className="gap-1"
            onClick={() => onQuickLook(item)}
          >
            <Eye className="size-3" />
            预览
          </Button>
          {item.kind === "dir" ? (
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="gap-1"
              onClick={() => onOpen(item)}
            >
              <FolderOpen className="size-3" />
              进入
            </Button>
          ) : (
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="gap-1"
              render={
                <a href={downloadFileUrl(item.path)} download={item.name}>
                  <Download className="size-3" />
                  下载
                </a>
              }
            />
          )}
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="gap-1"
            onClick={() => onRename(item)}
          >
            <Pencil className="size-3" />
            重命名
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="gap-1"
            onClick={() => onMove(item)}
          >
            <FolderInput className="size-3" />
            移动
          </Button>
          {item.kind === "dir" ? (
            <>
              {onUpdateDirIndex ? (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="gap-1"
                  disabled={updatingDirIndex}
                  onClick={() => onUpdateDirIndex(item)}
                >
                  <RefreshCw
                    className={`size-3 ${updatingDirIndex ? "animate-spin" : ""}`}
                  />
                  更新索引
                </Button>
              ) : null}
              <Button
                type="button"
                size="xs"
                variant={isFavorite ? "secondary" : "outline"}
                className="gap-1"
                onClick={() => onToggleFavorite(item)}
              >
                <FolderHeart className="size-3" />
                {isFavorite ? "已收藏" : "收藏"}
              </Button>
            </>
          ) : null}
          <RecycleActionButton
            size="xs"
            variant="outline"
            onRecycle={() => onDelete(item, false)}
            onPermanentDelete={() => onDelete(item, true)}
          />
        </div>

        <Separator />

        {/* 彩色标签 */}
        <div>
          <div className="mb-1.5 font-medium text-muted-foreground">标签</div>
          <div className="flex flex-wrap items-center gap-1.5">
            {FINDER_TAGS.map((tag) => {
              const active = tags.includes(tag.color)
              return (
                <button
                  key={tag.color}
                  type="button"
                  onClick={() => onToggleTag(item.path, tag.color)}
                  className={cn(
                    "flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition",
                    active
                      ? cn("border-transparent font-medium", tag.bgClass)
                      : "border-border/70 text-muted-foreground hover:bg-muted"
                  )}
                  title={
                    active ? `移除${tag.label}标签` : `添加${tag.label}标签`
                  }
                >
                  <span className={cn("size-2 rounded-full", tag.dotClass)} />
                  <span>{tag.label}</span>
                </button>
              )
            })}
          </div>
        </div>

        <Separator />

        {/* 元数据详情 */}
        <dl className="space-y-1.5">
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">大小</dt>
            <dd className="font-mono">
              {item.size > 0 || item.kind === "file"
                ? formatBytes(item.size)
                : "—"}
            </dd>
          </div>
          {item.allocatedSize !== null ? (
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">磁盘占用</dt>
              <dd className="font-mono">{formatBytes(item.allocatedSize)}</dd>
            </div>
          ) : null}
          {item.kind === "dir" &&
          (item.fileCount !== null || item.dirCount !== null) ? (
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">包含</dt>
              <dd>
                {(item.fileCount ?? 0).toLocaleString()} 文件 ·{" "}
                {(item.dirCount ?? 0).toLocaleString()} 目录
              </dd>
            </div>
          ) : null}
          {typeof item.attrs?.width === "number" &&
          typeof item.attrs?.height === "number" ? (
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">分辨率</dt>
              <dd className="font-mono">
                {item.attrs.width} × {item.attrs.height}
              </dd>
            </div>
          ) : null}
          {typeof item.attrs?.duration_sec === "number" ? (
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">时长</dt>
              <dd className="font-mono">
                {Math.floor(item.attrs.duration_sec / 60)}:
                {String(Math.round(item.attrs.duration_sec % 60)).padStart(
                  2,
                  "0"
                )}
              </dd>
            </div>
          ) : null}
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">修改日期</dt>
            <dd className="font-mono">
              {item.modified > 0 ? formatTimestamp(item.modified) : "—"}
            </dd>
          </div>
          <div className="flex flex-col gap-1 pt-1">
            <div className="flex items-center justify-between">
              <dt className="text-muted-foreground">位置</dt>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onRevealParent(item)}
                  className="cursor-pointer text-[11px] text-primary hover:underline"
                >
                  所在目录
                </button>
                <button
                  type="button"
                  onClick={() => void copyPath()}
                  className="cursor-pointer rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  title="复制完整路径"
                >
                  {copied ? (
                    <Check className="size-3 text-emerald-500" />
                  ) : (
                    <Copy className="size-3" />
                  )}
                </button>
              </div>
            </div>
            <dd className="break-all rounded bg-muted/50 px-2 py-1 font-mono text-[10px] text-muted-foreground">
              {item.path}
            </dd>
          </div>
        </dl>

        {/* 目录 Top 子项空间分布（来自 freewind-fs-index） */}
        {item.kind === "dir" && (dirTopQuery.data?.length ?? 0) > 0 ? (
          <>
            <Separator />
            <div>
              <div className="mb-1.5 font-medium text-muted-foreground">
                目录空间排行 (fs-index)
              </div>
              <div className="space-y-1.5">
                {(dirTopQuery.data ?? []).slice(0, 6).map((child) => {
                  const pct = Math.max(
                    4,
                    Math.round((child.size / maxChildSize) * 100)
                  )
                  return (
                    <button
                      key={child.path}
                      type="button"
                      onClick={() =>
                        child.kind === "dir"
                          ? onOpen(child)
                          : onQuickLook(child)
                      }
                      className="block w-full cursor-pointer rounded p-1 text-left hover:bg-muted/70"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <FileKindIcon item={child} className="size-3.5" />
                          <span className="truncate">{child.name}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                          {formatBytes(child.size)}
                        </span>
                      </div>
                      <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-sky-500/70"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>
          </>
        ) : null}
      </div>
    </ScrollArea>
  )
}
