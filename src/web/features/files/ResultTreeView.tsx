import { downloadFileUrl } from "@shared/client-api"
import { formatBytes, formatTimestamp } from "@shared/format"
import { RecycleActionButton } from "@web/components/custom/RecycleActionButton"
import { Badge } from "@web/components/ui/badge"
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@web/components/ui/dropdown-menu"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@web/components/ui/input-group"
import { ScrollArea } from "@web/components/ui/scroll-area"
import { cn } from "@web/lib/utils"
import {
  ArrowDownWideNarrow,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  ClipboardCopy,
  Copy,
  Download,
  Eye,
  Folder,
  FolderHeart,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Minimize2,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Scissors,
  Search,
  Trash2,
  X,
} from "lucide-react"
import { useMemo, useState } from "react"
import { FileKindIcon } from "./FileKindIcon"
import type { FinderItemActions } from "./FilesViews"
import {
  buildResultTree,
  collectAllDirPaths,
  dirNodeToFinderItem,
  type ResultTreeDirNode,
} from "./resultTree"
import type { FinderItem, ResultTreeSortBy } from "./types"

export type TreeDeleteRequest = {
  title: string
  description: string
  confirmLabel: string
  permanent: boolean
  paths: string[]
  displayItems: { path: string; kind: "dir" | "file" }[]
}

type Props = {
  items: FinderItem[]
  selectedItem: FinderItem | null
  sortBy: ResultTreeSortBy
  compact: boolean
  itemActions: FinderItemActions
  onSortByChange: (sortBy: ResultTreeSortBy) => void
  onToggleCompact: () => void
  onSelectItem: (item: FinderItem) => void
  onQuickLook: (item: FinderItem) => void
  onOpenDirectory: (dirPath: string) => void
  onRequestDelete: (request: TreeDeleteRequest) => void
}

const TREE_SORT_LABELS: Record<ResultTreeSortBy, string> = {
  size: "按总大小",
  count: "按文件数",
  name: "按目录名",
  modified: "按修改时间",
}

type TreeMenuEntry =
  | { kind: "separator"; key: string }
  | {
      kind: "item"
      key: string
      label: string
      icon: typeof Eye
      destructive?: boolean
      onSelect: () => void
    }

/** 右键菜单与行尾「...」下拉菜单共用同一份条目定义，避免两套菜单漂移。 */
const renderTreeMenuEntries = (
  entries: readonly TreeMenuEntry[],
  variant: "context" | "dropdown"
) => {
  const Item = variant === "context" ? ContextMenuItem : DropdownMenuItem
  const Separator =
    variant === "context" ? ContextMenuSeparator : DropdownMenuSeparator
  return entries.map((entry) => {
    if (entry.kind === "separator") {
      return <Separator key={entry.key} />
    }
    const Icon = entry.icon
    return (
      <Item
        key={entry.key}
        variant={entry.destructive ? "destructive" : "default"}
        onClick={entry.onSelect}
      >
        <Icon className="size-3.5" />
        <span className="truncate">{entry.label}</span>
      </Item>
    )
  })
}

type BranchProps = {
  node: ResultTreeDirNode
  depth: number
  expandedDirs: Set<string>
  checkedPaths: Set<string>
  selectedPath: string | null
  itemActions: FinderItemActions
  onToggleExpand: (dirPath: string) => void
  onToggleCheck: (path: string, checked: boolean) => void
  onSelectDir: (node: ResultTreeDirNode) => void
  onSelectFile: (file: FinderItem) => void
  onQuickLook: (file: FinderItem) => void
  onOpenDirectory: (dirPath: string) => void
  onDeleteMatchedFiles: (node: ResultTreeDirNode, permanent: boolean) => void
  onDeleteDirectory: (node: ResultTreeDirNode, permanent: boolean) => void
  onDeleteFile: (file: FinderItem, permanent: boolean) => void
}

