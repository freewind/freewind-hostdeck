import { downloadFileUrl, previewFileUrl } from "@shared/client-api"
import { formatBytes, formatTimestamp } from "@shared/format"
import { LOCAL_HOST_ID } from "@shared/hosts"
import { useVirtualizer, type Virtualizer } from "@tanstack/react-virtual"
import {
  RecycleContextMenuItems,
  RecycleDropdownMenuItems,
} from "@web/components/custom/RecycleActionButton"
import { Badge } from "@web/components/ui/badge"
import { Button } from "@web/components/ui/button"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@web/components/ui/context-menu"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@web/components/ui/dropdown-menu"
import { Slider } from "@web/components/ui/slider"
import { cn } from "@web/lib/utils"
import {
  ArrowDown,
  ArrowUp,
  ClipboardCopy,
  ClipboardPaste,
  Copy,
  Download,
  Eye,
  Folder,
  FolderHeart,
  FolderInput,
  FolderOpen,
  FolderPlus,
  MoreHorizontal,
  Pencil,
  Play,
  Scissors,
  Tag,
} from "lucide-react"
import {
  Fragment,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import {
  dirnameOf,
  FINDER_TAGS,
  type FinderDirectoryGroup,
  getKindLabel,
  getPreviewKind,
  groupFinderItemsByDirectory,
} from "./domain"
import { FINDER_DRAG_MIME, parseFinderDragPayload } from "./FileHostPane"
import { FileKindIcon } from "./FileKindIcon"
import type {
  FinderDragPayload,
  FinderItem,
  FinderSortBy,
  FinderSortOrder,
  FinderTagColor,
} from "./types"

const DRAG_MIME = FINDER_DRAG_MIME
const FALLBACK_VIEWPORT = { width: 800, height: 600 }

const observeScrollElementRect = <T extends Element>(
  instance: Virtualizer<T, Element>,
  cb: (rect: { width: number; height: number }) => void
) => {
  const el = instance.scrollElement
  if (!el) return

  let lastWidth = el.getBoundingClientRect().width
  const emit = () => {
    const rect = el.getBoundingClientRect()
    const widthChanged = Math.abs(rect.width - lastWidth) >= 1
    lastWidth = rect.width
    cb({
      width: rect.width > 0 ? rect.width : FALLBACK_VIEWPORT.width,
      height: rect.height > 0 ? rect.height : FALLBACK_VIEWPORT.height,
    })
    if (widthChanged) {
      instance.measure()
    }
  }

  emit()

  if (typeof ResizeObserver === "undefined") return
  const observer = new ResizeObserver(() => emit())
  observer.observe(el)
  return () => observer.disconnect()
}

export type FinderItemActions = {
  onSelectItem: (item: FinderItem, event: MouseEvent) => void
  onOpenItem: (item: FinderItem) => void
  onOpenInNewTab: (item: FinderItem) => void
  onQuickLook: (item: FinderItem) => void
  onRevealParent: (item: FinderItem) => void
  onRename: (item: FinderItem) => void
  onDelete: (items: FinderItem[], permanent?: boolean) => void
  onDeleteNow: (items: FinderItem[], permanent?: boolean) => void
  onCopyClipboard: (items: FinderItem[]) => void
  onCutClipboard: (items: FinderItem[]) => void
  onPasteHere: () => void
  onCopyTo: (items: FinderItem[]) => void
  onMoveTo: (items: FinderItem[]) => void
  onAddFavorite: (item: FinderItem) => void
  onCopyPath: (item: FinderItem) => void
  onToggleTag: (path: string, color: FinderTagColor) => void
  onDropToDir: (
    destDir: string,
    payload: FinderDragPayload,
    pos: { x: number; y: number }
  ) => void
}

type ContextWrapProps = {
  item: FinderItem
  selectedItems: FinderItem[]
  tags: FinderTagColor[]
  canPaste: boolean
  actions: FinderItemActions
  children: ReactNode
}

const ItemContextMenu = ({
  item,
  selectedItems,
  tags,
  canPaste,
  actions,
  children,
}: ContextWrapProps) => {
  const targets = selectedItems.some((s) => s.path === item.path)
    ? selectedItems
    : [item]

  return (
    <ContextMenu>
      <ContextMenuTrigger>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-52">
        <ContextMenuItem onClick={() => actions.onOpenItem(item)}>
          <FolderOpen className="mr-2 size-3.5" />
          {item.kind === "dir" ? "打开文件夹" : "打开 / 预览"}
        </ContextMenuItem>
        {item.kind === "dir" ? (
          <ContextMenuItem onClick={() => actions.onOpenInNewTab(item)}>
            <FolderPlus className="mr-2 size-3.5" />
            在新标签页中打开
          </ContextMenuItem>
        ) : null}
        <ContextMenuItem onClick={() => actions.onQuickLook(item)}>
          <Eye className="mr-2 size-3.5" />
          快速查看 (Space)
        </ContextMenuItem>
        <ContextMenuItem onClick={() => actions.onRevealParent(item)}>
          <FolderInput className="mr-2 size-3.5" />
          在所在目录中显示
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem onClick={() => actions.onCopyClipboard(targets)}>
          <ClipboardCopy className="mr-2 size-3.5" />
          拷贝 {targets.length > 1 ? `(${targets.length} 项)` : ""}
        </ContextMenuItem>
        <ContextMenuItem onClick={() => actions.onCutClipboard(targets)}>
          <Scissors className="mr-2 size-3.5" />
          剪切 {targets.length > 1 ? `(${targets.length} 项)` : ""}
        </ContextMenuItem>
        {canPaste ? (
          <ContextMenuItem onClick={actions.onPasteHere}>
            <ClipboardPaste className="mr-2 size-3.5" />
            粘贴到当前位置
          </ContextMenuItem>
        ) : null}
        <ContextMenuItem onClick={() => actions.onCopyTo(targets)}>
          <Copy className="mr-2 size-3.5" />
          复制到…
        </ContextMenuItem>
        <ContextMenuItem onClick={() => actions.onMoveTo(targets)}>
          <FolderInput className="mr-2 size-3.5" />
          移动到…
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem onClick={() => actions.onRename(item)}>
          <Pencil className="mr-2 size-3.5" />
          重命名
        </ContextMenuItem>
        {item.kind === "file" ? (
          <ContextMenuItem
            onClick={() => {
              window.open(downloadFileUrl(item.path), "_blank")
            }}
          >
            <Download className="mr-2 size-3.5" />
            下载
          </ContextMenuItem>
        ) : (
          <ContextMenuItem onClick={() => actions.onAddFavorite(item)}>
            <FolderHeart className="mr-2 size-3.5" />
            添加到个人收藏
          </ContextMenuItem>
        )}
        <ContextMenuItem onClick={() => actions.onCopyPath(item)}>
          <Copy className="mr-2 size-3.5" />
          复制路径
        </ContextMenuItem>
        <ContextMenuSub>
          <ContextMenuSubTrigger>
            <Tag className="mr-2 size-3.5" />
            标签
          </ContextMenuSubTrigger>
          <ContextMenuSubContent className="w-36">
            {FINDER_TAGS.map((tag) => {
              const active = tags.includes(tag.color)
              return (
                <ContextMenuItem
                  key={tag.color}
                  onClick={() => actions.onToggleTag(item.path, tag.color)}
                >
                  <span
                    className={cn("mr-2 size-2.5 rounded-full", tag.dotClass)}
                  />
                  <span className="flex-1">{tag.label}</span>
                  {active ? <span className="text-primary">✓</span> : null}
                </ContextMenuItem>
              )
            })}
          </ContextMenuSubContent>
        </ContextMenuSub>
        <ContextMenuSeparator />
        <RecycleContextMenuItems
          recycleLabel={`回收${targets.length > 1 ? ` (${targets.length} 项)` : ""}`}
          permanentLabel={`删除${targets.length > 1 ? ` (${targets.length} 项)` : ""}`}
          onRecycle={() => actions.onDelete(targets, false)}
          onPermanentDelete={() => actions.onDelete(targets, true)}
        />
      </ContextMenuContent>
    </ContextMenu>
  )
}

const ItemRowActionMenu = ({
  item,
  selectedItems,
  canPaste,
  actions,
}: {
  item: FinderItem
  selectedItems: FinderItem[]
  canPaste: boolean
  actions: FinderItemActions
}) => {
  const targets = selectedItems.some((s) => s.path === item.path)
    ? selectedItems
    : [item]

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`${item.kind === "dir" ? "目录" : "文件"} ${item.name} 操作菜单`}
            title="更多操作"
            onClick={(e) => e.stopPropagation()}
          />
        }
      >
        <MoreHorizontal className="size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem onClick={() => actions.onOpenItem(item)}>
          <FolderOpen />
          {item.kind === "dir" ? "打开文件夹" : "打开 / 预览"}
        </DropdownMenuItem>
        {item.kind === "dir" ? (
          <DropdownMenuItem onClick={() => actions.onOpenInNewTab(item)}>
            <FolderPlus />
            在新标签页中打开
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onClick={() => actions.onQuickLook(item)}>
          <Eye />
          快速查看
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => actions.onRevealParent(item)}>
          <FolderInput />
          在所在目录中显示
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => actions.onCopyClipboard(targets)}>
          <ClipboardCopy />
          拷贝 {targets.length > 1 ? `(${targets.length} 项)` : ""}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => actions.onCutClipboard(targets)}>
          <Scissors />
          剪切 {targets.length > 1 ? `(${targets.length} 项)` : ""}
        </DropdownMenuItem>
        {canPaste ? (
          <DropdownMenuItem onClick={actions.onPasteHere}>
            <ClipboardPaste />
            粘贴到当前位置
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onClick={() => actions.onCopyTo(targets)}>
          <Copy />
          复制到…
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => actions.onMoveTo(targets)}>
          <FolderInput />
          移动到…
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => actions.onRename(item)}>
          <Pencil />
          重命名
        </DropdownMenuItem>
        {item.kind === "file" ? (
          <DropdownMenuItem
            onClick={() => {
              window.open(downloadFileUrl(item.path), "_blank")
            }}
          >
            <Download />
            下载
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem onClick={() => actions.onAddFavorite(item)}>
            <FolderHeart />
            添加到个人收藏
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={() => actions.onCopyPath(item)}>
          <Copy />
          复制路径
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <RecycleDropdownMenuItems
          recycleLabel={`回收${targets.length > 1 ? ` (${targets.length} 项)` : ""}`}
          permanentLabel={`删除${targets.length > 1 ? ` (${targets.length} 项)` : ""}`}
          onRecycle={() => actions.onDelete(targets, false)}
          onPermanentDelete={() => actions.onDeleteNow(targets, true)}
          permanentConfirm={{
            title: `永久删除所选的 ${targets.length} 项？`,
            description: "将从磁盘永久删除以下项目，此操作无法撤销。",
          }}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const TagDots = ({ tags }: { tags: FinderTagColor[] }) => {
  if (tags.length === 0) return null
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5">
      {tags.map((color) => {
        const meta = FINDER_TAGS.find((t) => t.color === color)
        if (!meta) return null
        return (
          <span
            key={color}
            className={cn("size-2 rounded-full", meta.dotClass)}
            title={`${meta.label}标签`}
          />
        )
      })}
    </span>
  )
}

const startDrag = (
  event: React.DragEvent,
  item: FinderItem,
  selectedPaths: Set<string>,
  sourceHostId: string,
  sourceHostName: string
) => {
  const paths = selectedPaths.has(item.path)
    ? Array.from(selectedPaths)
    : [item.path]
  const payload: FinderDragPayload = {
    sourceHostId,
    sourceHostName,
    paths,
  }
  event.dataTransfer.setData(DRAG_MIME, JSON.stringify(payload))
  event.dataTransfer.effectAllowed = "copyMove"
}

const makeDirItemForGroup = (dirPath: string): FinderItem => ({
  path: dirPath,
  name: dirPath.split("/").filter(Boolean).pop() || "/",
  kind: "dir",
  size: 0,
  allocatedSize: null,
  modified: 0,
  hidden: false,
  folded: false,
  fileCount: null,
  dirCount: null,
  indexed: false,
})

const formatGroupSummary = (group: FinderDirectoryGroup): string => {
  if (group.dirCount > 0 && group.fileCount > 0) {
    return `${group.dirCount} 目录 · ${group.fileCount} 文件`
  }
  if (group.dirCount > 0) {
    return `${group.dirCount} 目录`
  }
  return `${group.fileCount} 文件`
}

const FinderDirectoryGroupHeader = ({
  group,
  onOpenDirectory,
  actions,
}: {
  group: FinderDirectoryGroup
  onOpenDirectory?: (dirPath: string) => void
  actions: FinderItemActions
}) => {
  const dirItem = makeDirItemForGroup(group.dirPath)
  const canDelete = group.dirPath !== "/"

  const headerRow = (
    <div
      title={group.subtitle}
      className="flex items-center justify-between gap-2 rounded-md border bg-muted/45 px-3 py-1.5"
    >
      <button
        type="button"
        onClick={() => onOpenDirectory?.(group.dirPath)}
        className="flex min-w-0 cursor-pointer items-center gap-2 text-left hover:text-primary"
      >
        <Folder
          className="size-4 shrink-0 fill-sky-400/25 text-sky-500"
          aria-hidden="true"
        />
        <span className="truncate text-xs font-semibold">{group.title}</span>
      </button>
      <div className="flex shrink-0 items-center gap-1.5">
        <Badge variant="secondary" className="shrink-0 text-[11px]">
          {formatGroupSummary(group)}
        </Badge>
        {group.totalSize > 0 ? (
          <span className="hidden font-mono text-[11px] text-muted-foreground sm:inline">
            {formatBytes(group.totalSize)}
          </span>
        ) : null}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`目录 ${group.title} 更多操作`}
              />
            }
          >
            <MoreHorizontal className="size-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {onOpenDirectory ? (
              <DropdownMenuItem onClick={() => onOpenDirectory(group.dirPath)}>
                <FolderOpen />
                进入目录
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onClick={() => actions.onAddFavorite(dirItem)}>
              <FolderHeart />
              添加到个人收藏
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <RecycleDropdownMenuItems
              disabled={!canDelete}
              onRecycle={() => actions.onDelete([dirItem], false)}
              onPermanentDelete={() => actions.onDeleteNow([dirItem], true)}
              permanentConfirm={{
                title: `永久删除目录「${dirItem.name}」？`,
                description: "将从磁盘永久删除该目录及其内容，此操作无法撤销。",
              }}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )

  return (
    <ContextMenu>
      <ContextMenuTrigger>{headerRow}</ContextMenuTrigger>
      <ContextMenuContent>
        {onOpenDirectory ? (
          <ContextMenuItem onClick={() => onOpenDirectory(group.dirPath)}>
            <FolderOpen />
            进入目录
          </ContextMenuItem>
        ) : null}
        <ContextMenuItem onClick={() => actions.onAddFavorite(dirItem)}>
          <FolderHeart />
          添加到个人收藏
        </ContextMenuItem>
        <ContextMenuSeparator />
        <RecycleContextMenuItems
          disabled={!canDelete}
          onRecycle={() => actions.onDelete([dirItem], false)}
          onPermanentDelete={() => actions.onDeleteNow([dirItem], true)}
          permanentConfirm={{
            title: `永久删除目录「${dirItem.name}」？`,
            description: "将从磁盘永久删除该目录及其内容，此操作无法撤销。",
          }}
        />
      </ContextMenuContent>
    </ContextMenu>
  )
}

