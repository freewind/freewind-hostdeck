import { ArrowDown, ArrowRight, ArrowUp, Folder } from "lucide-react"
import { FileIcon } from "@/components/freewind/file-icon"

/** 行内类型图标：目录与文件共用同一份扩展名映射。 */
const EntryTypeIcon = ({
  kind,
  name,
  className,
}: {
  kind: "dir" | "file"
  name: string
  className?: string
}) => {
  if (kind === "dir") return <Folder className={className} />
  return <FileIcon fileName={name} fileTypeIcons size={16} />
}

import type { FileEntry } from "@shared/api-contract"
import { formatBytes, formatTimestamp } from "@shared/format"
import { Button } from "@web/components/ui/button"
import { Checkbox } from "@web/components/ui/checkbox"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@web/components/ui/context-menu"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@web/components/ui/empty"
import { ScrollArea } from "@web/components/ui/scroll-area"
import { Skeleton } from "@web/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@web/components/ui/table"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@web/components/ui/tooltip"
import type { EntryAction } from "@web/features/files/actions"
import { type FileSortKey, sortEntries } from "@web/features/files/domain"
import { readDragPaths, writeDragPaths } from "@web/features/files/drag"
import { resolveDropAction } from "@web/features/files/finderWorkspace"
import type { FilesModel } from "@web/features/files/useFiles"
import { useIsDesktop } from "@web/hooks/use-is-desktop"
import { cn } from "@web/lib/utils"
import { Fragment, useMemo, useState } from "react"
import { SearchResults } from "./SearchResults"

type FileTableProps = {
  model: FilesModel
  rowActions: EntryAction[]
  showSearchResults?: boolean
  draggingPaths?: readonly string[]
  onDragStartPaths?: (paths: string[]) => void
  onDragEndPaths?: () => void
  onDropToPath?: (
    destDir: string,
    sourcePaths: string[],
    altKeyCopy: boolean
  ) => void
}

