import { formatBytes, formatTimestamp } from "@shared/format"
import { Badge } from "@web/components/ui/badge"
import { Button } from "@web/components/ui/button"
import { Checkbox } from "@web/components/ui/checkbox"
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
  Eye,
  Folder,
  FolderOpen,
  Minimize2,
  Search,
  Trash2,
  X,
} from "lucide-react"
import { useMemo, useState } from "react"
import { FileKindIcon } from "./FileKindIcon"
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
  paths: string[]
  displayItems: { path: string; kind: "dir" | "file" }[]
}

type Props = {
  items: FinderItem[]
  selectedItem: FinderItem | null
  sortBy: ResultTreeSortBy
  compact: boolean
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

type BranchProps = {
  node: ResultTreeDirNode
  depth: number
  expandedDirs: Set<string>
  checkedPaths: Set<string>
  selectedPath: string | null
  onToggleExpand: (dirPath: string) => void
  onToggleCheck: (path: string, checked: boolean) => void
  onSelectDir: (node: ResultTreeDirNode) => void
  onSelectFile: (file: FinderItem) => void
  onQuickLook: (file: FinderItem) => void
  onOpenDirectory: (dirPath: string) => void
  onDeleteMatchedFiles: (node: ResultTreeDirNode) => void
  onDeleteDirectory: (node: ResultTreeDirNode) => void
  onDeleteFile: (file: FinderItem) => void
}

const TreeDirBranch = ({
  node,
  depth,
  expandedDirs,
  checkedPaths,
  selectedPath,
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

  return (
    <div>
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
            expanded ? `收起目录 ${node.leafName}` : `展开目录 ${node.leafName}`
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
              <span className="text-muted-foreground">{node.prefixLabel}</span>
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
                  aria-label={`删除目录 ${node.leafName} 或其下匹配文件`}
                  title="删除此目录下匹配文件或整个目录"
                  className="text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              }
            />
            <DropdownMenuContent align="end" className="w-64">
              {node.matchedFileCount > 0 ? (
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() => onDeleteMatchedFiles(node)}
                >
                  <Trash2 className="size-3.5" />
                  <span className="truncate">
                    仅删除匹配文件（{node.matchedFileCount} 个 ·{" "}
                    {formatBytes(node.totalSize)}）
                  </span>
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onClick={() => onDeleteDirectory(node)}
              >
                <Trash2 className="size-3.5" />
                <span className="truncate">
                  删除整个目录「{node.leafName}」
                </span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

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
            return (
              <div
                key={file.path}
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
                  <span className="min-w-0 flex-1 truncate">{file.name}</span>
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
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`删除 ${file.name}`}
                  title="永久删除此文件"
                  className="text-muted-foreground hover:text-destructive"
                  onClick={() => onDeleteFile(file)}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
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

  const handleBatchDelete = () => {
    if (checkedMap.size === 0) return
    const displayItems = Array.from(checkedMap.entries()).map(
      ([path, kind]) => ({ path, kind })
    )
    const dirCount = displayItems.filter((i) => i.kind === "dir").length
    const fileCount = displayItems.length - dirCount
    onRequestDelete({
      title: `永久删除已勾选的 ${displayItems.length} 项？`,
      description:
        dirCount > 0
          ? `包含 ${dirCount} 个整个目录${fileCount > 0 ? `和 ${fileCount} 个文件` : ""}。删除整个目录会移除目录内所有文件（含非当前筛选类型的文件），此操作不可恢复：`
          : `将从磁盘永久删除以下 ${fileCount} 个文件，此操作不可恢复：`,
      confirmLabel:
        dirCount > 0
          ? `永久删除这 ${displayItems.length} 项`
          : `永久删除这 ${fileCount} 个文件`,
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
            <Button
              type="button"
              size="xs"
              variant="destructive"
              onClick={handleBatchDelete}
              className="gap-1"
            >
              <Trash2 className="size-3" />
              删除选中 ({checkedMap.size})
            </Button>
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
                onDeleteMatchedFiles={(node) =>
                  onRequestDelete({
                    title: `删除「${node.leafName}」下的 ${node.matchedFileCount} 个匹配文件？`,
                    description: `仅删除此目录（含子目录）下当前命中的 ${node.matchedFileCount} 个文件（共 ${formatBytes(node.totalSize)}），不会删除同目录下的其他类型文件。此操作不可恢复：`,
                    confirmLabel: `永久删除这 ${node.matchedFileCount} 个文件`,
                    paths: node.allMatchedFilePaths,
                    displayItems: node.allMatchedFilePaths.map((p) => ({
                      path: p,
                      kind: "file" as const,
                    })),
                  })
                }
                onDeleteDirectory={(node) =>
                  onRequestDelete({
                    title: `永久删除整个目录「${node.leafName}」？`,
                    description: `将从磁盘永久移除整个目录及其内部的全部文件与子目录（不仅限于当前筛选命中的 ${node.matchedFileCount} 个文件），此操作不可恢复：`,
                    confirmLabel: `永久删除目录「${node.leafName}」`,
                    paths: [node.path],
                    displayItems: [{ path: node.path, kind: "dir" }],
                  })
                }
                onDeleteFile={(file) =>
                  onRequestDelete({
                    title: `永久删除文件「${file.name}」？`,
                    description: `将从磁盘永久删除此文件（${formatBytes(file.size)}），此操作不可恢复：`,
                    confirmLabel: "永久删除此文件",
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