const TreeDirBranch = ({
  node,
  depth,
  expandedDirs,
  checkedPaths,
  selectedPath,
  itemActions,
  onToggleExpand,
  onToggleCheck,
  onSelectDir,
  onSelectFile,
  onQuickLook,
  onOpenDirectory,
  onDeleteMatchedFiles,
  onDeleteDirectory,
  onDeleteFile,
}: BranchProps) => {
  const expanded = expandedDirs.has(node.path)
  const isSelected = selectedPath === node.path
  const isChecked = checkedPaths.has(node.path)
  const hasChildren = node.subdirs.length > 0 || node.files.length > 0
  const indentPx = Math.min(depth, 8) * 16
  const dirItem = dirNodeToFinderItem(node)

  const dirMenuEntries: TreeMenuEntry[] = [
    {
      kind: "item",
      key: "open",
      label: "进入此目录",
      icon: FolderOpen,
      onSelect: () => onOpenDirectory(node.path),
    },
    {
      kind: "item",
      key: "open-tab",
      label: "在新标签页中打开",
      icon: FolderPlus,
      onSelect: () => itemActions.onOpenInNewTab(dirItem),
    },
    {
      kind: "item",
      key: "quicklook",
      label: "快速查看",
      icon: Eye,
      onSelect: () => onQuickLook(dirItem),
    },
    { kind: "separator", key: "sep-1" },
    {
      kind: "item",
      key: "update-dir-index",
      label: "更新此目录索引",
      icon: RefreshCw,
      onSelect: () => itemActions.onUpdateDirIndex(dirItem),
    },
    {
      kind: "item",
      key: "favorite",
      label: "添加到个人收藏",
      icon: FolderHeart,
      onSelect: () => itemActions.onAddFavorite(dirItem),
    },
    {
      kind: "item",
      key: "copy-path",
      label: "复制路径",
      icon: Copy,
      onSelect: () => itemActions.onCopyPath(dirItem),
    },
    {
      kind: "item",
      key: "rename",
      label: "重命名",
      icon: Pencil,
      onSelect: () => itemActions.onRename(dirItem),
    },
    {
      kind: "item",
      key: "copy-to",
      label: "复制到…",
      icon: Copy,
      onSelect: () => itemActions.onCopyTo([dirItem]),
    },
    {
      kind: "item",
      key: "move-to",
      label: "移动到…",
      icon: FolderInput,
      onSelect: () => itemActions.onMoveTo([dirItem]),
    },
    { kind: "separator", key: "sep-2" },
    ...(node.matchedFileCount > 0
      ? [
          {
            kind: "item" as const,
            key: "recycle-matched",
            label: `仅回收匹配文件（${node.matchedFileCount} 个 · ${formatBytes(node.totalSize)}）`,
            icon: Trash2,
            onSelect: () => onDeleteMatchedFiles(node, false),
          },
        ]
      : []),
    {
      kind: "item",
      key: "recycle-dir",
      label: `回收整个目录「${node.leafName}」`,
      icon: Trash2,
      onSelect: () => onDeleteDirectory(node, false),
    },
    ...(node.matchedFileCount > 0
      ? [
          {
            kind: "item" as const,
            key: "delete-matched",
            label: `删除匹配文件（${node.matchedFileCount} 个 · ${formatBytes(node.totalSize)}）`,
            icon: Trash2,
            destructive: true,
            onSelect: () => onDeleteMatchedFiles(node, true),
          },
        ]
      : []),
    {
      kind: "item",
      key: "delete-dir",
      label: `删除整个目录「${node.leafName}」`,
      icon: Trash2,
      destructive: true,
      onSelect: () => onDeleteDirectory(node, true),
    },
  ]

  return (
    <div>
      <ContextMenu>
        <ContextMenuTrigger>
          <div
            className={cn(
              "group flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs transition-colors",
              isSelected ? "bg-primary/12 text-foreground" : "hover:bg-muted/60"
            )}
            style={{ paddingLeft: `${8 + indentPx}px` }}
          >
            <button
              type="button"
              className={cn(
                "flex size-5 shrink-0 cursor-pointer items-center justify-center rounded hover:bg-muted",
                !hasChildren && "invisible"
              )}
              aria-label={
                expanded
                  ? `收起目录 ${node.leafName}`
                  : `展开目录 ${node.leafName}`
              }
              aria-expanded={expanded}
              onClick={() => onToggleExpand(node.path)}
            >
              {expanded ? (
                <ChevronDown className="size-3.5 text-muted-foreground" />
              ) : (
                <ChevronRight className="size-3.5 text-muted-foreground" />
              )}
            </button>

            <Checkbox
              checked={isChecked}
              aria-label={`选择目录 ${node.path}`}
              onCheckedChange={(checked) =>
                onToggleCheck(node.path, Boolean(checked))
              }
            />

            <button
              type="button"
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
              title={node.path}
              onClick={() => {
                onSelectDir(node)
                if (hasChildren) onToggleExpand(node.path)
              }}
            >
              {expanded ? (
                <FolderOpen className="size-4 shrink-0 fill-sky-400/25 text-sky-500" />
              ) : (
                <Folder className="size-4 shrink-0 fill-sky-400/25 text-sky-500" />
              )}
              <span className="min-w-0 truncate">
                {node.prefixLabel ? (
                  <span className="text-muted-foreground">
                    {node.prefixLabel}
                  </span>
                ) : null}
                <span className="font-medium">{node.leafName}</span>
              </span>
            </button>

            <div className="flex shrink-0 items-center gap-1.5">
              <Badge
                variant="secondary"
                className="h-5 px-1.5 font-mono text-[10px]"
              >
                {node.matchedFileCount.toLocaleString()} 个
              </Badge>
              <span className="hidden w-18 text-right font-mono text-[11px] text-muted-foreground sm:inline">
                {formatBytes(node.totalSize)}
              </span>

              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`进入目录 ${node.leafName}`}
                title="进入此真实目录"
                onClick={() => onOpenDirectory(node.path)}
              >
                <FolderOpen className="size-3.5" />
              </Button>

              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`目录 ${node.leafName} 操作菜单`}
                      title="更多操作"
                    >
                      <MoreHorizontal className="size-3.5" />
                    </Button>
                  }
                />
                <DropdownMenuContent align="end" className="w-64">
                  {renderTreeMenuEntries(dirMenuEntries, "dropdown")}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent className="w-64">
          {renderTreeMenuEntries(dirMenuEntries, "context")}
        </ContextMenuContent>
      </ContextMenu>

      {expanded ? (
        <div>
          {node.subdirs.map((sub) => (
            <TreeDirBranch
              key={sub.path}
              node={sub}
              depth={depth + 1}
              expandedDirs={expandedDirs}
              checkedPaths={checkedPaths}
              selectedPath={selectedPath}
              itemActions={itemActions}
              onToggleExpand={onToggleExpand}
              onToggleCheck={onToggleCheck}
              onSelectDir={onSelectDir}
              onSelectFile={onSelectFile}
              onQuickLook={onQuickLook}
              onOpenDirectory={onOpenDirectory}
              onDeleteMatchedFiles={onDeleteMatchedFiles}
              onDeleteDirectory={onDeleteDirectory}
              onDeleteFile={onDeleteFile}
            />
          ))}

          {node.files.map((file) => {
            const fileSelected = selectedPath === file.path
            const fileChecked = checkedPaths.has(file.path)
            const fileIndentPx = Math.min(depth + 1, 8) * 16 + 24
            const fileMenuEntries: TreeMenuEntry[] = [
              {
                kind: "item",
                key: "preview",
                label: "预览",
                icon: Eye,
                onSelect: () => onQuickLook(file),
              },
              {
                kind: "item",
                key: "reveal",
                label: "在所在目录中显示",
                icon: FolderInput,
                onSelect: () => itemActions.onRevealParent(file),
              },
              {
                kind: "item",
                key: "download",
                label: "下载",
                icon: Download,
                onSelect: () => {
                  window.open(downloadFileUrl(file.path), "_blank")
                },
              },
              { kind: "separator", key: "sep-1" },
              {
                kind: "item",
                key: "copy-clip",
                label: "拷贝",
                icon: ClipboardCopy,
                onSelect: () => itemActions.onCopyClipboard([file]),
              },
              {
                kind: "item",
                key: "cut-clip",
                label: "剪切",
                icon: Scissors,
                onSelect: () => itemActions.onCutClipboard([file]),
              },
              {
                kind: "item",
                key: "copy-to",
                label: "复制到…",
                icon: Copy,
                onSelect: () => itemActions.onCopyTo([file]),
              },
              {
                kind: "item",
                key: "move-to",
                label: "移动到…",
                icon: FolderInput,
                onSelect: () => itemActions.onMoveTo([file]),
              },
              {
                kind: "item",
                key: "rename",
                label: "重命名",
                icon: Pencil,
                onSelect: () => itemActions.onRename(file),
              },
              {
                kind: "item",
                key: "copy-path",
                label: "复制路径",
                icon: Copy,
                onSelect: () => itemActions.onCopyPath(file),
              },
              { kind: "separator", key: "sep-2" },
              {
                kind: "item",
                key: "recycle",
                label: "回收",
                icon: Trash2,
                onSelect: () => onDeleteFile(file, false),
              },
              {
                kind: "item",
                key: "delete",
                label: "删除",
                icon: Trash2,
                destructive: true,
                onSelect: () => onDeleteFile(file, true),
              },
            ]
            return (
              <ContextMenu key={file.path}>
                <ContextMenuTrigger>
                  <div
                    className={cn(
                      "group flex items-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors",
                      fileSelected
                        ? "bg-primary/15 text-foreground"
                        : "hover:bg-muted/50"
                    )}
                    style={{ paddingLeft: `${8 + fileIndentPx}px` }}
                  >
                    <Checkbox
                      checked={fileChecked}
                      aria-label={`选择文件 ${file.name}`}
                      onCheckedChange={(checked) =>
                        onToggleCheck(file.path, Boolean(checked))
                      }
                    />

                    <button
                      type="button"
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
                      title={file.path}
                      onClick={() => onSelectFile(file)}
                      onDoubleClick={() => onQuickLook(file)}
                    >
                      <FileKindIcon item={file} className="size-3.5" />
                      <span className="min-w-0 flex-1 truncate">
                        {file.name}
                      </span>
                    </button>

                    <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                      {formatBytes(file.size)}
                    </span>
                    <span className="hidden w-32 shrink-0 text-right font-mono text-[10px] text-muted-foreground lg:inline">
                      {file.modified > 0 ? formatTimestamp(file.modified) : "—"}
                    </span>

                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`预览 ${file.name}`}
                      title="预览"
                      onClick={() => onQuickLook(file)}
                    >
                      <Eye className="size-3.5" />
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label={`文件 ${file.name} 操作菜单`}
                            title="更多操作"
                          >
                            <MoreHorizontal className="size-3.5" />
                          </Button>
                        }
                      />
                      <DropdownMenuContent align="end" className="w-48">
                        {renderTreeMenuEntries(fileMenuEntries, "dropdown")}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </ContextMenuTrigger>
                <ContextMenuContent className="w-48">
                  {renderTreeMenuEntries(fileMenuEntries, "context")}
                </ContextMenuContent>
              </ContextMenu>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

export const ResultTreeView = ({
  items,
  selectedItem,
  sortBy,
  compact,
  itemActions,
  onSortByChange,
  onToggleCompact,
  onSelectItem,
  onQuickLook,
  onOpenDirectory,
  onRequestDelete,
}: Props) => {
  const [filterText, setFilterText] = useState("")
  const [expandedOverride, setExpandedOverride] = useState<Set<string> | null>(
    null
  )
  const [checkedMap, setCheckedMap] = useState<Map<string, "dir" | "file">>(
    () => new Map()
  )

  const tree = useMemo(
    () =>
      buildResultTree(items, {
        compactSingleChild: compact,
        sortBy,
        filterText,
      }),
    [items, compact, sortBy, filterText]
  )

  // 默认自动展开唯一根节点（或用户手动展开集合）
  const expandedDirs = useMemo(() => {
    if (expandedOverride !== null) return expandedOverride
    if (tree.roots.length === 1) {
      return new Set([tree.roots[0].path])
    }
    return new Set<string>()
  }, [expandedOverride, tree.roots])

  const checkedPaths = useMemo(() => new Set(checkedMap.keys()), [checkedMap])

  const handleToggleExpand = (dirPath: string) => {
    setExpandedOverride((prev) => {
      const base =
        prev !== null
          ? new Set(prev)
          : tree.roots.length === 1
            ? new Set([tree.roots[0].path])
            : new Set<string>()
      if (base.has(dirPath)) base.delete(dirPath)
      else base.add(dirPath)
      return base
    })
  }

  const handleExpandAll = () => {
    setExpandedOverride(new Set(collectAllDirPaths(tree.roots)))
  }

  const handleCollapseAll = () => {
    setExpandedOverride(new Set())
  }

  const handleToggleCheck = (
    path: string,
    kind: "dir" | "file",
    checked: boolean
  ) => {
    setCheckedMap((prev) => {
      const next = new Map(prev)
      if (checked) next.set(path, kind)
      else next.delete(path)
      return next
    })
  }

  const handleBatchDelete = (permanent: boolean) => {
    if (checkedMap.size === 0) return
    const displayItems = Array.from(checkedMap.entries()).map(
      ([path, kind]) => ({ path, kind })
    )
    const dirCount = displayItems.filter((i) => i.kind === "dir").length
    const fileCount = displayItems.length - dirCount
    const verb = permanent ? "永久删除" : "回收"
    onRequestDelete({
      title: `${verb}已勾选的 ${displayItems.length} 项？`,
      description: permanent
        ? dirCount > 0
          ? `包含 ${dirCount} 个整个目录${fileCount > 0 ? `和 ${fileCount} 个文件` : ""}。删除整个目录会移除目录内所有文件（含非当前筛选类型的文件），此操作不可恢复：`
          : `将从磁盘永久删除以下 ${fileCount} 个文件，此操作不可恢复：`
        : dirCount > 0
          ? `包含 ${dirCount} 个整个目录${fileCount > 0 ? `和 ${fileCount} 个文件` : ""}。以下项目将移入系统废纸篓：`
          : `以下 ${fileCount} 个文件将移入系统废纸篓：`,
      confirmLabel:
        dirCount > 0
          ? `${verb}这 ${displayItems.length} 项`
          : `${verb}这 ${fileCount} 个文件`,
      permanent,
      paths: displayItems.map((i) => i.path),
      displayItems,
    })
    setCheckedMap(new Map())
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* 树控制条 */}
      <div className="flex flex-wrap items-center gap-2 border-b bg-muted/15 px-3 py-1.5 text-xs">
        <span className="text-muted-foreground">
          <strong>{tree.totalDirs.toLocaleString()}</strong> 个目录 ·{" "}
          <strong>{tree.totalFiles.toLocaleString()}</strong> 个文件 ·{" "}
          <span className="font-mono">{formatBytes(tree.totalSize)}</span>
        </span>

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <InputGroup className="h-7 w-40 sm:w-52">
            <InputGroupAddon>
              <Search aria-hidden="true" />
            </InputGroupAddon>
            <InputGroupInput
              value={filterText}
              onChange={(event) => setFilterText(event.target.value)}
              placeholder="筛选路径或文件名…"
              className="text-xs"
              aria-label="在结果树中筛选"
            />
            {filterText ? (
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  size="icon-xs"
                  onClick={() => setFilterText("")}
                  aria-label="清空树内筛选"
                >
                  <X aria-hidden="true" />
                </InputGroupButton>
              </InputGroupAddon>
            ) : null}
          </InputGroup>

          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="outline" size="xs" className="h-7 gap-1">
                  <ArrowDownWideNarrow className="size-3.5" />
                  <span>{TREE_SORT_LABELS[sortBy]}</span>
                </Button>
              }
            />
            <DropdownMenuContent align="end">
              <DropdownMenuRadioGroup
                value={sortBy}
                onValueChange={(v) => onSortByChange(v as ResultTreeSortBy)}
              >
                {(Object.keys(TREE_SORT_LABELS) as ResultTreeSortBy[]).map(
                  (key) => (
                    <DropdownMenuRadioItem key={key} value={key}>
                      {TREE_SORT_LABELS[key]}
                    </DropdownMenuRadioItem>
                  )
                )}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>

          <Button
            type="button"
            variant={compact ? "secondary" : "outline"}
            size="xs"
            className="h-7 gap-1"
            onClick={onToggleCompact}
            title="折叠中间仅有一个子目录的空路径链"
          >
            <Minimize2 className="size-3.5" />
            <span className="hidden sm:inline">压缩路径</span>
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={handleExpandAll}
            aria-label="全部展开"
            title="全部展开"
          >
            <ChevronsUpDown className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={handleCollapseAll}
            aria-label="全部收起"
            title="全部收起"
          >
            <ChevronsDownUp className="size-3.5" />
          </Button>
        </div>
      </div>

      {/* 勾选批量操作栏 */}
      {checkedMap.size > 0 ? (
        <div className="flex items-center justify-between gap-2 border-b bg-destructive/8 px-3 py-1.5 text-xs">
          <span>
            已勾选 <strong>{checkedMap.size}</strong> 项
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => setCheckedMap(new Map())}
            >
              取消勾选
            </Button>
            <RecycleActionButton
              size="xs"
              variant="destructive"
              label={`回收选中 (${checkedMap.size})`}
              permanentLabel={`删除选中 (${checkedMap.size})`}
              onRecycle={() => handleBatchDelete(false)}
              onPermanentDelete={() => handleBatchDelete(true)}
            />
          </div>
        </div>
      ) : null}

      {/* 目录树主体 */}
      {tree.roots.length === 0 ? (
        <div className="flex flex-1 items-center justify-center p-6 text-xs text-muted-foreground">
          没有匹配筛选条件的目录或文件
        </div>
      ) : (
        <ScrollArea className="min-h-0 flex-1">
          <div className="flex flex-col gap-0.5 p-2">
            {tree.roots.map((root) => (
              <TreeDirBranch
                key={root.path}
                node={root}
                depth={0}
                expandedDirs={expandedDirs}
                checkedPaths={checkedPaths}
                selectedPath={selectedItem?.path ?? null}
                itemActions={itemActions}
                onToggleExpand={handleToggleExpand}
                onToggleCheck={(path, checked) => {
                  const isFile = items.some(
                    (i) => i.path === path && i.kind === "file"
                  )
                  handleToggleCheck(path, isFile ? "file" : "dir", checked)
                }}
                onSelectDir={(node) => onSelectItem(dirNodeToFinderItem(node))}
                onSelectFile={onSelectItem}
                onQuickLook={onQuickLook}
                onOpenDirectory={onOpenDirectory}
                onDeleteMatchedFiles={(node, permanent) =>
                  onRequestDelete({
                    title: `${permanent ? "永久删除" : "回收"}「${node.leafName}」下的 ${node.matchedFileCount} 个匹配文件？`,
                    description: permanent
                      ? `仅删除此目录（含子目录）下当前命中的 ${node.matchedFileCount} 个文件（共 ${formatBytes(node.totalSize)}），不会删除同目录下的其他类型文件。此操作不可恢复：`
                      : `仅将此目录（含子目录）下当前命中的 ${node.matchedFileCount} 个文件（共 ${formatBytes(node.totalSize)}）移入系统废纸篓，不影响同目录下的其他类型文件：`,
                    confirmLabel: `${permanent ? "永久删除" : "回收"}这 ${node.matchedFileCount} 个文件`,
                    permanent,
                    paths: node.allMatchedFilePaths,
                    displayItems: node.allMatchedFilePaths.map((p) => ({
                      path: p,
                      kind: "file" as const,
                    })),
                  })
                }
                onDeleteDirectory={(node, permanent) =>
                  onRequestDelete({
                    title: `${permanent ? "永久删除" : "回收"}整个目录「${node.leafName}」？`,
                    description: permanent
                      ? `将从磁盘永久移除整个目录及其内部的全部文件与子目录（不仅限于当前筛选命中的 ${node.matchedFileCount} 个文件），此操作不可恢复：`
                      : `将把整个目录及其内部的全部文件与子目录移入系统废纸篓（不仅限于当前筛选命中的 ${node.matchedFileCount} 个文件）：`,
                    confirmLabel: `${permanent ? "永久删除" : "回收"}目录「${node.leafName}」`,
                    permanent,
                    paths: [node.path],
                    displayItems: [{ path: node.path, kind: "dir" }],
                  })
                }
                onDeleteFile={(file, permanent) =>
                  onRequestDelete({
                    title: `${permanent ? "永久删除" : "回收"}文件「${file.name}」？`,
                    description: permanent
                      ? `将从磁盘永久删除此文件（${formatBytes(file.size)}），此操作不可恢复：`
                      : `将把此文件（${formatBytes(file.size)}）移入系统废纸篓：`,
                    confirmLabel: permanent ? "永久删除此文件" : "回收此文件",
                    permanent,
                    paths: [file.path],
                    displayItems: [{ path: file.path, kind: "file" }],
                  })
                }
              />
            ))}
          </div>
        </ScrollArea>
      )}
    </div>
  )
}
