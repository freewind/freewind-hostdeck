import { TASK_KINDS } from "@shared/api-contract"
import {
  copyEntries,
  createDirectory,
  createFile,
  deleteEntries,
  moveEntries,
  rebuildFsIndex,
  renameEntry,
  saveFileContent,
  setFsIndexAttrs,
  uploadFile,
} from "@shared/client-api"
import { describeError, formatBytes, formatTimestamp } from "@shared/format"
import { fsIndexRebuildTaskTarget } from "@shared/task-targets"
import { useQueryClient } from "@tanstack/react-query"
import { Alert, AlertDescription, AlertTitle } from "@web/components/ui/alert"
import { Badge } from "@web/components/ui/badge"
import { Button } from "@web/components/ui/button"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@web/components/ui/sheet"
import { registerTaskCompletion } from "@web/features/tasks/completion"
import { useHistoryOverlay } from "@web/hooks/use-history-overlay"
import { useIsDesktop } from "@web/hooks/use-is-desktop"
import { useTaskAction } from "@web/hooks/use-task-action"
import { cn } from "@web/lib/utils"
import {
  AlertTriangle,
  ChevronRight,
  DatabaseZap,
  Folder,
  HardDrive,
  Layers,
  RefreshCw,
  Sparkles,
} from "lucide-react"
import {
  type MouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { toast } from "sonner"
import {
  buildBreadcrumbs,
  dirnameOf,
  getSmartFolderMeta,
  isDescendantPath,
  normalizePath,
  sortFinderItems,
} from "./domain"
import {
  type DeleteDialogState,
  FilesDeleteDialog,
  FilesGoToFolderDialog,
  FilesNameDialog,
  FilesTransferDialog,
} from "./FilesDialogs"
import { FilesInspector } from "./FilesInspector"
import { FinderSidebar } from "./FilesSidebar"
import { FilesToolbar } from "./FilesToolbar"
import {
  FinderColumnsView,
  FinderGalleryView,
  FinderIconsView,
  type FinderItemActions,
  FinderListView,
} from "./FilesViews"
import { QuickLookDialog } from "./QuickLookDialog"
import {
  filesKeys,
  useFinderDirectoryQuery,
  useFinderFlattenQuery,
  useFinderHomeQuery,
  useFinderIndexStatusQuery,
  useFinderSearchQuery,
  useFinderSmartFolderQuery,
  useFinderTaggedQuery,
} from "./queries"
import { ResultTreeView } from "./ResultTreeView"
import { buildResultTree, collectAllFilesInTreeOrder } from "./resultTree"
import { useFilesLocalStore } from "./store"
import type { FinderItem, FinderLocation, FinderTagColor } from "./types"

const isInputFocused = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  )
}

const buildDeleteStateForItems = (
  items: FinderItem[],
  permanent = false
): DeleteDialogState => {
  const dirCount = items.filter((i) => i.kind === "dir").length
  const fileCount = items.length - dirCount
  const verb = permanent ? "永久删除" : "回收"
  return {
    title: `${verb} ${items.length} 项？`,
    description: permanent
      ? dirCount > 0
        ? `包含 ${dirCount} 个目录${fileCount > 0 ? `和 ${fileCount} 个文件` : ""}。删除目录将移除其下全部内容，此操作无法撤销：`
        : "将从磁盘永久删除以下文件，此操作无法撤销："
      : dirCount > 0
        ? `包含 ${dirCount} 个目录${fileCount > 0 ? `和 ${fileCount} 个文件` : ""}。以下项目将移入系统废纸篓：`
        : "以下文件将移入系统废纸篓：",
    confirmLabel:
      items.length === 1
        ? `${verb}「${items[0].name}」`
        : `${verb}这 ${items.length} 项`,
    permanent,
    paths: items.map((i) => i.path),
    displayItems: items.map((i) => ({ path: i.path, kind: i.kind })),
  }
}