/** 右侧文件表：排序与勾选都在本组件内，不上升为跨组件状态。 */
export const FileTable = ({
  model,
  rowActions,
  showSearchResults = true,
  draggingPaths = [],
  onDragStartPaths,
  onDragEndPaths,
  onDropToPath,
}: FileTableProps) => {
  const isDesktop = useIsDesktop()
  const [sortKey, setSortKey] = useState<FileSortKey>("name")
  const [descending, setDescending] = useState(false)
  const [paneDropOver, setPaneDropOver] = useState(false)

  const rows = useMemo(
    () => sortEntries(model.entries, sortKey, descending),
    [model.entries, sortKey, descending]
  )

  const allPaths = rows.map((entry) => entry.path)
  const selectedCount = allPaths.filter((path) => model.isSelected(path)).length
  const allChecked = allPaths.length > 0 && selectedCount === allPaths.length
  const someChecked = selectedCount > 0 && !allChecked

  const onSort = (key: FileSortKey) => {
    if (key === sortKey) {
      setDescending((value) => !value)
      return
    }
    setSortKey(key)
    setDescending(true)
  }

  return (
    <section
      aria-label="文件列表区域"
      className={cn(
        "flex h-full min-h-0 flex-col transition-colors",
        paneDropOver && "bg-primary/5 ring-2 ring-inset ring-primary/40"
      )}
      onDragOver={(event) => {
        if (!onDropToPath || !model.currentPath) return
        event.preventDefault()
        event.dataTransfer.dropEffect = event.altKey ? "copy" : "move"
        if (!paneDropOver) setPaneDropOver(true)
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setPaneDropOver(false)
        }
      }}
      onDrop={(event) => {
        setPaneDropOver(false)
        if (!onDropToPath || !model.currentPath) return
        event.preventDefault()
        const paths = readDragPaths(event.dataTransfer, draggingPaths)
        onDropToPath(model.currentPath, paths, event.altKey)
      }}
    >
      <div className="flex items-center gap-3 border-b px-3 py-2 text-xs text-muted-foreground">
        <span>{rows.length} 个条目</span>
        {selectedCount > 0 ? <span>已选 {selectedCount} 项</span> : null}
        {model.isFetching ? <span>读取中…</span> : null}
      </div>

      {showSearchResults ? <SearchResults model={model} /> : null}

      {model.isLoading && rows.length === 0 ? (
        <div className="flex flex-col gap-1 p-3">
          {[0, 1, 2, 3, 4, 5, 6].map((index) => (
            <Skeleton key={index} className="h-7 w-full" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <Empty className="flex-1">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Folder />
            </EmptyMedia>
            <EmptyTitle>这个目录是空的</EmptyTitle>
            <EmptyDescription>{model.currentPath}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        // key 跟着当前目录变：切目录后列表回到顶部，
        // 而左侧树的展开状态与滚动位置不受影响（它不在这里）
        <ScrollArea key={model.currentPath} className="min-h-0 flex-1">
          <Table>
            <TableHeader className="sticky top-0 bg-background">
              <TableRow>
                <TableHead className="w-[1%] whitespace-nowrap">
                  <Checkbox
                    aria-label="全选当前目录"
                    checked={allChecked}
                    indeterminate={someChecked}
                    onCheckedChange={(checked) =>
                      model.setSelectedForPaths(checked === true, allPaths)
                    }
                  />
                </TableHead>
                <SortHeader
                  label="名称"
                  sortKey="name"
                  activeKey={sortKey}
                  descending={descending}
                  onSort={onSort}
                />
                {isDesktop ? (
                  <SortHeader
                    label="大小"
                    sortKey="size"
                    activeKey={sortKey}
                    descending={descending}
                    onSort={onSort}
                    className="w-[1%] whitespace-nowrap"
                  />
                ) : null}
                <SortHeader
                  label="修改时间"
                  sortKey="modified"
                  activeKey={sortKey}
                  descending={descending}
                  onSort={onSort}
                  className="w-[1%] whitespace-nowrap"
                />
              </TableRow>
            </TableHeader>
            <TableBody>
              {model.canGoUp ? (
                <TableRow
                  className="cursor-default"
                  onDoubleClick={model.goToParent}
                >
                  <TableCell />
                  <TableCell colSpan={isDesktop ? 3 : 2}>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={model.goToParent}
                    >
                      <ArrowUp />
                      返回上一层
                    </Button>
                  </TableCell>
                </TableRow>
              ) : null}
              {rows.map((entry) => (
                <FileRow
                  key={entry.path}
                  model={model}
                  entry={entry}
                  actions={rowActions}
                  draggingPaths={draggingPaths}
                  onDragStartPaths={onDragStartPaths}
                  onDragEndPaths={onDragEndPaths}
                  onDropToPath={onDropToPath}
                />
              ))}
            </TableBody>
          </Table>
        </ScrollArea>
      )}
    </section>
  )
}

type SortHeaderProps = {
  label: string
  sortKey: FileSortKey
  activeKey: FileSortKey
  descending: boolean
  onSort: (key: FileSortKey) => void
  className?: string
}

/** 可排序表头：排序状态同时给屏幕阅读器（aria-sort），不只靠图标。 */
const SortHeader = ({
  label,
  sortKey,
  activeKey,
  descending,
  onSort,
  className,
}: SortHeaderProps) => (
  <TableHead
    className={className}
    aria-sort={
      activeKey === sortKey ? (descending ? "descending" : "ascending") : "none"
    }
  >
    <Button
      size="sm"
      variant="ghost"
      className={cn("-ml-2", activeKey === sortKey && "text-foreground")}
      onClick={() => onSort(sortKey)}
    >
      {label}
      {activeKey === sortKey ? descending ? <ArrowDown /> : <ArrowUp /> : null}
    </Button>
  </TableHead>
)

type FileRowProps = {
  model: FilesModel
  entry: FileEntry
  actions: EntryAction[]
  draggingPaths: readonly string[]
  onDragStartPaths?: (paths: string[]) => void
  onDragEndPaths?: () => void
  onDropToPath?: (
    destDir: string,
    sourcePaths: string[],
    altKeyCopy: boolean
  ) => void
}

const FileRow = ({
  model,
  entry,
  actions,
  draggingPaths,
  onDragStartPaths,
  onDragEndPaths,
  onDropToPath,
}: FileRowProps) => {
  const isDesktop = useIsDesktop()
  const selected = model.isSelected(entry.path)
  const [dropActive, setDropActive] = useState(false)
  // 体量过大未能即时刷新的目录：索引里的大小已过期，不能当成当前值
  const isStaleDir = (model.indexStatus?.staleDirs ?? []).some(
    (dir) => entry.path === dir || entry.path.startsWith(`${dir}/`)
  )

  return (
    <ContextMenu
      onOpenChange={(open) => {
        // 右键未选中的行时，先把它变成唯一样本，菜单动作才对得上
        if (open && !selected) {
          model.selectOnly(entry.path)
        }
      }}
    >
      <ContextMenuTrigger
        render={
          <TableRow
            draggable
            data-state={selected ? "selected" : undefined}
            className={cn(
              "cursor-default",
              dropActive && "bg-primary/15 ring-1 ring-inset ring-primary"
            )}
            onDragStart={(event) => {
              const paths = selected ? [...model.selected] : [entry.path]
              writeDragPaths(event.dataTransfer, paths)
              onDragStartPaths?.(paths)
            }}
            onDragEnd={() => {
              setDropActive(false)
              onDragEndPaths?.()
            }}
            onDragOver={(event) => {
              if (entry.kind !== "dir" || !onDropToPath) return
              const sources = readDragPaths(event.dataTransfer, draggingPaths)
              const check = resolveDropAction({
                sourcePaths: sources,
                destDir: entry.path,
                altKeyCopy: event.altKey,
              })
              if (!check.allowed) return
              event.preventDefault()
              event.stopPropagation()
              event.dataTransfer.dropEffect = event.altKey ? "copy" : "move"
              if (!dropActive) setDropActive(true)
            }}
            onDragLeave={() => {
              if (dropActive) setDropActive(false)
            }}
            onDrop={(event) => {
              if (entry.kind !== "dir" || !onDropToPath) return
              event.preventDefault()
              event.stopPropagation()
              setDropActive(false)
              const sources = readDragPaths(event.dataTransfer, draggingPaths)
              onDropToPath(entry.path, sources, event.altKey)
            }}
            onClick={() => model.selectOnly(entry.path)}
            onDoubleClick={() => {
              if (entry.kind === "dir") {
                model.enterDirectory(entry.path)
              }
            }}
          />
        }
      >
        <TableCell onClick={(event) => event.stopPropagation()}>
          <Checkbox
            aria-label={`选择 ${entry.name}`}
            checked={selected}
            onCheckedChange={(checked) =>
              model.toggleSelected(entry.path, checked === true)
            }
          />
        </TableCell>
        <TableCell className="max-w-0">
          <div className="flex items-center gap-2">
            <EntryTypeIcon
              kind={entry.kind}
              name={entry.name}
              className="shrink-0 text-muted-foreground"
            />
            <Tooltip>
              <TooltipTrigger
                render={
                  <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                }
              />
              <TooltipContent className="max-w-lg break-all">
                {entry.name}
              </TooltipContent>
            </Tooltip>
            {entry.kind === "dir" ? (
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`进入 ${entry.name}`}
                onClick={(event) => {
                  event.stopPropagation()
                  model.enterDirectory(entry.path)
                }}
              >
                <ArrowRight />
              </Button>
            ) : null}
          </div>
        </TableCell>
        {isDesktop ? (
          <TableCell className="text-muted-foreground tabular-nums">
            {isStaleDir ? (
              <span className="text-destructive">待重建</span>
            ) : entry.kind === "dir" ? (
              entry.size > 0 ? (
                formatBytes(entry.size)
              ) : (
                "—"
              )
            ) : (
              formatBytes(entry.size)
            )}
          </TableCell>
        ) : null}
        <TableCell className="w-32 text-muted-foreground md:w-40">
          {formatTimestamp(entry.modified)}
        </TableCell>
      </ContextMenuTrigger>
      <ContextMenuContent>
        {actions.map((action, index) => (
          <Fragment key={action.key}>
            {action.destructive && !actions[index - 1]?.destructive ? (
              <ContextMenuSeparator />
            ) : null}
            <ContextMenuItem
              variant={action.destructive ? "destructive" : "default"}
              disabled={action.disabled}
              onClick={action.run}
            >
              <action.icon />
              {action.label}
            </ContextMenuItem>
          </Fragment>
        ))}
      </ContextMenuContent>
    </ContextMenu>
  )
}