/* ===================== 1. 列表视图（虚拟滚动 + 可选按目录分块） ===================== */

type ListViewProps = {
  items: FinderItem[]
  selectedPaths: Set<string>
  selectedItems: FinderItem[]
  tagsByPath: Record<string, FinderTagColor[]>
  sortBy: FinderSortBy
  sortOrder: FinderSortOrder
  showParentPath: boolean
  groupByDirectory?: boolean
  basePath?: string
  canPaste: boolean
  onGoParent?: () => void
  onOpenDirectory?: (dirPath: string) => void
  onSortChange: (sortBy: FinderSortBy) => void
  actions: FinderItemActions
}

type VirtualListEntry =
  | { type: "parent"; key: string }
  | {
      type: "header"
      key: string
      group: FinderDirectoryGroup
      isFirst: boolean
    }
  | {
      type: "item"
      key: string
      item: FinderItem
      hideParentPath: boolean
      grouped: boolean
      isFirstInGroup: boolean
      isLastInGroup: boolean
    }

export const FinderListView = ({
  items,
  selectedPaths,
  selectedItems,
  tagsByPath,
  sortBy,
  sortOrder,
  showParentPath,
  groupByDirectory = false,
  basePath,
  canPaste,
  onGoParent,
  onOpenDirectory,
  onSortChange,
  hostId = LOCAL_HOST_ID,
  hostName = "本机",
  actions,
}: ListViewProps & { hostId?: string; hostName?: string }) => {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const [dropDir, setDropDir] = useState<string | null>(null)
  const maxSize = useMemo(
    () => Math.max(1, ...items.map((item) => item.size)),
    [items]
  )

  const entries = useMemo<VirtualListEntry[]>(() => {
    const list: VirtualListEntry[] = []
    if (onGoParent) {
      list.push({ type: "parent", key: "__parent__" })
    }
    if (groupByDirectory) {
      const groups = groupFinderItemsByDirectory(items, basePath)
      groups.forEach((group, groupIdx) => {
        if (group.items.length === 0) return
        list.push({
          type: "header",
          key: `header:${group.dirPath}`,
          group,
          isFirst: groupIdx === 0 && !onGoParent,
        })
        group.items.forEach((item, idx) => {
          list.push({
            type: "item",
            key: item.path,
            item,
            hideParentPath: true,
            grouped: true,
            isFirstInGroup: idx === 0,
            isLastInGroup: idx === group.items.length - 1,
          })
        })
      })
    } else {
      for (const item of items) {
        list.push({
          type: "item",
          key: item.path,
          item,
          hideParentPath: false,
          grouped: false,
          isFirstInGroup: false,
          isLastInGroup: false,
        })
      }
    }
    return list
  }, [items, groupByDirectory, basePath, onGoParent])

  const estimateRowHeight = showParentPath && !groupByDirectory ? 46 : 36

  const virtualizer = useVirtualizer({
    count: entries.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => {
      const entry = entries[index]
      if (entry?.type === "header") {
        return entry.isFirst ? 44 : 56
      }
      if (entry?.type === "parent") return 34
      return estimateRowHeight
    },
    overscan: 10,
    initialRect: FALLBACK_VIEWPORT,
    observeElementRect: observeScrollElementRect,
    measureElement: (element) => {
      const index = Number(element.getAttribute("data-index"))
      const entry = entries[index]
      const height = element.getBoundingClientRect().height
      if (height > 0) return height
      if (entry?.type === "header") return entry.isFirst ? 44 : 56
      return estimateRowHeight
    },
  })

  useEffect(() => {
    void entries.length
    void groupByDirectory
    virtualizer.measure()
  }, [entries.length, groupByDirectory, virtualizer])

  const renderSortHead = (
    field: FinderSortBy,
    label: string,
    align: "left" | "right" = "left"
  ) => (
    <button
      type="button"
      onClick={() => onSortChange(field)}
      className={cn(
        "inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground",
        align === "right" && "ml-auto"
      )}
    >
      <span>{label}</span>
      {sortBy === field ? (
        sortOrder === "asc" ? (
          <ArrowUp className="size-3" />
        ) : (
          <ArrowDown className="size-3" />
        )
      ) : null}
    </button>
  )

  const renderRow = (item: FinderItem, hideParentPath: boolean) => {
    const selected = selectedPaths.has(item.path)
    const tags = tagsByPath[item.path] ?? []
    const sizeRatio =
      item.size > 0 ? Math.max(3, Math.round((item.size / maxSize) * 100)) : 0
    return (
      <ItemContextMenu
        item={item}
        selectedItems={selectedItems}
        tags={tags}
        canPaste={canPaste}
        actions={actions}
      >
        <div
          role="option"
          aria-selected={selected}
          tabIndex={0}
          draggable
          onDragStart={(e) =>
            startDrag(e, item, selectedPaths, hostId, hostName)
          }
          onDragOver={(e) => {
            if (item.kind !== "dir") return
            e.preventDefault()
            e.stopPropagation()
            e.dataTransfer.dropEffect = e.altKey ? "copy" : "move"
            setDropDir(item.path)
          }}
          onDragLeave={() => {
            if (dropDir === item.path) setDropDir(null)
          }}
          onDrop={(e) => {
            if (item.kind !== "dir") return
            e.preventDefault()
            e.stopPropagation()
            setDropDir(null)
            const payload = parseFinderDragPayload(
              e.dataTransfer,
              hostId,
              hostName
            )
            if (payload) {
              actions.onDropToDir(item.path, payload, {
                x: e.clientX,
                y: e.clientY,
              })
            }
          }}
          onClick={(e) => actions.onSelectItem(item, e)}
          onDoubleClick={() => actions.onOpenItem(item)}
          onKeyDown={(e) => {
            if (e.key === "Enter") actions.onOpenItem(item)
          }}
          className={cn(
            "grid cursor-default grid-cols-[minmax(180px,1fr)_130px_110px_88px_32px] items-center gap-2 px-3 py-1.5 text-xs transition-colors",
            selected ? "bg-primary/14 text-foreground" : "hover:bg-muted/50",
            item.hidden && "opacity-65",
            dropDir === item.path && "bg-primary/15 ring-2 ring-primary"
          )}
        >
          <div className="flex min-w-0 items-center gap-2">
            <FileKindIcon item={item} className="size-4" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate font-medium">{item.name}</span>
                <TagDots tags={tags} />
                {item.kind === "dir" && item.fileCount !== null ? (
                  <span className="hidden shrink-0 rounded bg-muted px-1 text-[10px] text-muted-foreground lg:inline">
                    {item.fileCount.toLocaleString()} 项
                  </span>
                ) : null}
              </div>
              {showParentPath && !hideParentPath ? (
                <div className="truncate font-mono text-[10px] text-muted-foreground">
                  {dirnameOf(item.path)}
                </div>
              ) : null}
            </div>
          </div>

          <div className="hidden font-mono text-[11px] text-muted-foreground sm:block">
            {item.modified > 0 ? formatTimestamp(item.modified) : "—"}
          </div>

          <div className="flex flex-col items-end gap-0.5">
            <span className="font-mono text-[11px] tabular-nums">
              {item.size > 0 || item.kind === "file"
                ? formatBytes(item.size)
                : "—"}
            </span>
            {sizeRatio > 0 ? (
              <div className="h-1 w-16 overflow-hidden rounded-full bg-muted">
                <div
                  className={cn(
                    "h-full rounded-full",
                    item.kind === "dir" ? "bg-sky-500/70" : "bg-violet-500/60"
                  )}
                  style={{ width: `${sizeRatio}%` }}
                />
              </div>
            ) : null}
          </div>

          <div className="hidden truncate text-[11px] text-muted-foreground md:block">
            {getKindLabel(item)}
          </div>

          <div className="flex justify-end">
            <ItemRowActionMenu
              item={item}
              selectedItems={selectedItems}
              canPaste={canPaste}
              actions={actions}
            />
          </div>
        </div>
      </ItemContextMenu>
    )
  }

  const virtualItems = virtualizer.getVirtualItems()

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <div className="grid shrink-0 grid-cols-[minmax(180px,1fr)_130px_110px_88px_32px] items-center gap-2 border-b bg-muted/30 px-3 py-1.5 select-none">
        <div>{renderSortHead("name", "名称")}</div>
        <div className="hidden sm:block">
          {renderSortHead("modified", "修改日期")}
        </div>
        <div className="text-right">
          {renderSortHead("size", "大小", "right")}
        </div>
        <div className="hidden md:block">{renderSortHead("kind", "种类")}</div>
        <div />
      </div>

      <div
        ref={scrollRef}
        data-virtual-scroll={groupByDirectory ? "list-folders" : "list"}
        className={cn(
          "min-h-0 flex-1 overflow-y-auto select-none",
          groupByDirectory && "px-2 py-2"
        )}
      >
        <div
          className="relative w-full"
          style={{ height: `${virtualizer.getTotalSize()}px` }}
        >
          {virtualItems.map((virtualItem) => {
            const entry = entries[virtualItem.index]
            if (!entry) return null

            if (entry.type === "parent") {
              return (
                <div
                  key={entry.key}
                  data-index={virtualItem.index}
                  ref={virtualizer.measureElement}
                  className={cn(
                    groupByDirectory
                      ? "mb-1 rounded-md border"
                      : "border-b border-border/40"
                  )}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    transform: `translateY(${virtualItem.start}px)`,
                  }}
                >
                  <button
                    type="button"
                    onClick={onGoParent}
                    className="grid w-full cursor-pointer grid-cols-[minmax(180px,1fr)_130px_110px_88px_32px] items-center gap-2 px-3 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
                    title="返回上一级目录"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <ArrowUp className="size-4 shrink-0" aria-hidden="true" />
                      <span className="truncate font-medium">..（上一级）</span>
                    </div>
                    <div className="hidden sm:block">—</div>
                    <div className="text-right">—</div>
                    <div className="hidden md:block">上级目录</div>
                    <div />
                  </button>
                </div>
              )
            }

            if (entry.type === "header") {
              return (
                <div
                  key={entry.key}
                  data-index={virtualItem.index}
                  ref={virtualizer.measureElement}
                  className={entry.isFirst ? "pb-1.5" : "pt-3.5 pb-1.5"}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    transform: `translateY(${virtualItem.start}px)`,
                  }}
                >
                  <FinderDirectoryGroupHeader
                    group={entry.group}
                    onOpenDirectory={onOpenDirectory}
                    actions={actions}
                  />
                </div>
              )
            }

            const borderClasses = entry.grouped
              ? cn(
                  "border-x border-border/70",
                  entry.isFirstInGroup && "rounded-t-md border-t",
                  entry.isLastInGroup ? "rounded-b-md border-b" : "border-b"
                )
              : "border-b border-border/40"

            return (
              <div
                key={entry.key}
                data-index={virtualItem.index}
                ref={virtualizer.measureElement}
                className={borderClasses}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  transform: `translateY(${virtualItem.start}px)`,
                }}
              >
                {renderRow(entry.item, entry.hideParentPath)}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/* ===================== 2. 相册视图（虚拟滚动网格 + 可选按目录分块） ===================== */

