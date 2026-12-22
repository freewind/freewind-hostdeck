import { Button } from "@freewind-ui/primitives/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@freewind-ui/primitives/popover"
import type { MediaFolder, MediaItem } from "@shared/api-contract"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@web/components/ui/input-group"
import { cn } from "@web/lib/utils"
import {
  Check,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  Search,
  X,
} from "lucide-react"
import { useMemo, useState } from "react"

export type MediaDirTreeNode = {
  path: string
  name: string
  count: number
  children: MediaDirTreeNode[]
}

export const normalizeMediaDirPath = (value: string): string => {
  const normalized = value.replace(/\\/g, "/")
  return normalized.length > 1 ? normalized.replace(/\/+$/, "") : normalized
}

export const isMediaItemInDir = (
  filePath: string,
  dirPath: string
): boolean => {
  const normFile = normalizeMediaDirPath(filePath)
  const normDir = normalizeMediaDirPath(dirPath)
  if (normDir === "/") return normFile.startsWith("/")
  return normFile === normDir || normFile.startsWith(`${normDir}/`)
}

const parentDirOf = (filePath: string): string => {
  const norm = normalizeMediaDirPath(filePath)
  const idx = norm.lastIndexOf("/")
  if (idx <= 0) return "/"
  return norm.slice(0, idx)
}

const buildMediaDirectoryTree = (
  folders: readonly MediaFolder[],
  items: readonly MediaItem[]
): { roots: MediaDirTreeNode[]; totalNodes: number } => {
  const rootById = new Map<string, MediaDirTreeNode>()
  const nodeByPath = new Map<string, MediaDirTreeNode>()
  const roots: MediaDirTreeNode[] = []

  for (const folder of folders) {
    const rootPath = normalizeMediaDirPath(folder.path)
    const node: MediaDirTreeNode = {
      path: rootPath,
      name: folder.label,
      count: 0,
      children: [],
    }
    rootById.set(folder.id, node)
    nodeByPath.set(rootPath, node)
    roots.push(node)
  }

  for (const item of items) {
    const root = rootById.get(item.folderId)
    if (!root) continue
    root.count += 1

    const itemDir = parentDirOf(item.path)
    if (itemDir === root.path) continue
    if (!itemDir.startsWith(`${root.path}/`) && root.path !== "/") continue

    const relative =
      root.path === "/" ? itemDir.slice(1) : itemDir.slice(root.path.length + 1)
    const segments = relative.split("/").filter(Boolean)
    let current = root
    let currentPath = root.path

    for (const seg of segments) {
      currentPath = currentPath === "/" ? `/${seg}` : `${currentPath}/${seg}`
      let child = nodeByPath.get(currentPath)
      if (!child) {
        child = {
          path: currentPath,
          name: seg,
          count: 0,
          children: [],
        }
        nodeByPath.set(currentPath, child)
        current.children.push(child)
      }
      child.count += 1
      current = child
    }
  }

  const sortRecursive = (nodes: MediaDirTreeNode[]) => {
    nodes.sort((a, b) =>
      a.name.localeCompare(b.name, "zh-CN", { numeric: true })
    )
    for (const node of nodes) {
      if (node.children.length > 0) {
        sortRecursive(node.children)
      }
    }
  }
  for (const root of roots) {
    sortRecursive(root.children)
  }

  return { roots, totalNodes: nodeByPath.size }
}

const filterTreeNodes = (
  nodes: readonly MediaDirTreeNode[],
  keyword: string
): MediaDirTreeNode[] => {
  if (!keyword) return [...nodes]
  const result: MediaDirTreeNode[] = []
  for (const node of nodes) {
    const matchedChildren = filterTreeNodes(node.children, keyword)
    const selfMatched =
      node.name.toLowerCase().includes(keyword) ||
      node.path.toLowerCase().includes(keyword)
    if (selfMatched || matchedChildren.length > 0) {
      result.push({
        ...node,
        children: selfMatched ? node.children : matchedChildren,
      })
    }
  }
  return result
}

const collectAncestorPaths = (
  nodes: readonly MediaDirTreeNode[],
  targetPath: string
): string[] => {
  if (!targetPath) return []
  const ancestors: string[] = []
  const walk = (node: MediaDirTreeNode): boolean => {
    if (node.path === targetPath) return true
    for (const child of node.children) {
      if (walk(child)) {
        ancestors.push(node.path)
        return true
      }
    }
    return false
  }
  for (const root of nodes) {
    if (walk(root)) break
  }
  return ancestors
}

type MediaDirectoryTreePickerProps = {
  folders: readonly MediaFolder[]
  items: readonly MediaItem[]
  selectedPath: string
  onSelectPath: (path: string) => void
}