export const FilesPage = () => {
  const queryClient = useQueryClient()
  const isDesktop = useIsDesktop()
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const uploadInputRef = useRef<HTMLInputElement | null>(null)

  const {
    tabs,
    activeTabId,
    viewMode,
    resultViewMode,
    treeSortBy,
    treeCompact,
    flattenDir,
    groupByDirectory,
    iconScale,
    sortBy,
    sortOrder,
    foldersFirst,
    showHidden,
    showInspector,
    showPathBar,
    sidebarOpen,
    favorites,
    clipboard,
    search,
    initHomePath,
    navigate,
    goBack,
    goForward,
    setColumnPath,
    openNewTab,
    switchTab,
    closeTab,
    setViewMode,
    setResultViewMode,
    setTreeSortBy,
    toggleTreeCompact,
    toggleFlattenDir,
    toggleGroupByDirectory,
    setIconScale,
    setSort,
    toggleFoldersFirst,
    toggleShowHidden,
    toggleInspector,
    toggleSidebar,
    addFavorite,
    removeFavorite,
    setClipboard,
    updateSearch,
    clearSearch,
  } = useFilesLocalStore()

  const homeQuery = useFinderHomeQuery()
  const homePath = homeQuery.data ?? "/"

  useEffect(() => {
    if (homeQuery.data) {
      initHomePath(homeQuery.data)
    }
  }, [homeQuery.data, initHomePath])

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId]
  )

  const location = activeTab.location
  const currentDirPath =
    location.type === "directory" ? location.path : homePath

  const hasActiveSearch =
    search.query.trim().length > 0 ||
    search.ext.trim().length > 0 ||
    search.minSizeMb > 0

  const isResultMode = hasActiveSearch || location.type === "smart"

  const [searchExpanded, setSearchExpanded] = useState(false)
  const locationKey = JSON.stringify(location)
  const [selection, setSelection] = useState<{
    locationKey: string
    paths: Set<string>
    lastPath: string | null
    /** 结果树中选中虚拟目录节点时的兜底对象 */
    customItem: FinderItem | null
  }>(() => ({
    locationKey,
    paths: new Set(),
    lastPath: null,
    customItem: null,
  }))

  const selectedPaths = useMemo(
    () =>
      selection.locationKey === locationKey
        ? selection.paths
        : new Set<string>(),
    [selection, locationKey]
  )
  const lastSelectedPath =
    selection.locationKey === locationKey ? selection.lastPath : null
  const customSelectedItem =
    selection.locationKey === locationKey ? selection.customItem : null

  const setSelectedPaths = useCallback(
    (next: Set<string> | ((prev: Set<string>) => Set<string>)) => {
      setSelection((prev) => {
        const base =
          prev.locationKey === locationKey ? prev.paths : new Set<string>()
        return {
          locationKey,
          paths: typeof next === "function" ? next(base) : next,
          lastPath: prev.locationKey === locationKey ? prev.lastPath : null,
          customItem: null,
        }
      })
    },
    [locationKey]
  )
  const setLastSelectedPath = useCallback(
    (next: string | null) => {
      setSelection((prev) => ({
        locationKey,
        paths:
          prev.locationKey === locationKey ? prev.paths : new Set<string>(),
        lastPath: next,
        customItem: null,
      }))
    },
    [locationKey]
  )

  const [quickLookPath, setQuickLookPath] = useState<string | null>(null)
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false)
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false)

  /**
   * 本会话内已由服务端确认删除的路径集合。
   * 因禁止删除后自动触发全盘/目录重扫，此处用于在索引尚未手动更新前，
   * 立即将已确认删除的文件/目录从智能分类和索引搜索结果中过滤掉。
   */
  const [confirmedDeletedPaths, setConfirmedDeletedPaths] = useState<string[]>(
    []
  )

  // 弹窗状态
  const [createKind, setCreateKind] = useState<"dir" | "file" | null>(null)
  const [renameTarget, setRenameTarget] = useState<FinderItem | null>(null)
  const [transferState, setTransferState] = useState<{
    mode: "copy" | "move"
    items: FinderItem[]
  } | null>(null)
  const [deleteDialog, setDeleteDialog] = useState<DeleteDialogState | null>(
    null
  )
  const [goToOpen, setGoToOpen] = useState(false)
  const [uploading, setUploading] = useState(false)

  // 窄屏浮层返回键管理
  useHistoryOverlay(mobileSidebarOpen, () => setMobileSidebarOpen(false))
  useHistoryOverlay(mobileInspectorOpen, () => setMobileInspectorOpen(false))
  useHistoryOverlay(quickLookPath !== null, () => setQuickLookPath(null))

  // 远程数据查询
  const isFlattened =
    location.type === "directory" && !hasActiveSearch && flattenDir
  const indexStatusQuery = useFinderIndexStatusQuery()
  const dirQuery = useFinderDirectoryQuery(
    location.type === "directory" ? location.path : "/",
    location.type === "directory" && !hasActiveSearch && !flattenDir
  )
  const flattenQuery = useFinderFlattenQuery(
    location.type === "directory" ? location.path : "/",
    showHidden,
    isFlattened
  )
  const smartQuery = useFinderSmartFolderQuery(
    location.type === "smart" ? location.smartId : "videos",
    showHidden,
    location.type === "smart" && !hasActiveSearch
  )
  const searchQuery = useFinderSearchQuery(
    search,
    currentDirPath,
    showHidden,
    hasActiveSearch
  )
  const taggedQuery = useFinderTaggedQuery(
    Boolean(indexStatusQuery.data?.ready)
  )

  // 由 freewind-fs-index 命令行返回的 attrs.tags 派生标签映射，不再保存在浏览器 localStorage
  const tagsByPath = useMemo<Record<string, FinderTagColor[]>>(() => {
    const map: Record<string, FinderTagColor[]> = {}
    const mergeSource = (list?: readonly FinderItem[]) => {
      if (!list) return
      for (const item of list) {
        if (item.tags && item.tags.length > 0) {
          map[item.path] = item.tags
        }
      }
    }
    mergeSource(taggedQuery.data)
    mergeSource(dirQuery.data?.items)
    mergeSource(flattenQuery.data?.items)
    mergeSource(smartQuery.data?.items)
    mergeSource(searchQuery.data?.items)
    return map
  }, [
    taggedQuery.data,
    dirQuery.data?.items,
    flattenQuery.data?.items,
    smartQuery.data?.items,
    searchQuery.data?.items,
  ])

  const tagItems = useMemo<FinderItem[]>(() => {
    if (location.type !== "tag") return []
    return (taggedQuery.data ?? []).filter((item) =>
      item.tags?.includes(location.color)
    )
  }, [location, taggedQuery.data])

  // 聚合当前视图条目，并过滤掉本会话已确认删除的路径
  const rawItems = useMemo<FinderItem[]>(() => {
    let base: FinderItem[]
    if (hasActiveSearch) base = searchQuery.data?.items ?? []
    else if (isFlattened) base = flattenQuery.data?.items ?? []
    else if (location.type === "directory") base = dirQuery.data?.items ?? []
    else if (location.type === "smart") base = smartQuery.data?.items ?? []
    else base = tagItems

    if (confirmedDeletedPaths.length === 0) return base
    return base.filter(
      (item) =>
        !confirmedDeletedPaths.some((deleted) =>
          isDescendantPath(deleted, item.path)
        )
    )
  }, [
    hasActiveSearch,
    isFlattened,
    location.type,
    searchQuery.data,
    flattenQuery.data,
    dirQuery.data,
    smartQuery.data,
    tagItems,
    confirmedDeletedPaths,
  ])

  const visibleItems = useMemo(() => {
    const filtered = showHidden
      ? rawItems
      : rawItems.filter((item) => !item.hidden)
    return sortFinderItems(filtered, sortBy, sortOrder, foldersFirst)
  }, [rawItems, showHidden, sortBy, sortOrder, foldersFirst])

  // 结果树模式下的有序文件列表，供 Quick Look 上一项/下一项按目录顺序切换
  const quickLookSequence = useMemo(() => {
    if (isResultMode && resultViewMode === "tree") {
      const tree = buildResultTree(visibleItems, {
        compactSingleChild: treeCompact,
        sortBy: treeSortBy,
      })
      return collectAllFilesInTreeOrder(tree.roots)
    }
    return visibleItems
  }, [isResultMode, resultViewMode, visibleItems, treeCompact, treeSortBy])

  const itemByPath = useMemo(() => {
    const map = new Map<string, FinderItem>()
    for (const item of visibleItems) map.set(item.path, item)
    return map
  }, [visibleItems])

  const selectedItems = useMemo(
    () =>
      Array.from(selectedPaths)
        .map((p) => itemByPath.get(p))
        .filter((v): v is FinderItem => Boolean(v)),
    [selectedPaths, itemByPath]
  )

  const primaryItem = useMemo(() => {
    if (customSelectedItem) return customSelectedItem
    if (lastSelectedPath && itemByPath.has(lastSelectedPath)) {
      return itemByPath.get(lastSelectedPath) ?? null
    }
    return selectedItems[0] ?? null
  }, [customSelectedItem, lastSelectedPath, itemByPath, selectedItems])

  const quickLookItem = quickLookPath
    ? (itemByPath.get(quickLookPath) ?? primaryItem)
    : null
  const quickLookIndex = quickLookItem
    ? quickLookSequence.findIndex((i) => i.path === quickLookItem.path)
    : -1

  const invalidateFiles = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: filesKeys.all })
  }, [queryClient])

  const toggleTag = useCallback(
    (targetPath: string, color: FinderTagColor) => {
      const normalized = normalizePath(targetPath)
      const prev = tagsByPath[normalized] ?? []
      const next = prev.includes(color)
        ? prev.filter((c) => c !== color)
        : [...prev, color]
      void setFsIndexAttrs({
        items: [
          {
            path: normalized,
            attrs: { tags: next.length > 0 ? next : null },
          },
        ],
      })
        .then(() => invalidateFiles())
        .catch((error: unknown) => {
          toast.error(`更新标签失败：${describeError(error)}`)
        })
    },
    [tagsByPath, invalidateFiles]
  )

  // 慢路径（HTTP 202 后台任务）终结时刷新目录与索引查询缓存；
  // 服务端已完成 fs-index patch，重拉后列表与祖先目录聚合大小即同步最新状态。
  useEffect(() => {
    const refresh = () => {
      void invalidateFiles()
    }
    const unregister = [
      registerTaskCompletion(TASK_KINDS.fileCreate, refresh),
      registerTaskCompletion(TASK_KINDS.fileRename, refresh),
      registerTaskCompletion(TASK_KINDS.fileWriteContent, refresh),
      registerTaskCompletion(TASK_KINDS.fileCopy, refresh),
      registerTaskCompletion(TASK_KINDS.fileMove, refresh),
      registerTaskCompletion(TASK_KINDS.fileDelete, refresh),
      registerTaskCompletion(TASK_KINDS.fsIndexRebuild, refresh),
    ]
    return () => {
      for (const off of unregister) off()
    }
  }, [invalidateFiles])

  // 写操作（统一经 useTaskAction 防重放）
  const createDirAction = useTaskAction({
    kind: "files:create",
    target: (p: { parentPath: string }) => p.parentPath,
    run: (reqId, p: { parentPath: string; name: string }) =>
      createDirectory(reqId, p.parentPath, p.name),
    onCompleted: async () => {
      toast.success("文件夹已创建")
      await invalidateFiles()
    },
  })

  const createFileAction = useTaskAction({
    kind: "files:create",
    target: (p: { parentPath: string }) => p.parentPath,
    run: (reqId, p: { parentPath: string; name: string }) =>
      createFile(reqId, p.parentPath, p.name),
    onCompleted: async () => {
      toast.success("文件已创建")
      await invalidateFiles()
    },
  })

  const renameAction = useTaskAction({
    kind: "files:rename",
    target: (p: { path: string }) => p.path,
    run: (reqId, p: { path: string; name: string }) =>
      renameEntry(reqId, p.path, p.name),
    onCompleted: async () => {
      toast.success("已重命名")
      await invalidateFiles()
    },
  })

  const deleteAction = useTaskAction({
    kind: "files:delete",
    target: (input: { paths: string[]; permanent: boolean }) =>
      input.paths.join(","),
    run: (reqId, input: { paths: string[]; permanent: boolean }) =>
      deleteEntries(reqId, input.paths, { permanent: input.permanent }),
    onCompleted: async (res, input) => {
      const completedPaths = res.completed.map(normalizePath)
      if (completedPaths.length > 0) {
        setConfirmedDeletedPaths((prev) =>
          Array.from(new Set([...prev, ...completedPaths]))
        )
      }
      const verb = input.permanent ? "永久删除" : "回收"
      const issueCount = res.failed.length + (res.partial?.length ?? 0)
      if (issueCount === 0) {
        toast.success(`已${verb} ${completedPaths.length} 项`)
      } else {
        toast.warning(
          `已${verb} ${completedPaths.length} 项，${issueCount} 项需要核实`
        )
      }
      setSelectedPaths(new Set())
      if (
        quickLookPath &&
        completedPaths.some((p) => isDescendantPath(p, quickLookPath))
      ) {
        setQuickLookPath(null)
      }
      await invalidateFiles()
    },
  })

  const copyAction = useTaskAction({
    kind: "files:copy",
    target: (p: { destPath: string }) => p.destPath,
    run: (reqId, p: { paths: string[]; destPath: string }) =>
      copyEntries(reqId, p.paths, p.destPath),
    onCompleted: async (res) => {
      toast.success(`已复制 ${res.completed.length} 项`)
      await invalidateFiles()
    },
  })

  const moveAction = useTaskAction({
    kind: "files:move",
    target: (p: { destPath: string }) => p.destPath,
    run: (reqId, p: { paths: string[]; destPath: string }) =>
      moveEntries(reqId, p.paths, p.destPath),
    onCompleted: async (res) => {
      toast.success(`已移动 ${res.completed.length} 项`)
      setSelectedPaths(new Set())
      await invalidateFiles()
    },
  })

  const saveTextAction = useTaskAction({
    kind: "files:write",
    target: (p: { path: string }) => p.path,
    run: (reqId, p: { path: string; content: string }) =>
      saveFileContent(reqId, p.path, p.content),
    onCompleted: async () => {
      toast.success("文件已保存")
      await invalidateFiles()
    },
  })

  const rebuildIndexAction = useTaskAction({
    kind: "fs-index:rebuild",
    target: (p: { scope: "incremental" | "directory"; path?: string }) =>
      fsIndexRebuildTaskTarget(p.scope, p.path),
    run: (reqId, p: { scope: "incremental" | "directory"; path?: string }) =>
      rebuildFsIndex(reqId, p),
    onCompleted: async (res) => {
      setConfirmedDeletedPaths([])
      toast.success(
        `索引已更新（${res.fileCount.toLocaleString()} 文件，耗时 ${(res.elapsedMs / 1000).toFixed(1)}s）`
      )
      await invalidateFiles()
    },
  })

  const handleSelectItem = useCallback(
    (item: FinderItem, event: MouseEvent) => {
      const isMeta = event.metaKey || event.ctrlKey
      const isShift = event.shiftKey
      if (isShift && lastSelectedPath) {
        const start = visibleItems.findIndex((i) => i.path === lastSelectedPath)
        const end = visibleItems.findIndex((i) => i.path === item.path)
        if (start >= 0 && end >= 0) {
          const [from, to] = start < end ? [start, end] : [end, start]
          const rangePaths = visibleItems.slice(from, to + 1).map((i) => i.path)
          setSelectedPaths(new Set(rangePaths))
          return
        }
      }
      if (isMeta) {
        setSelectedPaths((prev) => {
          const next = new Set(prev)
          if (next.has(item.path)) next.delete(item.path)
          else next.add(item.path)
          return next
        })
        setLastSelectedPath(item.path)
        return
      }
      setSelectedPaths(new Set([item.path]))
      setLastSelectedPath(item.path)
      if (!isResultMode && viewMode === "columns") {
        setColumnPath(item.path)
      }
    },
    [
      lastSelectedPath,
      visibleItems,
      isResultMode,
      viewMode,
      setColumnPath,
      setSelectedPaths,
      setLastSelectedPath,
    ]
  )

  const handleSelectTreeItem = useCallback(
    (item: FinderItem) => {
      setSelection({
        locationKey,
        paths: new Set([item.path]),
        lastPath: item.path,
        customItem: item,
      })
    },
    [locationKey]
  )

  const handleOpenItem = useCallback(
    (item: FinderItem) => {
      if (item.kind === "dir") {
        navigate({ type: "directory", path: item.path })
      } else {
        setQuickLookPath(item.path)
      }
    },
    [navigate]
  )

  const handlePaste = useCallback(async () => {
    if (!clipboard || clipboard.paths.length === 0) return
    if (location.type !== "directory") {
      toast.error("只能在真实文件夹内粘贴")
      return
    }
    if (clipboard.mode === "copy") {
      await copyAction.run({
        paths: clipboard.paths,
        destPath: location.path,
      })
    } else {
      const ok = await moveAction.run({
        paths: clipboard.paths,
        destPath: location.path,
      })
      if (ok) setClipboard(null)
    }
  }, [clipboard, location, copyAction, moveAction, setClipboard])

  const handleDropToDir = useCallback(
    async (destDir: string, paths: string[], copy: boolean) => {
      const valid = paths.filter(
        (p) => normalizePath(p) !== normalizePath(destDir)
      )
      if (valid.length === 0) return
      if (copy) {
        await copyAction.run({ paths: valid, destPath: destDir })
      } else {
        await moveAction.run({ paths: valid, destPath: destDir })
      }
    },
    [copyAction, moveAction]
  )

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || location.type !== "directory") return
    setUploading(true)
    let success = 0
    try {
      for (const file of Array.from(files)) {
        await uploadFile(location.path, file)
        success += 1
      }
      toast.success(`已上传 ${success} 个文件`)
      await invalidateFiles()
    } catch (error) {
      toast.error(`上传失败：${describeError(error)}`)
    } finally {
      setUploading(false)
      if (uploadInputRef.current) uploadInputRef.current.value = ""
    }
  }

  // 快捷键
  const onFilesKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (quickLookPath) return
      const mod = event.metaKey || event.ctrlKey
      if (mod && event.key.toLowerCase() === "f") {
        event.preventDefault()
        searchInputRef.current?.focus()
        searchInputRef.current?.select()
        return
      }
      if (isInputFocused(event.target)) return

      if (mod && event.key === "1") {
        event.preventDefault()
        if (isResultMode) setResultViewMode("tree")
        else setViewMode("list")
      } else if (mod && event.key === "2") {
        event.preventDefault()
        if (isResultMode) setResultViewMode("list")
        else setViewMode("icons")
      } else if (mod && event.key === "3") {
        event.preventDefault()
        if (isResultMode) setResultViewMode("icons")
        else setViewMode("columns")
      } else if (mod && event.key === "4") {
        event.preventDefault()
        if (isResultMode) setResultViewMode("gallery")
        else setViewMode("gallery")
      } else if (mod && event.key === "[") {
        event.preventDefault()
        goBack()
      } else if (mod && event.key === "]") {
        event.preventDefault()
        goForward()
      } else if (
        mod &&
        event.key === "ArrowUp" &&
        location.type === "directory"
      ) {
        event.preventDefault()
        const parent = dirnameOf(location.path)
        if (parent !== location.path) {
          navigate({ type: "directory", path: parent })
        }
      } else if (mod && event.shiftKey && event.key === ".") {
        event.preventDefault()
        toggleShowHidden()
      } else if (mod && event.shiftKey && event.key.toLowerCase() === "g") {
        event.preventDefault()
        setGoToOpen(true)
      } else if (mod && event.key.toLowerCase() === "i") {
        event.preventDefault()
        toggleInspector()
      } else if (mod && event.key.toLowerCase() === "t") {
        event.preventDefault()
        openNewTab()
      } else if (mod && event.key.toLowerCase() === "a") {
        event.preventDefault()
        setSelectedPaths(new Set(visibleItems.map((i) => i.path)))
      } else if (
        mod &&
        event.key.toLowerCase() === "c" &&
        selectedItems.length > 0
      ) {
        event.preventDefault()
        setClipboard({ mode: "copy", paths: selectedItems.map((i) => i.path) })
        toast.success(`已拷贝 ${selectedItems.length} 项`)
      } else if (
        mod &&
        event.key.toLowerCase() === "x" &&
        selectedItems.length > 0
      ) {
        event.preventDefault()
        setClipboard({ mode: "cut", paths: selectedItems.map((i) => i.path) })
        toast.success(`已剪切 ${selectedItems.length} 项`)
      } else if (mod && event.key.toLowerCase() === "v" && clipboard) {
        event.preventDefault()
        void handlePaste()
      } else if (event.key === " " && primaryItem) {
        event.preventDefault()
        setQuickLookPath(primaryItem.path)
      } else if (event.key === "Enter" && primaryItem) {
        event.preventDefault()
        handleOpenItem(primaryItem)
      }
    },
    [
      quickLookPath,
      isResultMode,
      location,
      visibleItems,
      selectedItems,
      primaryItem,
      clipboard,
      setViewMode,
      setResultViewMode,
      goBack,
      goForward,
      navigate,
      toggleShowHidden,
      toggleInspector,
      openNewTab,
      setClipboard,
      handlePaste,
      handleOpenItem,
      setSelectedPaths,
    ]
  )

  useEffect(() => {
    window.addEventListener("keydown", onFilesKeyDown)
    return () => window.removeEventListener("keydown", onFilesKeyDown)
  }, [onFilesKeyDown])

  const itemActions: FinderItemActions = {
    onSelectItem: handleSelectItem,
    onOpenItem: handleOpenItem,
    onOpenInNewTab: (item) =>
      openNewTab({ type: "directory", path: item.path }),
    onUpdateDirIndex: (item) =>
      void rebuildIndexAction.run({ scope: "directory", path: item.path }),
    onQuickLook: (item) => setQuickLookPath(item.path),
    onRevealParent: (item) => {
      const parent = dirnameOf(item.path)
      navigate({ type: "directory", path: parent })
      setSelectedPaths(new Set([item.path]))
      setLastSelectedPath(item.path)
    },
    onRename: (item) => setRenameTarget(item),
    onDelete: (items, permanent = false) =>
      setDeleteDialog(buildDeleteStateForItems(items, permanent)),
    onCopyClipboard: (items) => {
      setClipboard({ mode: "copy", paths: items.map((i) => i.path) })
      toast.success(`已拷贝 ${items.length} 项`)
    },
    onCutClipboard: (items) => {
      setClipboard({ mode: "cut", paths: items.map((i) => i.path) })
      toast.success(`已剪切 ${items.length} 项`)
    },
    onPasteHere: () => void handlePaste(),
    onCopyTo: (items) => setTransferState({ mode: "copy", items }),
    onMoveTo: (items) => setTransferState({ mode: "move", items }),
    onAddFavorite: (item) => {
      addFavorite({ path: item.path, label: item.name })
      toast.success(`已将「${item.name}」添加到个人收藏`)
    },
    onCopyPath: (item) => {
      void navigator.clipboard
        .writeText(item.path)
        .then(() => toast.success("已复制路径"))
        .catch(() => toast.error("复制路径失败"))
    },
    onToggleTag: toggleTag,
    onDropToDir: (dest, paths, copy) => void handleDropToDir(dest, paths, copy),
  }

  const activeQuery = hasActiveSearch
    ? searchQuery
    : isFlattened
      ? flattenQuery
      : location.type === "directory"
        ? dirQuery
        : location.type === "smart"
          ? smartQuery
          : null

  const selectedTotalSize = useMemo(
    () => selectedItems.reduce((sum, item) => sum + item.size, 0),
    [selectedItems]
  )

  const canGoBack = activeTab.historyIndex > 0
  const canGoForward = activeTab.historyIndex < activeTab.history.length - 1
  const canGoParent =
    location.type === "directory" && normalizePath(location.path) !== "/"
  const isCurrentDirFavorite =
    location.type === "directory" &&
    favorites.some(
      (f) => normalizePath(f.path) === normalizePath(location.path)
    )
  const handleToggleCurrentFavorite = () => {
    if (location.type !== "directory") return
    const targetPath = normalizePath(location.path)
    if (isCurrentDirFavorite) {
      removeFavorite(targetPath)
      toast.success("已移出个人收藏")
    } else {
      addFavorite({
        path: targetPath,
        label: targetPath.split("/").filter(Boolean).pop() || "/",
      })
      toast.success("已将当前目录添加到个人收藏")
    }
  }
  const handleGoParent = () => {
    if (location.type === "directory") {
      navigate({ type: "directory", path: dirnameOf(location.path) })
    }
  }

  const sidebarNode = (
    <FinderSidebar
      homePath={homePath}
      activeLocation={location}
      favorites={favorites}
      tagsByPath={tagsByPath}
      indexReady={Boolean(indexStatusQuery.data?.ready)}
      onSelect={(loc: FinderLocation) => {
        navigate(loc)
        setMobileSidebarOpen(false)
      }}
      onOpenInNewTab={(loc: FinderLocation) => openNewTab(loc)}
      onRemoveFavorite={removeFavorite}
      onDropToPath={(dest, paths, copy) =>
        void handleDropToDir(dest, paths, copy)
      }
    />
  )

  const inspectorNode = (
    <FilesInspector
      item={selectedItems.length <= 1 ? primaryItem : null}
      selectedCount={selectedItems.length}
      selectedTotalSize={selectedTotalSize}
      tags={primaryItem ? (tagsByPath[primaryItem.path] ?? []) : []}
      isFavorite={
        primaryItem ? favorites.some((f) => f.path === primaryItem.path) : false
      }
      onQuickLook={(item) => setQuickLookPath(item.path)}
      onOpen={handleOpenItem}
      onRevealParent={itemActions.onRevealParent}
      onRename={(item) => setRenameTarget(item)}
      onDelete={(item, permanent = false) =>
        setDeleteDialog(buildDeleteStateForItems([item], permanent))
      }
      onMove={(item) => setTransferState({ mode: "move", items: [item] })}
      onUpdateDirIndex={itemActions.onUpdateDirIndex}
      updatingDirIndex={rebuildIndexAction.busy}
      onToggleFavorite={(item) => {
        if (favorites.some((f) => f.path === item.path)) {
          removeFavorite(item.path)
          toast.success("已移出个人收藏")
        } else {
          addFavorite({ path: item.path, label: item.name })
          toast.success("已添加到个人收藏")
        }
      }}
      onToggleTag={toggleTag}
    />
  )

  const breadcrumbs =
    location.type === "directory" ? buildBreadcrumbs(location.path) : []

  const resultMeta = hasActiveSearch ? searchQuery.data : smartQuery.data

  return (
    <div className="flex h-[calc(100dvh-5rem)] min-h-[540px] flex-col overflow-hidden rounded-xl border bg-background shadow-xs">
      {/* 隐藏文件上传控件 */}
      <input
        ref={uploadInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(event) => void handleUploadFiles(event.target.files)}
      />

      {/* 顶部工具栏 + 高级筛选条 + 多标签页栏 */}
      <FilesToolbar
        tabs={tabs}
        activeTab={activeTab}
        isResultMode={isResultMode}
        viewMode={viewMode}
        resultViewMode={resultViewMode}
        sortBy={sortBy}
        sortOrder={sortOrder}
        foldersFirst={foldersFirst}
        showHidden={showHidden}
        showInspector={isDesktop ? showInspector : mobileInspectorOpen}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
        canGoParent={canGoParent}
        isDirectory={location.type === "directory" && !hasActiveSearch}
        isCurrentDirFavorite={isCurrentDirFavorite}
        flattenDir={flattenDir}
        groupByDirectory={groupByDirectory}
        search={search}
        searchExpanded={searchExpanded}
        searchInputRef={searchInputRef}
        refreshing={Boolean(activeQuery?.isFetching) || uploading}
        onToggleSidebar={() =>
          isDesktop ? toggleSidebar() : setMobileSidebarOpen((v) => !v)
        }
        onGoBack={goBack}
        onGoForward={goForward}
        onGoParent={handleGoParent}
        onToggleCurrentFavorite={handleToggleCurrentFavorite}
        onSwitchTab={switchTab}
        onCloseTab={closeTab}
        onNewTab={() => openNewTab()}
        onViewModeChange={setViewMode}
        onResultViewModeChange={setResultViewMode}
        onSortChange={setSort}
        onToggleFoldersFirst={toggleFoldersFirst}
        onToggleFlattenDir={toggleFlattenDir}
        onToggleGroupByDirectory={toggleGroupByDirectory}
        onToggleShowHidden={toggleShowHidden}
        onToggleInspector={() =>
          isDesktop ? toggleInspector() : setMobileInspectorOpen((v) => !v)
        }
        onCreateDir={() => setCreateKind("dir")}
        onCreateFile={() => setCreateKind("file")}
        onUploadClick={() => uploadInputRef.current?.click()}
        onOpenGoToFolder={() => setGoToOpen(true)}
        onRefresh={() => void invalidateFiles()}
        onSearchChange={updateSearch}
        onClearSearch={clearSearch}
        onToggleSearchExpanded={() => setSearchExpanded((v) => !v)}
      />

      {/* 智能分类 / 索引检索状态横幅 */}
      {hasActiveSearch ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-violet-500/8 px-3 py-1 text-xs">
          <span className="flex items-center gap-1.5">
            <Sparkles className="size-3.5 text-violet-500" />
            <span>
              本机索引检索：
              {resultMeta?.truncated ? (
                <>
                  已显示前{" "}
                  <strong>{visibleItems.length.toLocaleString()}</strong> / 共{" "}
                  <strong>
                    {(resultMeta.totalMatches ?? 0).toLocaleString()}
                  </strong>{" "}
                  项
                </>
              ) : (
                <>
                  共命中 <strong>{visibleItems.length.toLocaleString()}</strong>{" "}
                  项
                </>
              )}
              {resultMeta?.elapsedMs !== undefined
                ? `（${resultMeta.elapsedMs} ms）`
                : ""}
            </span>
          </span>
          <Button type="button" variant="ghost" size="xs" onClick={clearSearch}>
            退出搜索
          </Button>
        </div>
      ) : location.type === "smart" ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-sky-500/8 px-3 py-1 text-xs">
          <span className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
            <Sparkles className="size-3.5 text-sky-500" />
            <span>{getSmartFolderMeta(location.smartId).description}</span>
            {resultMeta ? (
              <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                {resultMeta.truncated
                  ? `显示前 ${visibleItems.length.toLocaleString()} / 共 ${resultMeta.totalMatches.toLocaleString()} 项`
                  : `共 ${visibleItems.length.toLocaleString()} 项`}
              </Badge>
            ) : null}
            {resultMeta?.elapsedMs !== undefined ? (
              <Badge variant="outline" className="h-4 px-1 text-[10px]">
                {resultMeta.elapsedMs} ms
              </Badge>
            ) : null}
          </span>
        </div>
      ) : isFlattened ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-emerald-500/8 px-3 py-1 text-xs">
          <span className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
            <Layers className="size-3.5 text-emerald-500" />
            <span>
              目录平铺（含所有子目录与子文件）：
              {flattenQuery.data?.truncated ? (
                <>
                  已显示前{" "}
                  <strong>{visibleItems.length.toLocaleString()}</strong> / 共{" "}
                  <strong>
                    {(flattenQuery.data.totalMatches ?? 0).toLocaleString()}
                  </strong>{" "}
                  项
                </>
              ) : (
                <>
                  共 <strong>{visibleItems.length.toLocaleString()}</strong> 项
                </>
              )}
              {flattenQuery.data?.elapsedMs !== undefined
                ? `（${flattenQuery.data.elapsedMs} ms）`
                : ""}
            </span>
          </span>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={toggleFlattenDir}
          >
            退出平铺
          </Button>
        </div>
      ) : null}

      {/* 主体三栏：左侧栏 + 内容视图 + 右侧检验器 */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {isDesktop && sidebarOpen ? (
          <aside className="min-h-0 w-52 shrink-0 overflow-hidden border-r bg-muted/15">
            {sidebarNode}
          </aside>
        ) : null}

        <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
          {activeQuery?.isError ? (
            <div className="p-4">
              <Alert variant="destructive">
                <AlertTriangle className="size-4" />
                <AlertTitle>无法加载内容</AlertTitle>
                <AlertDescription>
                  {describeError(activeQuery.error)}
                </AlertDescription>
              </Alert>
            </div>
          ) : activeQuery?.isLoading && visibleItems.length === 0 ? (
            <div className="flex flex-1 items-center justify-center text-xs text-muted-foreground">
              正在从本机索引加载…
            </div>
          ) : visibleItems.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
              <Folder className="size-10 opacity-30" />
              <div>
                {hasActiveSearch
                  ? "没有匹配的索引结果"
                  : location.type === "tag"
                    ? "该标签下还没有文件，可在任意文件右键菜单中添加标签"
                    : location.type === "smart"
                      ? "本机索引中暂无该分类的文件"
                      : "此文件夹为空"}
              </div>
            </div>
          ) : isResultMode && resultViewMode === "tree" ? (
            <ResultTreeView
              items={visibleItems}
              selectedItem={primaryItem}
              sortBy={treeSortBy}
              compact={treeCompact}
              itemActions={itemActions}
              onSortByChange={setTreeSortBy}
              onToggleCompact={toggleTreeCompact}
              onSelectItem={handleSelectTreeItem}
              onQuickLook={(item) => setQuickLookPath(item.path)}
              onOpenDirectory={(dirPath) =>
                navigate({ type: "directory", path: dirPath })
              }
              onRequestDelete={(request) => setDeleteDialog(request)}
            />
          ) : (
              isResultMode
                ? resultViewMode === "list"
                : viewMode === "list"
            ) ? (
            <FinderListView
              items={visibleItems}
              selectedPaths={selectedPaths}
              selectedItems={selectedItems}
              tagsByPath={tagsByPath}
              sortBy={sortBy}
              sortOrder={sortOrder}
              showParentPath={
                hasActiveSearch || isFlattened || location.type !== "directory"
              }
              groupByDirectory={groupByDirectory}
              basePath={
                location.type === "directory" ? location.path : undefined
              }
              canPaste={Boolean(clipboard && location.type === "directory")}
              onGoParent={
                !hasActiveSearch && canGoParent ? handleGoParent : undefined
              }
              onOpenDirectory={(dirPath) =>
                navigate({ type: "directory", path: dirPath })
              }
              onSortChange={setSort}
              actions={itemActions}
            />
          ) : (
              isResultMode
                ? resultViewMode === "icons"
                : viewMode === "icons"
            ) ? (
            <FinderIconsView
              items={visibleItems}
              selectedPaths={selectedPaths}
              selectedItems={selectedItems}
              tagsByPath={tagsByPath}
              iconScale={iconScale}
              groupByDirectory={groupByDirectory}
              basePath={
                location.type === "directory" ? location.path : undefined
              }
              canPaste={Boolean(clipboard && location.type === "directory")}
              onGoParent={
                !hasActiveSearch && canGoParent ? handleGoParent : undefined
              }
              onOpenDirectory={(dirPath) =>
                navigate({ type: "directory", path: dirPath })
              }
              onIconScaleChange={setIconScale}
              actions={itemActions}
            />
          ) : !isResultMode &&
            viewMode === "columns" &&
            location.type === "directory" ? (
            <FinderColumnsView
              rootPath={location.path}
              columnPath={activeTab.columnPath}
              activeItem={primaryItem}
              selectedPaths={selectedPaths}
              selectedItems={selectedItems}
              tagsByPath={tagsByPath}
              sortBy={sortBy}
              sortOrder={sortOrder}
              foldersFirst={foldersFirst}
              showHidden={showHidden}
              canPaste={Boolean(clipboard)}
              onSelectColumnItem={handleSelectItem}
              actions={itemActions}
            />
          ) : (
            <FinderGalleryView
              items={visibleItems}
              activeItem={primaryItem}
              selectedPaths={selectedPaths}
              selectedItems={selectedItems}
              tagsByPath={tagsByPath}
              canPaste={Boolean(clipboard && location.type === "directory")}
              actions={itemActions}
            />
          )}
        </main>

        {isDesktop && showInspector ? (
          <aside className="min-h-0 w-72 shrink-0 overflow-hidden border-l bg-muted/10">
            {inspectorNode}
          </aside>
        ) : null}
      </div>

      {/* 底部路径栏 */}
      {showPathBar && breadcrumbs.length > 0 ? (
        <div className="flex items-center gap-0.5 overflow-x-auto border-t bg-muted/20 px-3 py-1 text-[11px] select-none">
          {breadcrumbs.map((seg, idx) => (
            <div key={seg.path} className="flex shrink-0 items-center gap-0.5">
              {idx > 0 ? (
                <ChevronRight className="size-3 text-muted-foreground/60" />
              ) : null}
              <button
                type="button"
                onClick={() => navigate({ type: "directory", path: seg.path })}
                className={cn(
                  "flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 transition hover:bg-muted",
                  idx === breadcrumbs.length - 1
                    ? "font-medium text-foreground"
                    : "text-muted-foreground"
                )}
              >
                {idx === 0 ? (
                  <HardDrive className="size-3 text-muted-foreground" />
                ) : (
                  <Folder className="size-3 fill-sky-400/25 text-sky-500" />
                )}
                <span>{seg.name}</span>
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {/* 底部状态栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/30 px-3 py-1 text-[11px] text-muted-foreground select-none">
        <div className="flex items-center gap-2">
          <span>共 {visibleItems.length.toLocaleString()} 项</span>
          {selectedItems.length > 0 ? (
            <span>
              · 已选 {selectedItems.length} 项（{formatBytes(selectedTotalSize)}
              ）
            </span>
          ) : null}
          {clipboard ? (
            <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
              剪贴板：{clipboard.mode === "copy" ? "拷贝" : "剪切"}{" "}
              {clipboard.paths.length} 项
            </Badge>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          {location.type === "directory" && dirQuery.data ? (
            <span className="flex items-center gap-1">
              <DatabaseZap
                className={cn(
                  "size-3",
                  dirQuery.data.source === "live"
                    ? "text-muted-foreground"
                    : "text-emerald-500"
                )}
              />
              <span>
                {dirQuery.data.source === "hybrid"
                  ? "fs-index 聚合加速"
                  : dirQuery.data.source === "index"
                    ? "fs-index 索引"
                    : "实时文件系统"}
              </span>
            </span>
          ) : null}
          {indexStatusQuery.data?.updatedAt ? (
            <span className="hidden sm:inline">
              · 索引更新于 {formatTimestamp(indexStatusQuery.data.updatedAt)}
            </span>
          ) : null}
          <button
            type="button"
            disabled={rebuildIndexAction.busy}
            onClick={() =>
              void rebuildIndexAction.run(
                location.type === "directory"
                  ? { scope: "directory", path: location.path }
                  : { scope: "incremental" }
              )
            }
            className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-foreground/80 hover:bg-muted disabled:opacity-50"
            title="使用 freewind-fs-index 更新当前目录或全盘增量索引"
          >
            <RefreshCw
              className={cn(
                "size-3",
                rebuildIndexAction.busy && "animate-spin"
              )}
            />
            <span>
              {location.type === "directory"
                ? "更新本目录索引"
                : "增量更新索引"}
            </span>
          </button>
        </div>
      </div>

      {/* 移动端侧边栏抽屉 */}
      <Sheet open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
        <SheetContent side="left" className="w-64 p-0">
          <SheetHeader className="border-b px-3 py-2.5">
            <SheetTitle className="text-sm">文件导航</SheetTitle>
          </SheetHeader>
          <div className="h-[calc(100%-3rem)]">{sidebarNode}</div>
        </SheetContent>
      </Sheet>

      {/* 移动端检验器抽屉 */}
      <Sheet open={mobileInspectorOpen} onOpenChange={setMobileInspectorOpen}>
        <SheetContent side="right" className="w-80 p-0">
          <SheetHeader className="border-b px-3 py-2.5">
            <SheetTitle className="text-sm">简介与预览</SheetTitle>
          </SheetHeader>
          <div className="h-[calc(100%-3rem)]">{inspectorNode}</div>
        </SheetContent>
      </Sheet>

      {/* 快速预览弹窗 */}
      <QuickLookDialog
        item={quickLookItem}
        hasPrev={quickLookIndex > 0}
        hasNext={
          quickLookIndex >= 0 && quickLookIndex < quickLookSequence.length - 1
        }
        saving={saveTextAction.busy}
        onClose={() => setQuickLookPath(null)}
        onPrev={() => {
          if (quickLookIndex > 0) {
            const prev = quickLookSequence[quickLookIndex - 1]
            setQuickLookPath(prev.path)
            setSelectedPaths(new Set([prev.path]))
            setLastSelectedPath(prev.path)
          }
        }}
        onNext={() => {
          if (
            quickLookIndex >= 0 &&
            quickLookIndex < quickLookSequence.length - 1
          ) {
            const next = quickLookSequence[quickLookIndex + 1]
            setQuickLookPath(next.path)
            setSelectedPaths(new Set([next.path]))
            setLastSelectedPath(next.path)
          }
        }}
        onOpenDirectory={(dirPath) =>
          navigate({ type: "directory", path: dirPath })
        }
        onSaveText={async (filePath, content) => {
          await saveTextAction.run({ path: filePath, content })
        }}
        onDelete={(item, permanent = false) =>
          setDeleteDialog(buildDeleteStateForItems([item], permanent))
        }
      />

      {/* 新建文件夹 / 文件弹窗 */}
      <FilesNameDialog
        open={createKind !== null}
        title={createKind === "dir" ? "新建文件夹" : "新建空白文件"}
        description={`将在 ${currentDirPath} 中创建`}
        initialValue=""
        confirmLabel="创建"
        busy={createDirAction.busy || createFileAction.busy}
        onClose={() => setCreateKind(null)}
        onConfirm={async (name) => {
          if (location.type !== "directory") return
          const ok =
            createKind === "dir"
              ? await createDirAction.run({ parentPath: location.path, name })
              : await createFileAction.run({ parentPath: location.path, name })
          if (ok) setCreateKind(null)
        }}
      />

      {/* 重命名弹窗 */}
      <FilesNameDialog
        open={renameTarget !== null}
        title="重命名"
        description={renameTarget?.path ?? ""}
        initialValue={renameTarget?.name ?? ""}
        confirmLabel="保存名称"
        busy={renameAction.busy}
        onClose={() => setRenameTarget(null)}
        onConfirm={async (name) => {
          if (!renameTarget) return
          const ok = await renameAction.run({ path: renameTarget.path, name })
          if (ok) setRenameTarget(null)
        }}
      />

      {/* 复制到 / 移动到弹窗 */}
      <FilesTransferDialog
        open={transferState !== null}
        mode={transferState?.mode ?? "move"}
        names={(transferState?.items ?? []).map((i) => i.name)}
        defaultDest={currentDirPath}
        busy={copyAction.busy || moveAction.busy}
        onClose={() => setTransferState(null)}
        onConfirm={async (destPath) => {
          if (!transferState) return
          const paths = transferState.items.map((i) => i.path)
          const ok =
            transferState.mode === "copy"
              ? await copyAction.run({ paths, destPath })
              : await moveAction.run({ paths, destPath })
          if (ok) setTransferState(null)
        }}
      />

      {/* 回收/删除确认 AlertDialog */}
      <FilesDeleteDialog
        state={deleteDialog}
        busy={deleteAction.busy}
        onClose={() => setDeleteDialog(null)}
        onConfirm={async () => {
          if (!deleteDialog) return
          const ok = await deleteAction.run({
            paths: deleteDialog.paths,
            permanent: deleteDialog.permanent,
          })
          if (ok) setDeleteDialog(null)
        }}
      />

      {/* 前往文件夹弹窗 (⌘⇧G) */}
      <FilesGoToFolderDialog
        open={goToOpen}
        currentPath={currentDirPath}
        homePath={homePath}
        onClose={() => setGoToOpen(false)}
        onNavigate={(targetPath) =>
          navigate({ type: "directory", path: targetPath })
        }
      />
    </div>
  )
}
