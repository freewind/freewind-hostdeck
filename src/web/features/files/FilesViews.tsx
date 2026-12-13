import { downloadFileUrl, previewFileUrl } from "@shared/client-api"
import { formatBytes, formatTimestamp } from "@shared/format"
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
import { ScrollArea } from "@web/components/ui/scroll-area"
import { Slider } from "@web/components/ui/slider"
import { cn } from "@web/lib/utils"
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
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
  RefreshCw,
  Scissors,
  Tag,
} from "lucide-react"
import { type MouseEvent, type ReactNode, useMemo, useState } from "react"
import {
  buildColumnDirs,
  dirnameOf,
  FINDER_TAGS,
  getKindLabel,
  getPreviewKind,
  groupFinderItemsByDirectory,
  sortFinderItems,
} from "./domain"
import { FileKindIcon } from "./FileKindIcon"
import { useFinderDirectoryQuery } from "./queries"
import type {
  FinderItem,
  FinderSortBy,
  FinderSortOrder,
  FinderTagColor,
} from "./types"

const DRAG_MIME = "application/x-hostdeck-finder-paths"

export type FinderItemActions = {
  onSelectItem: (item: FinderItem, event: MouseEvent) => void
  onOpenItem: (item: FinderItem) => void
  onOpenInNewTab: (item: FinderItem) => void
  onQuickLook: (item: FinderItem) => void
  onRevealParent: (item: FinderItem) => void
  onRename: (item: FinderItem) => void
  onDelete: (items: FinderItem[], permanent?: boolean) => void
  onCopyClipboard: (items: FinderItem[]) => void
  onCutClipboard: (items: FinderItem[]) => void
  onPasteHere: () => void
  onCopyTo: (items: FinderItem[]) => void
  onMoveTo: (items: FinderItem[]) => void
  onAddFavorite: (item: FinderItem) => void
  onUpdateDirIndex: (item: FinderItem) => void
  onCopyPath: (item: FinderItem) => void
  onToggleTag: (path: string, color: FinderTagColor) => void
  onDropToDir: (destDir: string, paths: string[], copy: boolean) => void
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
          <>
            <ContextMenuItem onClick={() => actions.onOpenInNewTab(item)}>
              <FolderPlus className="mr-2 size-3.5" />
              在新标签页中打开
            </ContextMenuItem>
            <ContextMenuItem onClick={() => actions.onUpdateDirIndex(item)}>
              <RefreshCw className="mr-2 size-3.5" />
              更新此目录索引
            </ContextMenuItem>
          </>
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
  selectedPaths: Set<string>
) => {
  const paths = selectedPaths.has(item.path)
    ? Array.from(selectedPaths)
    : [item.path]
  event.dataTransfer.setData(DRAG_MIME, JSON.stringify(paths))
  event.dataTransfer.effectAllowed = "copyMove"
}

const readDraggedPaths = (dt: DataTransfer): string[] => {
  const raw = dt.getData(DRAG_MIME)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === "string")
      : []
  } catch {
    return []
  }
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

const FinderDirectoryGroupHeader = ({
  dirPath,
  title,
  subtitle,
  count,
  onOpenDirectory,
  actions,
}: {
  dirPath: string
  title: string
  subtitle: string
  count: number
  onOpenDirectory?: (dirPath: string) => void
  actions: FinderItemActions
}) => {
  const dirItem = makeDirItemForGroup(dirPath)
  const canDelete = dirPath !== "/"

  const headerRow = (
    <div
      title={subtitle}
      className="flex items-center justify-between gap-2 border-y bg-muted/40 px-3 py-1.5"
    >
      <button
        type="button"
        onClick={() => onOpenDirectory?.(dirPath)}
        className="flex min-w-0 cursor-pointer items-center gap-2 text-left hover:text-primary"
      >
        <Folder
          className="size-4 shrink-0 fill-sky-400/25 text-sky-500"
          aria-hidden="true"
        />
        <span className="truncate text-xs font-semibold">{title}</span>
      </button>
      <div className="flex shrink-0 items-center gap-1.5">
        <Badge variant="secondary" className="shrink-0 text-[11px]">
          {count} 项
        </Badge>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`目录 ${title} 更多操作`}
              />
            }
          >
            <MoreHorizontal className="size-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {onOpenDirectory ? (
              <DropdownMenuItem onClick={() => onOpenDirectory(dirPath)}>
                <FolderOpen />
                进入目录
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onClick={() => actions.onUpdateDirIndex(dirItem)}>
              <RefreshCw />
              更新目录索引
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => actions.onAddFavorite(dirItem)}>
              <FolderHeart />
              添加到个人收藏
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <RecycleDropdownMenuItems
              disabled={!canDelete}
              onRecycle={() => actions.onDelete([dirItem], false)}
              onPermanentDelete={() => actions.onDelete([dirItem], true)}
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
          <ContextMenuItem onClick={() => onOpenDirectory(dirPath)}>
            <FolderOpen />
            进入目录
          </ContextMenuItem>
        ) : null}
        <ContextMenuItem onClick={() => actions.onUpdateDirIndex(dirItem)}>
          <RefreshCw />
          更新目录索引
        </ContextMenuItem>
        <ContextMenuItem onClick={() => actions.onAddFavorite(dirItem)}>
          <FolderHeart />
          添加到个人收藏
        </ContextMenuItem>
        <ContextMenuSeparator />
        <RecycleContextMenuItems
          disabled={!canDelete}
          onRecycle={() => actions.onDelete([dirItem], false)}
          onPermanentDelete={() => actions.onDelete([dirItem], true)}
        />
      </ContextMenuContent>
    </ContextMenu>
  )
}