export const MediaDirectoryTreePicker = ({
  folders,
  items,
  selectedPath,
  onSelectPath,
}: MediaDirectoryTreePickerProps) => {
  const [open, setOpen] = useState(false)
  const [filterText, setFilterText] = useState("")
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(
    () => new Set()
  )

  const normalizedSelected = selectedPath
    ? normalizeMediaDirPath(selectedPath)
    : ""

  const { roots, totalNodes } = useMemo(
    () => buildMediaDirectoryTree(folders, items),
    [folders, items]
  )

  const keyword = filterText.trim().toLowerCase()
  const visibleRoots = useMemo(
    () => filterTreeNodes(roots, keyword),
    [keyword, roots]
  )

  const autoExpanded = useMemo(() => {
    const next = new Set<string>(roots.map((r) => r.path))
    for (const p of collectAncestorPaths(roots, normalizedSelected)) {
      next.add(p)
    }
    return next
  }, [normalizedSelected, roots])

  const isExpanded = (dirPath: string): boolean => {
    if (keyword) return true
    if (expandedPaths.has(dirPath)) return true
    if (expandedPaths.has(`!${dirPath}`)) return false
    return autoExpanded.has(dirPath)
  }

  const toggleExpand = (dirPath: string) => {
    setExpandedPaths((prev) => {
      const next = new Set(prev)
      const currentlyExpanded = isExpanded(dirPath)
      if (currentlyExpanded) {
        next.delete(dirPath)
        next.add(`!${dirPath}`)
      } else {
        next.delete(`!${dirPath}`)
        next.add(dirPath)
      }
      return next
    })
  }

  const activeLabel = useMemo(() => {
    if (!normalizedSelected) return "全部目录"
    for (const folder of folders) {
      const rootPath = normalizeMediaDirPath(folder.path)
      if (normalizedSelected === rootPath) return folder.label
      if (normalizedSelected.startsWith(`${rootPath}/`)) {
        const rel = normalizedSelected.slice(rootPath.length + 1)
        return `${folder.label}/${rel}`
      }
    }
    return normalizedSelected.split("/").filter(Boolean).pop() ?? "指定目录"
  }, [folders, normalizedSelected])

  const handleSelect = (dirPath: string) => {
    onSelectPath(dirPath)
    setOpen(false)
    setFilterText("")
  }

  const renderNode = (node: MediaDirTreeNode, depth: number) => {
    const hasChildren = node.children.length > 0
    const expanded = hasChildren && isExpanded(node.path)
    const selected = normalizedSelected === node.path
    return (
      <div key={node.path}>
        <div
          className={cn(
            "flex items-center gap-1 rounded-md px-1.5 py-1 text-xs transition-colors",
            selected
              ? "bg-primary/12 font-medium text-foreground"
              : "hover:bg-muted/60"
          )}
          style={{ paddingLeft: `${6 + depth * 14}px` }}
        >
          <button
            type="button"
            tabIndex={hasChildren ? 0 : -1}
            aria-label={
              expanded ? `收起目录 ${node.name}` : `展开目录 ${node.name}`
            }
            className={cn(
              "flex size-4 shrink-0 cursor-pointer items-center justify-center rounded hover:bg-muted",
              !hasChildren && "pointer-events-none invisible"
            )}
            onClick={(event) => {
              event.stopPropagation()
              toggleExpand(node.path)
            }}
          >
            {expanded ? (
              <ChevronDown className="size-3 text-muted-foreground" />
            ) : (
              <ChevronRight className="size-3 text-muted-foreground" />
            )}
          </button>
          <button
            type="button"
            title={node.path}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
            onClick={() => handleSelect(node.path)}
          >
            {expanded ? (
              <FolderOpen className="size-3.5 shrink-0 text-muted-foreground" />
            ) : (
              <Folder className="size-3.5 shrink-0 text-muted-foreground" />
            )}
            <span className="min-w-0 flex-1 truncate">{node.name}</span>
            <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
              {node.count}
            </span>
            {selected ? (
              <Check className="size-3.5 shrink-0 text-primary" />
            ) : null}
          </button>
        </div>
        {expanded ? (
          <div>
            {node.children.map((child) => renderNode(child, depth + 1))}
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="max-w-56 justify-between gap-1.5 font-normal"
            aria-label="按目录筛选"
            title={normalizedSelected || "全部目录"}
          />
        }
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <Folder className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{activeLabel}</span>
        </span>
        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-2">
        {totalNodes > 6 ? (
          <div className="mb-2">
            <InputGroup className="h-7">
              <InputGroupAddon>
                <Search className="size-3.5" aria-hidden="true" />
              </InputGroupAddon>
              <InputGroupInput
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="筛选目录…"
                aria-label="筛选目录树"
                className="text-xs"
              />
              {filterText ? (
                <InputGroupAddon align="inline-end">
                  <InputGroupButton
                    size="icon-xs"
                    aria-label="清空目录筛选"
                    onClick={() => setFilterText("")}
                  >
                    <X className="size-3" />
                  </InputGroupButton>
                </InputGroupAddon>
              ) : null}
            </InputGroup>
          </div>
        ) : null}
        <div className="max-h-72 space-y-0.5 overflow-y-auto">
          {!keyword ? (
            <button
              type="button"
              className={cn(
                "flex w-full cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                !normalizedSelected
                  ? "bg-primary/12 font-medium text-foreground"
                  : "hover:bg-muted/60"
              )}
              onClick={() => handleSelect("")}
            >
              <Folder className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">全部目录</span>
              <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                {items.length}
              </span>
              {!normalizedSelected ? (
                <Check className="size-3.5 shrink-0 text-primary" />
              ) : null}
            </button>
          ) : null}
          {visibleRoots.length === 0 ? (
            <div className="px-2 py-4 text-center text-xs text-muted-foreground">
              {folders.length === 0 ? "尚未配置媒体目录" : "未找到匹配的目录"}
            </div>
          ) : (
            visibleRoots.map((root) => renderNode(root, 0))
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