type IconsViewProps = {
  items: FinderItem[]
  selectedPaths: Set<string>
  selectedItems: FinderItem[]
  tagsByPath: Record<string, FinderTagColor[]>
  iconScale: number
  groupByDirectory?: boolean
  basePath?: string
  canPaste: boolean
  onGoParent?: () => void
  onOpenDirectory?: (dirPath: string) => void
  onIconScaleChange: (scale: number) => void
  actions: FinderItemActions
}

type VirtualGridEntry =
  | {
      type: "header"
      key: string
      group: FinderDirectoryGroup
      isFirst: boolean
    }
  | {
      type: "row"
      key: string
      items: readonly (FinderItem | "__parent__")[]
    }

const GRID_GAP = 10

export const FinderIconsView = ({
  items,
  selectedPaths,
  selectedItems,
  tagsByPath,
  iconScale,
  groupByDirectory = false,
  basePath,
  canPaste,
  onGoParent,
  onOpenDirectory,
  onIconScaleChange,
  hostId = LOCAL_HOST_ID,
  hostName = "本机",
  actions,
}: IconsViewProps & { hostId?: string; hostName?: string }) => {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const resizeObserverRef = useRef<ResizeObserver | null>(null)
  const [containerWidth, setContainerWidth] = useState(FALLBACK_VIEWPORT.width)
  const [dropDir, setDropDir] = useState<string | null>(null)

  const handleScrollRef = useCallback((node: HTMLDivElement | null) => {
    scrollRef.current = node
    resizeObserverRef.current?.disconnect()
    resizeObserverRef.current = null
    if (!node) return
    const w = node.clientWidth
    if (w > 0) setContainerWidth(w)
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() => {
      const next = node.clientWidth
      if (next > 0) setContainerWidth(next)
    })
    observer.observe(node)
    resizeObserverRef.current = observer
  }, [])

  const cardMinWidth = Math.max(96, iconScale + 28)
  const columns = Math.max(
    2,
    Math.floor(
      (Math.max(containerWidth - 24, 240) + GRID_GAP) /
        (cardMinWidth + GRID_GAP)
    )
  )

  const entries = useMemo<VirtualGridEntry[]>(() => {
    const list: VirtualGridEntry[] = []
    if (groupByDirectory) {
      const groups = groupFinderItemsByDirectory(items, basePath)
      groups.forEach((group, groupIdx) => {
        if (group.items.length === 0) return
        list.push({
          type: "header",
          key: `header:${group.dirPath}`,
          group,
          isFirst: groupIdx === 0,
        })
        for (let i = 0; i < group.items.length; i += columns) {
          list.push({
            type: "row",
            key: `row:${group.dirPath}:${i}`,
            items: group.items.slice(i, i + columns),
          })
        }
      })
    } else {
      const flat: (FinderItem | "__parent__")[] = onGoParent
        ? ["__parent__", ...items]
        : items
      for (let i = 0; i < flat.length; i += columns) {
        list.push({
          type: "row",
          key: `row:${i}`,
          items: flat.slice(i, i + columns),
        })
      }
    }
    return list
  }, [items, groupByDirectory, basePath, columns, onGoParent])

  const estimatedRowHeight = Math.round(iconScale + 72)

  const virtualizer = useVirtualizer({
    count: entries.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => {
      const entry = entries[index]
      if (entry?.type === "header") {
        return entry.isFirst ? 46 : 60
      }
      return estimatedRowHeight + GRID_GAP
    },
    overscan: 4,
    initialRect: FALLBACK_VIEWPORT,
    observeElementRect: observeScrollElementRect,
    measureElement: (element) => {
      const index = Number(element.getAttribute("data-index"))
      const entry = entries[index]
      const height = element.getBoundingClientRect().height
      if (entry?.type === "header") {
        return height > 0 ? height : entry.isFirst ? 46 : 60
      }
      return (height > 0 ? height : estimatedRowHeight) + GRID_GAP
    },
  })

  useEffect(() => {
    void columns
    void iconScale
    void entries.length
    virtualizer.measure()
  }, [columns, iconScale, entries.length, virtualizer])

  const renderIconCard = (item: FinderItem) => {
    const selected = selectedPaths.has(item.path)
    const tags = tagsByPath[item.path] ?? []
    const previewKind = getPreviewKind(item)
    const isImage = previewKind === "image"
    const isVideo = previewKind === "video"

    return (
      <ItemContextMenu
        item={item}
        selectedItems={selectedItems}
        tags={tags}
        canPaste={canPaste}
        actions={actions}
      >
        <div
          role="option"
          aria-selected={selected}
          tabIndex={0}
          draggable
          onDragStart={(e) =>
            startDrag(e, item, selectedPaths, hostId, hostName)
          }
          onDragOver={(e) => {
            if (item.kind !== "dir") return
            e.preventDefault()
            e.stopPropagation()
            setDropDir(item.path)
          }}
          onDragLeave={() => {
            if (dropDir === item.path) setDropDir(null)
          }}
          onDrop={(e) => {
            if (item.kind !== "dir") return
            e.preventDefault()
            e.stopPropagation()
            setDropDir(null)
            const payload = parseFinderDragPayload(
              e.dataTransfer,
              hostId,
              hostName
            )
            if (payload) {
              actions.onDropToDir(item.path, payload, {
                x: e.clientX,
                y: e.clientY,
              })
            }
          }}
          onClick={(e) => actions.onSelectItem(item, e)}
          onDoubleClick={() => actions.onOpenItem(item)}
          onKeyDown={(e) => {
            if (e.key === "Enter") actions.onOpenItem(item)
          }}
          className={cn(
            "group flex cursor-default flex-col overflow-hidden rounded-lg border bg-card transition-colors",
            selected
              ? "border-primary bg-primary/8 ring-2 ring-primary/50"
              : "hover:border-border/90 hover:bg-muted/40",
            item.hidden && "opacity-65",
            dropDir === item.path && "bg-primary/15 ring-2 ring-primary"
          )}
        >
          <div className="relative flex aspect-square w-full items-center justify-center overflow-hidden bg-muted/30">
            {isImage ? (
              <img
                src={previewFileUrl(item.path)}
                alt={item.name}
                loading="lazy"
                decoding="async"
                className="size-full object-cover transition duration-200 group-hover:scale-[1.03]"
              />
            ) : (
              <div className="flex size-full flex-col items-center justify-center gap-1 p-3">
                <FileKindIcon
                  item={item}
                  className="size-12 max-h-14 max-w-14"
                />
                {isVideo ? (
                  <span className="pointer-events-none absolute right-2 bottom-2 flex size-6 items-center justify-center rounded-full bg-black/60 text-white shadow">
                    <Play className="size-3 fill-current" />
                  </span>
                ) : null}
              </div>
            )}

            {item.kind === "dir" && item.fileCount !== null ? (
              <span className="pointer-events-none absolute right-1.5 bottom-1.5 rounded bg-background/85 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground shadow-2xs">
                {item.fileCount.toLocaleString()} 项
              </span>
            ) : null}
          </div>

          <div className="flex flex-col gap-0.5 border-t px-2 py-1.5 text-center">
            <div className="flex items-center justify-center gap-1">
              <TagDots tags={tags} />
              <span
                className="truncate text-[11px] leading-tight font-medium"
                title={item.name}
              >
                {item.name}
              </span>
            </div>
            {item.size > 0 ? (
              <span className="font-mono text-[10px] text-muted-foreground">
                {formatBytes(item.size)}
              </span>
            ) : null}
          </div>
        </div>
      </ItemContextMenu>
    )
  }

  const virtualRows = virtualizer.getVirtualItems()

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      {groupByDirectory && onGoParent ? (
        <div className="shrink-0 border-b px-3 py-1.5">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={onGoParent}
            className="gap-1 text-muted-foreground"
          >
            <ArrowUp className="size-3.5" />
            ..（上一级）
          </Button>
        </div>
      ) : null}

      <div
        ref={handleScrollRef}
        data-virtual-scroll={groupByDirectory ? "grid-folders" : "grid"}
        className="min-h-0 flex-1 overflow-y-auto p-3 select-none"
      >
        <div
          className="relative w-full"
          style={{ height: `${virtualizer.getTotalSize()}px` }}
        >
          {virtualRows.map((virtualRow) => {
            const entry = entries[virtualRow.index]
            if (!entry) return null

            if (entry.type === "header") {
              return (
                <div
                  key={entry.key}
                  data-index={virtualRow.index}
                  ref={virtualizer.measureElement}
                  className={entry.isFirst ? "pb-2" : "pt-4 pb-2"}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                >
                  <FinderDirectoryGroupHeader
                    group={entry.group}
                    onOpenDirectory={onOpenDirectory}
                    actions={actions}
                  />
                </div>
              )
            }

            return (
              <div
                key={entry.key}
                data-index={virtualRow.index}
                ref={virtualizer.measureElement}
                className="grid"
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  transform: `translateY(${virtualRow.start}px)`,
                  gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                  gap: `${GRID_GAP}px`,
                }}
              >
                {entry.items.map((cell) =>
                  cell === "__parent__" ? (
                    <button
                      key="__parent__"
                      type="button"
                      onClick={onGoParent}
                      className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed bg-muted/20 p-3 text-center text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
                      title="返回上一级目录"
                    >
                      <ArrowUp className="size-7" aria-hidden="true" />
                      <span className="text-[11px] font-medium">
                        ..（上一级）
                      </span>
                    </button>
                  ) : (
                    <Fragment key={cell.path}>{renderIconCard(cell)}</Fragment>
                  )
                )}
              </div>
            )
          })}
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 border-t bg-muted/20 px-3 py-1 text-[11px] text-muted-foreground">
        <span>卡片大小</span>
        <div className="w-28">
          <Slider
            min={64}
            max={160}
            step={8}
            value={[iconScale]}
            onValueChange={(value) => {
              const next = Array.isArray(value) ? value[0] : value
              if (typeof next === "number") onIconScaleChange(next)
            }}
          />
        </div>
      </div>
    </div>
  )
}
