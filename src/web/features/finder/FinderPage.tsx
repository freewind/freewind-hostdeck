import {
  copyEntries,
  createDirectory,
  createFile,
  deleteEntries,
  moveEntries,
  rebuildFsIndex,
  renameEntry,
  saveFileContent,
  uploadFile,
} from "@shared/client-api"
import { describeError, formatBytes, formatTimestamp } from "@shared/format"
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
import { useIsDesktop } from "@web/hooks/use-is-desktop"
import { useTaskAction } from "@web/hooks/use-task-action"
import { cn } from "@web/lib/utils"
import {
  AlertTriangle,
  ChevronRight,
  DatabaseZap,
  Folder,
  HardDrive,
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
  basenameOf,
  buildBreadcrumbs,
  dirnameOf,
  getSmartFolderMeta,
  normalizePath,
  sortFinderItems,
} from "./domain"
import {
  FinderDeleteDialog,
  FinderGoToFolderDialog,
  FinderNameDialog,
  FinderTransferDialog,
} from "./FinderDialogs"
import { FinderInspector } from "./FinderInspector"
import { FinderSidebar } from "./FinderSidebar"
import { FinderToolbar } from "./FinderToolbar"
import {
  FinderColumnsView,
  FinderGalleryView,
  FinderIconsView,
  type FinderItemActions,
  FinderListView,
} from "./FinderViews"
import { QuickLookDialog } from "./QuickLookDialog"
import {
  finderKeys,
  useFinderDirectoryQuery,
  useFinderHomeQuery,
  useFinderIndexStatusQuery,
  useFinderSearchQuery,
  useFinderSmartFolderQuery,
} from "./queries"
import { useFinderStore } from "./store"
import type { FinderItem, FinderLocation } from "./types"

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