/* ===================== 1. 列表视图 ===================== */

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
  actions,
}: ListViewProps) => {
  const [dropDir, setDropDir] = useState<string | null>(null)
  const maxSize = Math.max(1, ...items.map((item) => item.size))
  const directoryGroups = useMemo(
    () =>
      groupByDirectory ? groupFinderItemsByDirectory(items, basePath) : [],
    [groupByDirectory, items, basePath]
  )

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

  const renderRow = (item: FinderItem, hideParentPath = false) => {
    const selected = selectedPaths.has(item.path)
    const tags = tagsByPath[item.path] ?? []
    const sizeRatio =
      item.size > 0 ? Math.max(3, Math.round((item.size / maxSize) * 100)) : 0
    return (
      <ItemContextMenu
        key={item.path}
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
          onDragStart={(e) => startDrag(e, item, selectedPaths)}
          onDragOver={(e) => {
            if (item.kind !== "dir") return
            e.preventDefault()
            e.dataTransfer.dropEffect = e.altKey ? "copy" : "move"
            setDropDir(item.path)
          }}
          onDragLeave={() => {
            if (dropDir === item.path) setDropDir(null)
          }}
          onDrop={(e) => {
            if (item.kind !== "dir") return
            e.preventDefault()
            setDropDir(null)
            const paths = readDraggedPaths(e.dataTransfer)
            if (paths.length > 0) {
              actions.onDropToDir(item.path, paths, e.altKey)
            }
          }}
          onClick={(e) => actions.onSelectItem(item, e)}
          onDoubleClick={() => actions.onOpenItem(item)}
          onKeyDown={(e) => {
            if (e.key === "Enter") actions.onOpenItem(item)
          }}
          className={cn(
            "grid cursor-default grid-cols-[minmax(200px,1fr)_130px_120px_96px] items-center gap-2 px-3 py-1.5 text-xs transition-colors",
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
        </div>
      </ItemContextMenu>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <div className="grid shrink-0 grid-cols-[minmax(200px,1fr)_130px_120px_96px] items-center gap-2 border-b bg-muted/30 px-3 py-1.5 select-none">
        <div>{renderSortHead("name", "名称")}</div>
        <div className="hidden sm:block">
          {renderSortHead("modified", "修改日期")}
        </div>
        <div className="text-right">
          {renderSortHead("size", "大小", "right")}
        </div>
        <div className="hidden md:block">{renderSortHead("kind", "种类")}</div>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div className="divide-y divide-border/40 select-none">
          {onGoParent ? (
            <button
              type="button"
              onClick={onGoParent}
              className="grid w-full cursor-pointer grid-cols-[minmax(200px,1fr)_130px_120px_96px] items-center gap-2 px-3 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
              title="返回上一级目录"
            >
              <div className="flex min-w-0 items-center gap-2">
                <ArrowUp className="size-4 shrink-0" aria-hidden="true" />
                <span className="truncate font-medium">..（上一级）</span>
              </div>
              <div className="hidden sm:block">—</div>
              <div className="text-right">—</div>
              <div className="hidden md:block">上级目录</div>
            </button>
          ) : null}
          {groupByDirectory
            ? directoryGroups.map((group) => (
                <div key={group.dirPath} className="divide-y divide-border/40">
                  <FinderDirectoryGroupHeader
                    dirPath={group.dirPath}
                    title={group.title}
                    subtitle={group.subtitle}
                    count={group.items.length}
                    onOpenDirectory={onOpenDirectory}
                    actions={actions}
                  />
                  {group.items.map((item) => renderRow(item, true))}
                </div>
              ))
            : items.map((item) => renderRow(item, false))}
        </div>
      </ScrollArea>
    </div>
  )
}

/* ===================== 2. 图标视图 ===================== */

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
  actions,
}: IconsViewProps) => {
  const [dropDir, setDropDir] = useState<string | null>(null)
  const cardWidth = Math.max(88, iconScale + 24)
  const directoryGroups = useMemo(
    () =>
      groupByDirectory ? groupFinderItemsByDirectory(items, basePath) : [],
    [groupByDirectory, items, basePath]
  )

  const renderIconCard = (item: FinderItem) => {
    const selected = selectedPaths.has(item.path)
    const tags = tagsByPath[item.path] ?? []
    const isImage = getPreviewKind(item) === "image"
    return (
      <ItemContextMenu
        key={item.path}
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
          onDragStart={(e) => startDrag(e, item, selectedPaths)}
          onDragOver={(e) => {
            if (item.kind !== "dir") return
            e.preventDefault()
            setDropDir(item.path)
          }}
          onDragLeave={() => {
            if (dropDir === item.path) setDropDir(null)
          }}
          onDrop={(e) => {
            if (item.kind !== "dir") return
            e.preventDefault()
            setDropDir(null)
            const paths = readDraggedPaths(e.dataTransfer)
            if (paths.length > 0) {
              actions.onDropToDir(item.path, paths, e.altKey)
            }
          }}
          onClick={(e) => actions.onSelectItem(item, e)}
          onDoubleClick={() => actions.onOpenItem(item)}
          onKeyDown={(e) => {
            if (e.key === "Enter") actions.onOpenItem(item)
          }}
          className={cn(
            "flex cursor-default flex-col items-center gap-1.5 rounded-lg p-2 text-center transition-colors",
            selected
              ? "bg-primary/14 ring-1 ring-primary/40"
              : "hover:bg-muted/60",
            item.hidden && "opacity-65",
            dropDir === item.path && "bg-primary/15 ring-2 ring-primary"
          )}
        >
          <div
            className="flex items-center justify-center overflow-hidden rounded-md"
            style={{
              width: iconScale * 0.72,
              height: iconScale * 0.62,
            }}
          >
            {isImage ? (
              <img
                src={previewFileUrl(item.path)}
                alt={item.name}
                loading="lazy"
                className="size-full rounded border object-cover shadow-2xs"
              />
            ) : (
              <FileKindIcon
                item={item}
                className="size-full max-h-14 max-w-14"
              />
            )}
          </div>
          <div className="flex max-w-full items-center justify-center gap-1">
            <TagDots tags={tags} />
            <span className="line-clamp-2 break-all text-[11px] leading-tight font-medium">
              {item.name}
            </span>
          </div>
          {item.size > 0 ? (
            <span className="font-mono text-[10px] text-muted-foreground">
              {formatBytes(item.size)}
            </span>
          ) : null}
        </div>
      </ItemContextMenu>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <ScrollArea className="min-h-0 flex-1">
        {groupByDirectory ? (
          <div className="select-none">
            {onGoParent ? (
              <div className="border-b px-3 py-1.5">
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
            {directoryGroups.map((group) => (
              <div key={group.dirPath}>
                <FinderDirectoryGroupHeader
                  dirPath={group.dirPath}
                  title={group.title}
                  subtitle={group.subtitle}
                  count={group.items.length}
                  onOpenDirectory={onOpenDirectory}
                  actions={actions}
                />
                <div
                  className="grid gap-2.5 p-4"
                  style={{
                    gridTemplateColumns: `repeat(auto-fill, minmax(${cardWidth}px, 1fr))`,
                  }}
                >
                  {group.items.map(renderIconCard)}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div
            className="grid gap-2.5 p-4 select-none"
            style={{
              gridTemplateColumns: `repeat(auto-fill, minmax(${cardWidth}px, 1fr))`,
            }}
          >
            {onGoParent ? (
              <button
                type="button"
                onClick={onGoParent}
                className="flex cursor-pointer flex-col items-center gap-1.5 rounded-lg p-2 text-center text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                title="返回上一级目录"
              >
                <div
                  className="flex items-center justify-center overflow-hidden rounded-md border border-dashed"
                  style={{ width: iconScale, height: iconScale }}
                >
                  <ArrowUp
                    style={{
                      width: iconScale * 0.45,
                      height: iconScale * 0.45,
                    }}
                    aria-hidden="true"
                  />
                </div>
                <span className="line-clamp-2 w-full text-[11px] leading-tight font-medium">
                  ..（上一级）
                </span>
              </button>
            ) : null}
            {items.map(renderIconCard)}
          </div>
        )}
      </ScrollArea>
      <div className="flex items-center justify-end gap-2 border-t bg-muted/20 px-3 py-1 text-[11px] text-muted-foreground">
        <span>图标大小</span>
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

/* ===================== 3. 分栏视图 (Miller Columns) ===================== */

type ColumnPaneProps = {
  dirPath: string
  activeChildPath: string | null
  selectedPaths: Set<string>
  selectedItems: FinderItem[]
  tagsByPath: Record<string, FinderTagColor[]>
  sortBy: FinderSortBy
  sortOrder: FinderSortOrder
  foldersFirst: boolean
  showHidden: boolean
  canPaste: boolean
  onSelectColumnItem: (item: FinderItem, event: MouseEvent) => void
  actions: FinderItemActions
}

const MillerColumn = ({
  dirPath,
  activeChildPath,
  selectedPaths,
  selectedItems,
  tagsByPath,
  sortBy,
  sortOrder,
  foldersFirst,
  showHidden,
  canPaste,
  onSelectColumnItem,
  actions,
}: ColumnPaneProps) => {
  const query = useFinderDirectoryQuery(dirPath, true)
  const raw = query.data?.items ?? []
  const filtered = showHidden ? raw : raw.filter((item) => !item.hidden)
  const sorted = sortFinderItems(filtered, sortBy, sortOrder, foldersFirst)

  return (
    <div className="flex h-full min-h-0 w-60 shrink-0 flex-col border-r">
      <ScrollArea className="min-h-0 flex-1">
        {query.isLoading ? (
          <div className="p-3 text-xs text-muted-foreground">加载中…</div>
        ) : sorted.length === 0 ? (
          <div className="p-3 text-xs text-muted-foreground">空文件夹</div>
        ) : (
          <div className="flex flex-col gap-0.5 p-1 select-none">
            {sorted.map((item) => {
              const isAncestor =
                activeChildPath !== null &&
                (activeChildPath === item.path ||
                  activeChildPath.startsWith(`${item.path}/`))
              const selected = selectedPaths.has(item.path)
              const tags = tagsByPath[item.path] ?? []
              return (
                <ItemContextMenu
                  key={item.path}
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
                    onClick={(e) => onSelectColumnItem(item, e)}
                    onDoubleClick={() => actions.onOpenItem(item)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") actions.onOpenItem(item)
                    }}
                    className={cn(
                      "flex cursor-default items-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors",
                      selected
                        ? "bg-primary text-primary-foreground"
                        : isAncestor
                          ? "bg-muted font-medium"
                          : "hover:bg-muted/60",
                      item.hidden && "opacity-65"
                    )}
                  >
                    <FileKindIcon item={item} className="size-3.5" />
                    <span className="min-w-0 flex-1 truncate">{item.name}</span>
                    <TagDots tags={tags} />
                    {item.kind === "dir" ? (
                      <ChevronRight className="size-3.5 shrink-0 opacity-60" />
                    ) : null}
                  </div>
                </ItemContextMenu>
              )
            })}
          </div>
        )}
      </ScrollArea>
    </div>
  )
}

type ColumnsViewProps = {
  rootPath: string
  columnPath: string | null
  activeItem: FinderItem | null
  selectedPaths: Set<string>
  selectedItems: FinderItem[]
  tagsByPath: Record<string, FinderTagColor[]>
  sortBy: FinderSortBy
  sortOrder: FinderSortOrder
  foldersFirst: boolean
  showHidden: boolean
  canPaste: boolean
  onSelectColumnItem: (item: FinderItem, event: MouseEvent) => void
  actions: FinderItemActions
}

export const FinderColumnsView = ({
  rootPath,
  columnPath,
  activeItem,
  selectedPaths,
  selectedItems,
  tagsByPath,
  sortBy,
  sortOrder,
  foldersFirst,
  showHidden,
  canPaste,
  onSelectColumnItem,
  actions,
}: ColumnsViewProps) => {
  const cols = buildColumnDirs(rootPath, columnPath, activeItem?.kind === "dir")

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-x-auto">
      {cols.map((dir) => (
        <MillerColumn
          key={dir}
          dirPath={dir}
          activeChildPath={columnPath}
          selectedPaths={selectedPaths}
          selectedItems={selectedItems}
          tagsByPath={tagsByPath}
          sortBy={sortBy}
          sortOrder={sortOrder}
          foldersFirst={foldersFirst}
          showHidden={showHidden}
          canPaste={canPaste}
          onSelectColumnItem={onSelectColumnItem}
          actions={actions}
        />
      ))}
      {activeItem && activeItem.kind === "file" ? (
        <div className="flex w-64 shrink-0 flex-col items-center justify-center gap-3 p-4 text-center text-xs">
          {getPreviewKind(activeItem) === "image" ? (
            <img
              src={previewFileUrl(activeItem.path)}
              alt={activeItem.name}
              className="max-h-44 max-w-full rounded border object-contain"
            />
          ) : (
            <FileKindIcon item={activeItem} className="size-14" />
          )}
          <div className="break-all text-sm font-semibold">
            {activeItem.name}
          </div>
          <div className="text-muted-foreground">
            {getKindLabel(activeItem)} · {formatBytes(activeItem.size)}
          </div>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            onClick={() => actions.onQuickLook(activeItem)}
          >
            <Eye className="mr-1 size-3" />
            快速查看
          </Button>
        </div>
      ) : null}
    </div>
  )
}

/* ===================== 4. 画廊视图 (Gallery) ===================== */

type GalleryViewProps = {
  items: FinderItem[]
  activeItem: FinderItem | null
  selectedPaths: Set<string>
  selectedItems: FinderItem[]
  tagsByPath: Record<string, FinderTagColor[]>
  canPaste: boolean
  actions: FinderItemActions
}

export const FinderGalleryView = ({
  items,
  activeItem,
  selectedPaths,
  selectedItems,
  tagsByPath,
  canPaste,
  actions,
}: GalleryViewProps) => {
  const current = activeItem ?? items[0] ?? null
  const previewKind = current ? getPreviewKind(current) : "other"

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      {/* 上方主舞台 */}
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden bg-muted/20 p-4">
        {current ? (
          previewKind === "image" ? (
            <img
              src={previewFileUrl(current.path)}
              alt={current.name}
              className="max-h-full max-w-full rounded-lg border object-contain shadow-sm"
            />
          ) : previewKind === "video" ? (
            <video
              src={previewFileUrl(current.path)}
              controls
              className="max-h-full max-w-full rounded-lg bg-black"
            >
              <track kind="captions" />
            </video>
          ) : previewKind === "audio" ? (
            <div className="flex flex-col items-center gap-4">
              <FileKindIcon item={current} className="size-20" />
              <audio
                src={previewFileUrl(current.path)}
                controls
                className="w-72"
              >
                <track kind="captions" />
              </audio>
            </div>
          ) : previewKind === "pdf" ? (
            <iframe
              src={previewFileUrl(current.path)}
              title={current.name}
              className="size-full rounded-lg border bg-white"
            />
          ) : (
            <div className="flex flex-col items-center gap-3 text-center">
              <FileKindIcon item={current} className="size-20" />
              <div className="text-base font-semibold">{current.name}</div>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Badge variant="secondary">{getKindLabel(current)}</Badge>
                <span>{formatBytes(current.size)}</span>
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() =>
                  current.kind === "dir"
                    ? actions.onOpenItem(current)
                    : actions.onQuickLook(current)
                }
              >
                {current.kind === "dir" ? "进入文件夹" : "快速查看"}
              </Button>
            </div>
          )
        ) : (
          <div className="text-xs text-muted-foreground">暂无可预览项目</div>
        )}
      </div>

      {/* 下方胶片缩略图条 */}
      <div className="flex items-center gap-2 overflow-x-auto border-t bg-background/85 p-2.5 select-none">
        {items.map((item) => {
          const selected =
            current?.path === item.path || selectedPaths.has(item.path)
          const isImage = getPreviewKind(item) === "image"
          const tags = tagsByPath[item.path] ?? []
          return (
            <ItemContextMenu
              key={item.path}
              item={item}
              selectedItems={selectedItems}
              tags={tags}
              canPaste={canPaste}
              actions={actions}
            >
              <button
                type="button"
                onClick={(e) => actions.onSelectItem(item, e)}
                onDoubleClick={() => actions.onOpenItem(item)}
                className={cn(
                  "flex w-20 shrink-0 cursor-pointer flex-col items-center gap-1 rounded-md p-1.5 transition",
                  selected
                    ? "bg-primary/14 ring-2 ring-primary"
                    : "hover:bg-muted/70"
                )}
              >
                <div className="flex size-12 items-center justify-center overflow-hidden rounded">
                  {isImage ? (
                    <img
                      src={previewFileUrl(item.path)}
                      alt={item.name}
                      loading="lazy"
                      className="size-full rounded object-cover"
                    />
                  ) : (
                    <FileKindIcon item={item} className="size-9" />
                  )}
                </div>
                <span className="w-full truncate text-[10px]">{item.name}</span>
              </button>
            </ItemContextMenu>
          )
        })}
      </div>
    </div>
  )
}