export const FinderPage = () => {
  const queryClient = useQueryClient()
  const isDesktop = useIsDesktop()
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const uploadInputRef = useRef<HTMLInputElement | null>(null)

  const {
    tabs,
    activeTabId,
    viewMode,
    iconScale,
    sortBy,
    sortOrder,
    foldersFirst,
    showHidden,
    showInspector,
    showPathBar,
    sidebarOpen,
    favorites,
    tagsByPath,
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
    setIconScale,
    setSort,
    toggleFoldersFirst,
    toggleShowHidden,
    toggleInspector,
    toggleSidebar,
    addFavorite,
    removeFavorite,
    toggleTag,
    setClipboard,
    updateSearch,
    clearSearch,
  } = useFinderStore()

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

  const [searchExpanded, setSearchExpanded] = useState(false)
  const locationKey = JSON.stringify(location)
  const [selection, setSelection] = useState<{
    locationKey: string
    paths: Set<string>
    lastPath: string | null
  }>(() => ({ locationKey, paths: new Set(), lastPath: null }))
  const selectedPaths = useMemo(
    () =>
      selection.locationKey === locationKey
        ? selection.paths
        : new Set<string>(),
    [selection, locationKey]
  )
  const lastSelectedPath =
    selection.locationKey === locationKey ? selection.lastPath : null
  const setSelectedPaths = useCallback(
    (next: Set<string> | ((prev: Set<string>) => Set<string>)) => {
      setSelection((prev) => {
        const base =
          prev.locationKey === locationKey ? prev.paths : new Set<string>()
        return {
          locationKey,
          paths: typeof next === "function" ? next(base) : next,
          lastPath: prev.locationKey === locationKey ? prev.lastPath : null,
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
      }))
    },
    [locationKey]
  )
  const [quickLookPath, setQuickLookPath] = useState<string | null>(null)
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false)
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false)

  // 弹窗状态
  const [createKind, setCreateKind] = useState<"dir" | "file" | null>(null)
  const [renameTarget, setRenameTarget] = useState<FinderItem | null>(null)
  const [transferState, setTransferState] = useState<{
    mode: "copy" | "move"
    items: FinderItem[]
  } | null>(null)
  const [deleteTargets, setDeleteTargets] = useState<FinderItem[] | null>(null)
  const [goToOpen, setGoToOpen] = useState(false)
  const [uploading, setUploading] = useState(false)

  // 远程数据查询
  const indexStatusQuery = useFinderIndexStatusQuery()
  const dirQuery = useFinderDirectoryQuery(
    location.type === "directory" ? location.path : "/",
    location.type === "directory" && !hasActiveSearch
  )
  const smartQuery = useFinderSmartFolderQuery(
    location.type === "smart" ? location.smartId : "recents",
    location.type === "smart" && !hasActiveSearch
  )
  const searchQuery = useFinderSearchQuery(
    search,
    currentDirPath,
    showHidden,
    hasActiveSearch
  )

  // 本地彩色标签视图构建条目
  const tagItems = useMemo<FinderItem[]>(() => {
    if (location.type !== "tag") return []
    const matched: FinderItem[] = []
    for (const [itemPath, colors] of Object.entries(tagsByPath)) {
      if (!colors.includes(location.color)) continue
      matched.push({
        path: itemPath,
        name: basenameOf(itemPath),
        kind: itemPath.includes(".") ? "file" : "dir",
        size: 0,
        allocatedSize: null,
        modified: 0,
        hidden: basenameOf(itemPath).startsWith("."),
        folded: false,
        fileCount: null,
        dirCount: null,
        indexed: false,
      })
    }
    return matched
  }, [location, tagsByPath])

  // 聚合当前视图条目
  const rawItems = useMemo<FinderItem[]>(() => {
    if (hasActiveSearch) return searchQuery.data?.items ?? []
    if (location.type === "directory") return dirQuery.data?.items ?? []
    if (location.type === "smart") return smartQuery.data?.items ?? []
    return tagItems
  }, [
    hasActiveSearch,
    location.type,
    searchQuery.data,
    dirQuery.data,
    smartQuery.data,
    tagItems,
  ])

  const visibleItems = useMemo(() => {
    const filtered = showHidden
      ? rawItems
      : rawItems.filter((item) => !item.hidden)
    return sortFinderItems(filtered, sortBy, sortOrder, foldersFirst)
  }, [rawItems, showHidden, sortBy, sortOrder, foldersFirst])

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
    if (lastSelectedPath && itemByPath.has(lastSelectedPath)) {
      return itemByPath.get(lastSelectedPath) ?? null
    }
    return selectedItems[0] ?? null
  }, [lastSelectedPath, itemByPath, selectedItems])

  const quickLookItem = quickLookPath
    ? (itemByPath.get(quickLookPath) ?? primaryItem)
    : null
  const quickLookIndex = quickLookItem
    ? visibleItems.findIndex((i) => i.path === quickLookItem.path)
    : -1

  const invalidateFinder = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: finderKeys.all })
  }, [queryClient])

  // 写操作（统一经 useTaskAction 防重放）
  const createDirAction = useTaskAction({
    kind: "files:create",
    target: (p: { parentPath: string }) => p.parentPath,
    run: (reqId, p: { parentPath: string; name: string }) =>
      createDirectory(reqId, p.parentPath, p.name),
    onCompleted: async () => {
      toast.success("文件夹已创建")
      await invalidateFinder()
    },
  })

  const createFileAction = useTaskAction({
    kind: "files:create",
    target: (p: { parentPath: string }) => p.parentPath,
    run: (reqId, p: { parentPath: string; name: string }) =>
      createFile(reqId, p.parentPath, p.name),
    onCompleted: async () => {
      toast.success("文件已创建")
      await invalidateFinder()
    },
  })

  const renameAction = useTaskAction({
    kind: "files:rename",
    target: (p: { path: string }) => p.path,
    run: (reqId, p: { path: string; name: string }) =>
      renameEntry(reqId, p.path, p.name),
    onCompleted: async () => {
      toast.success("已重命名")
      await invalidateFinder()
    },
  })

  const deleteAction = useTaskAction({
    kind: "files:delete",
    target: (paths: string[]) => paths.join(","),
    run: (reqId, paths: string[]) => deleteEntries(reqId, paths),
    onCompleted: async (res) => {
      toast.success(`已删除 ${res.completed.length} 项`)
      setSelectedPaths(new Set())
      await invalidateFinder()
    },
  })

  const copyAction = useTaskAction({
    kind: "files:copy",
    target: (p: { destPath: string }) => p.destPath,
    run: (reqId, p: { paths: string[]; destPath: string }) =>
      copyEntries(reqId, p.paths, p.destPath),
    onCompleted: async (res) => {
      toast.success(`已复制 ${res.completed.length} 项`)
      await invalidateFinder()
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
      await invalidateFinder()
    },
  })

  const saveTextAction = useTaskAction({
    kind: "files:write",
    target: (p: { path: string }) => p.path,
    run: (reqId, p: { path: string; content: string }) =>
      saveFileContent(reqId, p.path, p.content),
    onCompleted: async () => {
      toast.success("文件已保存")
      await invalidateFinder()
    },
  })

  const rebuildIndexAction = useTaskAction({
    kind: "fs-index:rebuild",
    target: (p: { scope: "incremental" | "directory"; path?: string }) =>
      p.path ?? "incremental",
    run: (reqId, p: { scope: "incremental" | "directory"; path?: string }) =>
      rebuildFsIndex(reqId, p),
    onCompleted: async (res) => {
      toast.success(
        `索引已更新（${res.fileCount.toLocaleString()} 文件，耗时 ${(res.elapsedMs / 1000).toFixed(1)}s）`
      )
      await invalidateFinder()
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
      if (viewMode === "columns") {
        setColumnPath(item.path)
      }
    },
    [
      lastSelectedPath,
      visibleItems,
      viewMode,
      setColumnPath,
      setSelectedPaths,
      setLastSelectedPath,
    ]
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
      await invalidateFinder()
    } catch (error) {
      toast.error(`上传失败：${describeError(error)}`)
    } finally {
      setUploading(false)
      if (uploadInputRef.current) uploadInputRef.current.value = ""
    }
  }

  // Finder 键盘快捷键
  const onFinderKeyDown = useCallback(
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
        setViewMode("icons")
      } else if (mod && event.key === "2") {
        event.preventDefault()
        setViewMode("list")
      } else if (mod && event.key === "3") {
        event.preventDefault()
        setViewMode("columns")
      } else if (mod && event.key === "4") {
        event.preventDefault()
        setViewMode("gallery")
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
      } else if (
        (event.key === "ArrowDown" || event.key === "ArrowUp") &&
        visibleItems.length > 0
      ) {
        event.preventDefault()
        const idx = primaryItem
          ? visibleItems.findIndex((i) => i.path === primaryItem.path)
          : -1
        const delta = event.key === "ArrowDown" ? 1 : -1
        const nextIdx =
          idx < 0
            ? 0
            : Math.max(0, Math.min(visibleItems.length - 1, idx + delta))
        const nextItem = visibleItems[nextIdx]
        if (nextItem) {
          setSelectedPaths(new Set([nextItem.path]))
          setLastSelectedPath(nextItem.path)
        }
      }
    },
    [
      quickLookPath,
      location,
      visibleItems,
      selectedItems,
      primaryItem,
      clipboard,
      setViewMode,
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
      setLastSelectedPath,
    ]
  )

  useEffect(() => {
    window.addEventListener("keydown", onFinderKeyDown)
    return () => window.removeEventListener("keydown", onFinderKeyDown)
  }, [onFinderKeyDown])

  const itemActions: FinderItemActions = {
    onSelectItem: handleSelectItem,
    onOpenItem: handleOpenItem,
    onOpenInNewTab: (item) =>
      openNewTab({ type: "directory", path: item.path }),
    onQuickLook: (item) => setQuickLookPath(item.path),
    onRevealParent: (item) => {
      const parent = dirnameOf(item.path)
      navigate({ type: "directory", path: parent })
      setSelectedPaths(new Set([item.path]))
      setLastSelectedPath(item.path)
    },
    onRename: (item) => setRenameTarget(item),
    onDelete: (items) => setDeleteTargets(items),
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
    <FinderInspector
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
      onDelete={(item) => setDeleteTargets([item])}
      onMove={(item) => setTransferState({ mode: "move", items: [item] })}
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

      {/* 顶部 Finder 工具栏 + 搜索筛选条 + 标签页栏 */}
      <FinderToolbar
        tabs={tabs}
        activeTab={activeTab}
        viewMode={viewMode}
        sortBy={sortBy}
        sortOrder={sortOrder}
        foldersFirst={foldersFirst}
        showHidden={showHidden}
        showInspector={isDesktop ? showInspector : mobileInspectorOpen}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
        canGoParent={canGoParent}
        isDirectory={location.type === "directory" && !hasActiveSearch}
        search={search}
        searchExpanded={searchExpanded}
        searchInputRef={searchInputRef}
        refreshing={Boolean(activeQuery?.isFetching) || uploading}
        onToggleSidebar={() =>
          isDesktop ? toggleSidebar() : setMobileSidebarOpen((v) => !v)
        }
        onGoBack={goBack}
        onGoForward={goForward}
        onGoParent={() => {
          if (location.type === "directory") {
            navigate({ type: "directory", path: dirnameOf(location.path) })
          }
        }}
        onSwitchTab={switchTab}
        onCloseTab={closeTab}
        onNewTab={() => openNewTab()}
        onViewModeChange={setViewMode}
        onSortChange={setSort}
        onToggleFoldersFirst={toggleFoldersFirst}
        onToggleShowHidden={toggleShowHidden}
        onToggleInspector={() =>
          isDesktop ? toggleInspector() : setMobileInspectorOpen((v) => !v)
        }
        onCreateDir={() => setCreateKind("dir")}
        onCreateFile={() => setCreateKind("file")}
        onUploadClick={() => uploadInputRef.current?.click()}
        onOpenGoToFolder={() => setGoToOpen(true)}
        onRefresh={() => void invalidateFinder()}
        onSearchChange={updateSearch}
        onClearSearch={clearSearch}
        onToggleSearchExpanded={() => setSearchExpanded((v) => !v)}
      />

      {/* 智能文件夹 / 搜索状态横幅 */}
      {hasActiveSearch ? (
        <div className="flex items-center justify-between border-b bg-violet-500/8 px-3 py-1 text-xs">
          <span className="flex items-center gap-1.5">
            <Sparkles className="size-3.5 text-violet-500" />
            <span>
              索引检索：共命中{" "}
              <strong>
                {(searchQuery.data?.totalMatches ?? 0).toLocaleString()}
              </strong>{" "}
              项
              {searchQuery.data?.elapsedMs !== undefined
                ? `（${searchQuery.data.elapsedMs} ms）`
                : ""}
            </span>
          </span>
          <Button type="button" variant="ghost" size="xs" onClick={clearSearch}>
            退出搜索
          </Button>
        </div>
      ) : location.type === "smart" ? (
        <div className="flex items-center justify-between border-b bg-sky-500/8 px-3 py-1 text-xs">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <Sparkles className="size-3.5 text-sky-500" />
            <span>{getSmartFolderMeta(location.smartId).description}</span>
            {smartQuery.data?.elapsedMs !== undefined ? (
              <Badge variant="secondary" className="h-4 px-1 text-[10px]">
                {smartQuery.data.elapsedMs} ms
              </Badge>
            ) : null}
          </span>
        </div>
      ) : null}

      {/* 主体三栏：左侧栏 + 内容视图 + 右侧检验器 */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {isDesktop && sidebarOpen ? (
          <aside className="w-52 shrink-0 border-r bg-muted/15">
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
              正在加载…
            </div>
          ) : visibleItems.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
              <Folder className="size-10 opacity-30" />
              <div>
                {hasActiveSearch
                  ? "没有匹配的索引结果"
                  : location.type === "tag"
                    ? "该标签下还没有文件，可在任意文件右键菜单中添加标签"
                    : "此文件夹为空"}
              </div>
            </div>
          ) : viewMode === "list" ? (
            <FinderListView
              items={visibleItems}
              selectedPaths={selectedPaths}
              selectedItems={selectedItems}
              tagsByPath={tagsByPath}
              sortBy={sortBy}
              sortOrder={sortOrder}
              showParentPath={hasActiveSearch || location.type !== "directory"}
              canPaste={Boolean(clipboard && location.type === "directory")}
              onSortChange={setSort}
              actions={itemActions}
            />
          ) : viewMode === "icons" ? (
            <FinderIconsView
              items={visibleItems}
              selectedPaths={selectedPaths}
              selectedItems={selectedItems}
              tagsByPath={tagsByPath}
              iconScale={iconScale}
              canPaste={Boolean(clipboard && location.type === "directory")}
              onIconScaleChange={setIconScale}
              actions={itemActions}
            />
          ) : viewMode === "columns" &&
            location.type === "directory" &&
            !hasActiveSearch ? (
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
          <aside className="w-72 shrink-0 border-l bg-muted/10">
            {inspectorNode}
          </aside>
        ) : null}
      </div>

      {/* 底部路径栏 (macOS Path Bar) */}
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

      {/* 底部状态栏（项目数 + 选中统计 + fs-index 状态与增量更新） */}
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
            <SheetTitle className="text-sm">Finder 导航</SheetTitle>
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

      {/* Quick Look 空格快速预览弹窗 */}
      <QuickLookDialog
        item={quickLookItem}
        hasPrev={quickLookIndex > 0}
        hasNext={
          quickLookIndex >= 0 && quickLookIndex < visibleItems.length - 1
        }
        saving={saveTextAction.busy}
        onClose={() => setQuickLookPath(null)}
        onPrev={() => {
          if (quickLookIndex > 0) {
            const prev = visibleItems[quickLookIndex - 1]
            setQuickLookPath(prev.path)
            setSelectedPaths(new Set([prev.path]))
            setLastSelectedPath(prev.path)
          }
        }}
        onNext={() => {
          if (quickLookIndex >= 0 && quickLookIndex < visibleItems.length - 1) {
            const next = visibleItems[quickLookIndex + 1]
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
      />

      {/* 新建文件夹 / 文件弹窗 */}
      <FinderNameDialog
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
      <FinderNameDialog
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
      <FinderTransferDialog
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

      {/* 删除确认弹窗 */}
      <FinderDeleteDialog
        open={deleteTargets !== null}
        names={(deleteTargets ?? []).map((i) => i.name)}
        busy={deleteAction.busy}
        onClose={() => setDeleteTargets(null)}
        onConfirm={async () => {
          if (!deleteTargets) return
          const ok = await deleteAction.run(deleteTargets.map((i) => i.path))
          if (ok) setDeleteTargets(null)
        }}
      />

      {/* 前往文件夹弹窗 (⌘⇧G) */}
      <FinderGoToFolderDialog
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
