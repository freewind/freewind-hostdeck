import { ConfirmMenu } from "@freewind-ui/components/pop-confirm"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@freewind-ui/primitives/alert"
import { Badge } from "@freewind-ui/primitives/badge"
import { Button } from "@freewind-ui/primitives/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@freewind-ui/primitives/dialog"
import { type FileConflictPolicy, TASK_KINDS } from "@shared/api-contract"
import {
  copyEntries,
  createDirectory,
  createFile,
  crossHostTransferEntries,
  deleteEntries,
  fetchDirectory,
  getActiveHostId,
  moveEntries,
  renameEntry,
  restoreEntries,
  saveFileContent,
  subscribeActiveHostId,
  uploadFile,
} from "@shared/client-api"
import { describeError, formatBytes } from "@shared/format"
import { LOCAL_HOST_ID, sortByHostOrder } from "@shared/hosts"
import { useQueryClient } from "@tanstack/react-query"
import {
  createBatchUploadTracker,
  UploadProgressBar,
  type UploadProgressState,
} from "@web/components/custom/UploadProgressBar"
import { useHostsQuery } from "@web/features/hosts/queries"
import { registerTaskCompletion } from "@web/features/tasks/completion"
import { useHistoryOverlay } from "@web/hooks/use-history-overlay"
import { useIsDesktop } from "@web/hooks/use-is-desktop"
import { useTaskAction } from "@web/hooks/use-task-action"
import { cn } from "@web/lib/utils"
import {
  AlertTriangle,
  ArrowUp,
  ChevronRight,
  Folder,
  HardDrive,
  Layers,
  Sparkles,
} from "lucide-react"
import {
  type MouseEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { toast } from "sonner"
import { DisksPanel } from "./DisksPanel"
import { useDisks } from "./disksQueries"
import {
  buildBreadcrumbs,
  describeVolumeUsage,
  dirnameOf,
  findMountVolume,
  getSmartFolderMeta,
  groupFinderItemsByDirectory,
  isDescendantPath,
  normalizePath,
  sortFinderItems,
  summarizeFinderItems,
} from "./domain"
import {
  FINDER_DRAG_MIME,
  FileHostPane,
  type HostOptionItem,
  parseFinderDragPayload,
} from "./FileHostPane"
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
  FinderIconsView,
  type FinderItemActions,
  FinderListView,
} from "./FilesViews"
import {
  DropActionMenu,
  FileConflictDialog,
  FileTransferTasksBar,
  type PendingConflictState,
  type PendingDropRequest,
} from "./FileTransferOverlays"
import { QuickLookDialog } from "./QuickLookDialog"
import {
  filesKeys,
  useFinderDirectoryQuery,
  useFinderFlattenQuery,
  useFinderHomeQuery,
  useFinderIndexStatusQuery,
  useFinderSearchQuery,
  useFinderSmartFolderQuery,
} from "./queries"
import { ResultTreeView } from "./ResultTreeView"
import { buildResultTree, collectAllFilesInTreeOrder } from "./resultTree"
import { useFilesLocalStore } from "./store"
import type { FinderDragPayload, FinderItem, FinderLocation } from "./types"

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

export const FilesPage = ({
  onOpenCleanup,
}: {
  onOpenCleanup?: () => void
}) => {
  const queryClient = useQueryClient()
  const isDesktop = useIsDesktop()
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const uploadInputRef = useRef<HTMLInputElement | null>(null)

  const {
    activeHostId: storeHostId,
    tabs,
    activeTabId,
    viewMode,
    treeSortBy,
    treeCompact,
    includeSubdirs,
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
    extraPanes,
    splitDirection,
    initHomePath,
    switchHost,
    navigate,
    goBack,
    goForward,
    openNewTab,
    switchTab,
    closeTab,
    reorderTabs,
    setViewMode,
    setTreeSortBy,
    toggleTreeCompact,
    toggleIncludeSubdirs,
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
    addExtraPane,
    removeExtraPane,
    updateExtraPaneHost,
    initExtraPaneHome,
    navigateExtraPane,
    goBackExtraPane,
    goForwardExtraPane,
    setSplitDirection,
  } = useFilesLocalStore()

  const hostsQuery = useHostsQuery()
  const primaryHostId = useSyncExternalStore(
    subscribeActiveHostId,
    getActiveHostId,
    getActiveHostId
  )
  const hostSynced = storeHostId === primaryHostId

  useLayoutEffect(() => {
    if (storeHostId !== primaryHostId) {
      switchHost(primaryHostId)
    }
  }, [storeHostId, primaryHostId, switchHost])
  const hostOptions = useMemo<HostOptionItem[]>(() => {
    const overview = hostsQuery.data
    const localLabel = overview?.local.displayName || "本机"
    const localSubtitle = overview?.local.primaryIp
      ? `${overview.local.primaryIp}:${overview.local.port}`
      : "本机"
    const enabledRemotes = (overview?.hosts ?? []).filter((h) => h.enabled)
    const machineOptions = sortByHostOrder(
      [
        {
          id: LOCAL_HOST_ID,
          instanceId: overview?.local.instanceId ?? null,
          name: localLabel,
          subtitle: localSubtitle,
          isLocal: true,
        },
        ...enabledRemotes.map((remote) => ({
          id: remote.id,
          instanceId: remote.instanceId,
          host: remote.host,
          port: remote.port,
          name: remote.name,
          subtitle: `${remote.host}:${remote.port}`,
          isLocal: false,
        })),
      ],
      overview?.hostOrder ?? []
    )
    return machineOptions.map(({ id, name, subtitle, isLocal }) => ({
      id,
      name,
      subtitle,
      isLocal,
    }))
  }, [hostsQuery.data])

  const getHostName = useCallback(
    (hostId: string) =>
      hostOptions.find((item) => item.id === hostId)?.name ??
      (hostId === LOCAL_HOST_ID ? "本机" : hostId),
    [hostOptions]
  )
  const primaryHostName = getHostName(primaryHostId)
  const currentHostOption = useMemo<HostOptionItem>(
    () =>
      hostOptions.find((item) => item.id === primaryHostId) ?? {
        id: primaryHostId,
        name: primaryHostName,
        subtitle: primaryHostId === LOCAL_HOST_ID ? "本机" : primaryHostId,
        isLocal: primaryHostId === LOCAL_HOST_ID,
      },
    [hostOptions, primaryHostId, primaryHostName]
  )
  const currentHostOptions = useMemo(
    () => [currentHostOption],
    [currentHostOption]
  )
  const currentHostExtraPanes = useMemo(
    () => extraPanes.filter((pane) => pane.hostId === primaryHostId),
    [extraPanes, primaryHostId]
  )

  const [pendingDrop, setPendingDrop] = useState<PendingDropRequest | null>(
    null
  )
  const [pendingConflict, setPendingConflict] =
    useState<PendingConflictState | null>(null)
  const [mainDropActive, setMainDropActive] = useState(false)

  const homeQuery = useFinderHomeQuery()
  const homePath = homeQuery.data ?? "/"

  useEffect(() => {
    if (hostSynced && homeQuery.data) {
      initHomePath(homeQuery.data)
    }
  }, [hostSynced, homeQuery.data, initHomePath])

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

  // 磁盘与卷视图与目录/智能分类共用标签页与前进后退历史，搜索优先切回文件结果。
  const isDisksView = location.type === "disks" && !hasActiveSearch
  const disksQuery = useDisks()
  const mountedVolume = useMemo(
    () =>
      location.type === "directory"
        ? findMountVolume(location.path, disksQuery.query.data?.volumes ?? [])
        : null,
    [location, disksQuery.query.data?.volumes]
  )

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
  const [uploadProgress, setUploadProgress] =
    useState<UploadProgressState | null>(null)
  const [includeSubdirsConfirm, setIncludeSubdirsConfirm] = useState<{
    open: boolean
    count: number
    dirPath: string
  }>({ open: false, count: 0, dirPath: "" })

  // 窄屏浮层返回键管理
  useHistoryOverlay(mobileSidebarOpen, () => setMobileSidebarOpen(false))
  useHistoryOverlay(mobileInspectorOpen, () => setMobileInspectorOpen(false))
  useHistoryOverlay(quickLookPath !== null, () => setQuickLookPath(null))

  // 远程数据查询：普通目录仅在开启「含子目录」时递归拉取该目录下全部子目录与子文件
  const isRecursiveDir =
    location.type === "directory" && !hasActiveSearch && includeSubdirs
  const indexStatusQuery = useFinderIndexStatusQuery()
  const dirQuery = useFinderDirectoryQuery(
    location.type === "directory" ? location.path : "/",
    hostSynced &&
      location.type === "directory" &&
      !hasActiveSearch &&
      !isRecursiveDir
  )
  const estimatedRecursiveCount = useMemo(() => {
    const items = dirQuery.data?.items
    if (!items) return 0
    let total = 0
    for (const item of items) {
      if (item.kind === "dir") {
        total += 1 + (item.fileCount ?? 0) + (item.dirCount ?? 0)
      } else {
        total += 1
      }
    }
    return total
  }, [dirQuery.data?.items])

  const handleToggleIncludeSubdirs = useCallback(() => {
    if (includeSubdirs) {
      toggleIncludeSubdirs()
      return
    }
    if (location.type === "directory" && estimatedRecursiveCount >= 1000) {
      setIncludeSubdirsConfirm({
        open: true,
        count: estimatedRecursiveCount,
        dirPath: location.path,
      })
      return
    }
    toggleIncludeSubdirs()
  }, [estimatedRecursiveCount, includeSubdirs, location, toggleIncludeSubdirs])
  const flattenQuery = useFinderFlattenQuery(
    location.type === "directory" ? location.path : "/",
    showHidden,
    isRecursiveDir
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

  // 聚合当前视图条目，并过滤掉本会话已确认删除的路径
  const rawItems = useMemo<FinderItem[]>(() => {
    let base: FinderItem[]
    if (hasActiveSearch) base = searchQuery.data?.items ?? []
    else if (isRecursiveDir) base = flattenQuery.data?.items ?? []
    else if (location.type === "directory") base = dirQuery.data?.items ?? []
    else base = smartQuery.data?.items ?? []

    if (confirmedDeletedPaths.length === 0) return base
    return base.filter(
      (item) =>
        !confirmedDeletedPaths.some((deleted) =>
          isDescendantPath(deleted, item.path)
        )
    )
  }, [
    hasActiveSearch,
    isRecursiveDir,
    location.type,
    searchQuery.data,
    flattenQuery.data,
    dirQuery.data,
    smartQuery.data,
    confirmedDeletedPaths,
  ])

  const visibleItems = useMemo(() => {
    const filtered = showHidden
      ? rawItems
      : rawItems.filter((item) => !item.hidden)
    return sortFinderItems(filtered, sortBy, sortOrder, foldersFirst)
  }, [rawItems, showHidden, sortBy, sortOrder, foldersFirst])

  const visibleStats = useMemo(
    () => summarizeFinderItems(visibleItems),
    [visibleItems]
  )

  // Quick Look 上一项/下一项切换顺序与当前视图顺序一致
  const quickLookSequence = useMemo(() => {
    if (viewMode === "tree") {
      const tree = buildResultTree(visibleItems, {
        compactSingleChild: treeCompact,
        sortBy: treeSortBy,
      })
      return collectAllFilesInTreeOrder(tree.roots)
    }
    if (groupByDirectory) {
      const basePath = location.type === "directory" ? location.path : undefined
      return groupFinderItemsByDirectory(visibleItems, basePath).flatMap(
        (group) => group.items
      )
    }
    return visibleItems
  }, [
    viewMode,
    groupByDirectory,
    location,
    visibleItems,
    treeCompact,
    treeSortBy,
  ])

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
      registerTaskCompletion(TASK_KINDS.fileCrossHostTransfer, refresh),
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
      const trashedEntries = !input.permanent ? (res.trashed ?? []) : []
      const undoAction =
        trashedEntries.length > 0
          ? {
              label: "撤销",
              onClick: () => {
                void (async () => {
                  try {
                    const restored = await restoreEntries(
                      trashedEntries,
                      primaryHostId
                    )
                    if (restored.failed.length > 0) {
                      toast.warning(
                        `已恢复 ${restored.completed.length} 项，失败 ${restored.failed.length} 项`
                      )
                    } else {
                      toast.success(`已恢复 ${restored.completed.length} 项`)
                    }
                    setConfirmedDeletedPaths((prev) =>
                      prev.filter(
                        (p) =>
                          !restored.completed.map(normalizePath).includes(p)
                      )
                    )
                    await invalidateFiles()
                  } catch (error) {
                    toast.error(`恢复失败：${describeError(error)}`)
                  }
                })()
              },
            }
          : undefined
      if (issueCount === 0) {
        toast.success(`已${verb} ${completedPaths.length} 项`, {
          ...(undoAction ? { action: undoAction, duration: 8000 } : {}),
        })
      } else {
        toast.warning(
          `已${verb} ${completedPaths.length} 项，${issueCount} 项需要核实`,
          {
            ...(undoAction ? { action: undoAction, duration: 8000 } : {}),
          }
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
    run: (
      reqId,
      p: {
        paths: string[]
        destPath: string
        conflictPolicy?: FileConflictPolicy
        hostId?: string
      }
    ) =>
      copyEntries(reqId, p.paths, p.destPath, {
        conflictPolicy: p.conflictPolicy,
        hostId: p.hostId,
      }),
    onCompleted: async (res) => {
      toast.success(
        `已复制 ${res.completed.length} 项${res.skipped.length > 0 ? `，跳过 ${res.skipped.length} 项` : ""}`
      )
      await invalidateFiles()
    },
  })

  const moveAction = useTaskAction({
    kind: "files:move",
    target: (p: { destPath: string }) => p.destPath,
    run: (
      reqId,
      p: {
        paths: string[]
        destPath: string
        conflictPolicy?: FileConflictPolicy
        hostId?: string
      }
    ) =>
      moveEntries(reqId, p.paths, p.destPath, {
        conflictPolicy: p.conflictPolicy,
        hostId: p.hostId,
      }),
    onCompleted: async (res) => {
      toast.success(
        `已移动 ${res.completed.length} 项${res.skipped.length > 0 ? `，跳过 ${res.skipped.length} 项` : ""}`
      )
      setSelectedPaths(new Set())
      await invalidateFiles()
    },
  })

  const crossHostTransferAction = useTaskAction({
    kind: "files:cross-host-transfer",
    target: (p: { destHostName: string; destPath: string }) =>
      `${p.destHostName}:${p.destPath}`,
    run: (
      reqId,
      p: {
        mode: "copy" | "move"
        sourceHostId: string
        destHostId: string
        destHostName: string
        paths: string[]
        destPath: string
        conflictPolicy: FileConflictPolicy
      }
    ) =>
      crossHostTransferEntries(reqId, {
        mode: p.mode,
        sourceHostId: p.sourceHostId,
        destHostId: p.destHostId,
        paths: p.paths,
        destPath: p.destPath,
        conflictPolicy: p.conflictPolicy,
      }),
    onCompleted: async (res) => {
      const issueCount = res.failed.length + (res.partial?.length ?? 0)
      if (issueCount > 0) {
        const firstMsg =
          res.failed[0]?.message ?? res.partial?.[0]?.message ?? "部分条目失败"
        toast.error(
          `跨主机传输未全部成功（完成 ${res.completed.length} 项，失败 ${issueCount} 项）：${firstMsg}`
        )
      } else {
        toast.success(
          `跨主机传输完成：${res.completed.length} 项${res.skipped.length > 0 ? `，跳过 ${res.skipped.length} 项` : ""}`
        )
      }
      await invalidateFiles()
    },
  })

  const executeTransfer = useCallback(
    async (params: {
      mode: "copy" | "move"
      sourceHostId: string
      destHostId: string
      destHostName: string
      paths: string[]
      destPath: string
      conflictPolicy: FileConflictPolicy
    }): Promise<boolean> => {
      if (params.sourceHostId === params.destHostId) {
        if (params.mode === "copy") {
          return copyAction.run({
            paths: params.paths,
            destPath: params.destPath,
            conflictPolicy: params.conflictPolicy,
            hostId: params.destHostId,
          })
        }
        return moveAction.run({
          paths: params.paths,
          destPath: params.destPath,
          conflictPolicy: params.conflictPolicy,
          hostId: params.destHostId,
        })
      }
      return crossHostTransferAction.run({
        mode: params.mode,
        sourceHostId: params.sourceHostId,
        destHostId: params.destHostId,
        destHostName: params.destHostName,
        paths: params.paths,
        destPath: params.destPath,
        conflictPolicy: params.conflictPolicy,
      })
    },
    [copyAction, moveAction, crossHostTransferAction]
  )

  /** 统一传输入口：先检测目标目录同名冲突，有冲突则弹窗询问策略后再执行。 */
  const requestTransfer = useCallback(
    async (params: {
      mode: "copy" | "move"
      sourceHostId: string
      sourceHostName: string
      destHostId: string
      destHostName: string
      paths: string[]
      destPath: string
      clearClipboardOnSuccess?: boolean
    }) => {
      const validPaths =
        params.sourceHostId === params.destHostId
          ? params.paths.filter(
              (p) => normalizePath(p) !== normalizePath(params.destPath)
            )
          : params.paths
      if (validPaths.length === 0) return

      let conflictNames: string[] = []
      try {
        const listing = await fetchDirectory(params.destPath, params.destHostId)
        const existing = new Set(listing.entries.map((entry) => entry.name))
        conflictNames = validPaths
          .map((p) => normalizePath(p).split("/").filter(Boolean).pop() ?? "")
          .filter((name) => name.length > 0 && existing.has(name))
      } catch {
        // 读取目标列表失败时不阻断，交由后端任务校验并给出明确错误
      }

      if (conflictNames.length > 0) {
        setPendingConflict({
          mode: params.mode,
          sourceHostId: params.sourceHostId,
          sourceHostName: params.sourceHostName,
          destHostId: params.destHostId,
          destHostName: params.destHostName,
          paths: validPaths,
          destPath: params.destPath,
          conflictNames,
        })
        return
      }

      const ok = await executeTransfer({
        mode: params.mode,
        sourceHostId: params.sourceHostId,
        destHostId: params.destHostId,
        destHostName: params.destHostName,
        paths: validPaths,
        destPath: params.destPath,
        conflictPolicy: "fail",
      })
      if (ok && params.clearClipboardOnSuccess) {
        setClipboard(null)
      }
    },
    [executeTransfer, setClipboard]
  )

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
    },
    [lastSelectedPath, visibleItems, setSelectedPaths, setLastSelectedPath]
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

  const handlePasteInto = useCallback(
    async (destHostId: string, destPath: string) => {
      if (!clipboard || clipboard.paths.length === 0) return
      const sourceHostId = clipboard.hostId ?? primaryHostId
      const sourceHostName = clipboard.hostName ?? getHostName(sourceHostId)
      const destHostName = getHostName(destHostId)
      await requestTransfer({
        mode: clipboard.mode === "cut" ? "move" : "copy",
        sourceHostId,
        sourceHostName,
        destHostId,
        destHostName,
        paths: clipboard.paths,
        destPath,
        clearClipboardOnSuccess: clipboard.mode === "cut",
      })
    },
    [clipboard, primaryHostId, getHostName, requestTransfer]
  )

  const handlePaste = useCallback(async () => {
    if (!clipboard || clipboard.paths.length === 0) return
    if (location.type !== "directory") {
      toast.error("只能在真实文件夹内粘贴")
      return
    }
    await handlePasteInto(primaryHostId, location.path)
  }, [clipboard, location, primaryHostId, handlePasteInto])

  const handleOpenDropMenu = useCallback(
    (
      payload: FinderDragPayload,
      destHostId: string,
      destHostName: string,
      destPath: string,
      pos: { x: number; y: number }
    ) => {
      const validPaths =
        payload.sourceHostId === destHostId
          ? payload.paths.filter(
              (p) => normalizePath(p) !== normalizePath(destPath)
            )
          : payload.paths
      if (validPaths.length === 0) return
      setPendingDrop({
        sourceHostId: payload.sourceHostId,
        sourceHostName: payload.sourceHostName,
        destHostId,
        destHostName,
        paths: validPaths,
        destPath,
        x: pos.x,
        y: pos.y,
      })
    },
    []
  )

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || location.type !== "directory") return
    const list = Array.from(files)
    setUploading(true)
    const tracker = createBatchUploadTracker(list, setUploadProgress)
    let success = 0
    try {
      for (const [index, file] of list.entries()) {
        const entry = tracker.startFile(file, index)
        await uploadFile(location.path, file, {
          onProgress: entry.onProgress,
        })
        entry.finishFile()
        success += 1
      }
      toast.success(`已上传 ${success} 个文件`)
      await invalidateFiles()
    } catch (error) {
      toast.error(`上传失败：${describeError(error)}`)
    } finally {
      setUploading(false)
      setUploadProgress(null)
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
        setViewMode("list")
      } else if (mod && event.key === "2") {
        event.preventDefault()
        setViewMode("icons")
      } else if (mod && event.key === "3") {
        event.preventDefault()
        setViewMode("tree")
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
    onQuickLook: (item) => setQuickLookPath(item.path),
    onRevealParent: (item) => {
      const parent = dirnameOf(item.path)
      navigate({ type: "directory", path: parent })
      setSelectedPaths(new Set([item.path]))
      setLastSelectedPath(item.path)
    },
    onRename: (item) => setRenameTarget(item),
    onDelete: (items, permanent = false) => {
      if (permanent) {
        setDeleteDialog(buildDeleteStateForItems(items, true))
        return
      }
      void deleteAction.run({
        paths: items.map((i) => i.path),
        permanent: false,
      })
    },
    onDeleteNow: (items, permanent = false) => {
      void deleteAction.run({
        paths: items.map((i) => i.path),
        permanent,
      })
    },
    onCopyClipboard: (items) => {
      setClipboard({
        mode: "copy",
        hostId: primaryHostId,
        hostName: primaryHostName,
        paths: items.map((i) => i.path),
      })
      toast.success(`已拷贝 ${items.length} 项`)
    },
    onCutClipboard: (items) => {
      setClipboard({
        mode: "cut",
        hostId: primaryHostId,
        hostName: primaryHostName,
        paths: items.map((i) => i.path),
      })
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
    onDropToDir: (dest, payload, pos) =>
      handleOpenDropMenu(payload, primaryHostId, primaryHostName, dest, pos),
  }

  const activeQuery = hasActiveSearch
    ? searchQuery
    : isRecursiveDir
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
      trashPath={dirQuery.data?.trashPath}
      activeLocation={location}
      favorites={favorites}
      indexReady={Boolean(indexStatusQuery.data?.ready)}
      onSelect={(loc: FinderLocation) => {
        navigate(loc)
        setMobileSidebarOpen(false)
      }}
      onOpenInNewTab={(loc: FinderLocation) => openNewTab(loc)}
      onAddFavorite={(favorite) => {
        addFavorite(favorite)
        toast.success(`已将「${favorite.label}」添加到个人收藏`)
      }}
      onRemoveFavorite={removeFavorite}
      onDropToPath={(dest, paths, copy) =>
        void requestTransfer({
          mode: copy ? "copy" : "move",
          sourceHostId: primaryHostId,
          sourceHostName: primaryHostName,
          destHostId: primaryHostId,
          destHostName: primaryHostName,
          paths,
          destPath: dest,
        })
      }
    />
  )

  const inspectorNode = (
    <FilesInspector
      item={selectedItems.length <= 1 ? primaryItem : null}
      selectedCount={selectedItems.length}
      selectedTotalSize={selectedTotalSize}
      isFavorite={
        primaryItem ? favorites.some((f) => f.path === primaryItem.path) : false
      }
      onQuickLook={(item) => setQuickLookPath(item.path)}
      onOpen={handleOpenItem}
      onRevealParent={itemActions.onRevealParent}
      onRename={(item) => setRenameTarget(item)}
      onDelete={(item, permanent = false) => {
        if (permanent) {
          setDeleteDialog(buildDeleteStateForItems([item], true))
          return
        }
        void deleteAction.run({ paths: [item.path], permanent: false })
      }}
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
    />
  )

  const breadcrumbs =
    location.type === "directory" ? buildBreadcrumbs(location.path) : []

  const resultMeta = hasActiveSearch ? searchQuery.data : smartQuery.data

  return (
    <div className="flex h-[calc(100dvh-5rem)] min-h-[540px] flex-col overflow-hidden rounded-lg border bg-background shadow-sm">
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
        isDisksView={isDisksView}
        hideBrowserControls={viewMode === "list" && !isDisksView}
        isCurrentDirFavorite={isCurrentDirFavorite}
        includeSubdirs={includeSubdirs}
        groupByDirectory={groupByDirectory}
        search={search}
        searchExpanded={searchExpanded}
        searchInputRef={searchInputRef}
        refreshing={
          isDisksView
            ? disksQuery.query.isFetching
            : Boolean(activeQuery?.isFetching) || uploading
        }
        onToggleSidebar={() =>
          isDesktop ? toggleSidebar() : setMobileSidebarOpen((v) => !v)
        }
        onGoBack={goBack}
        onGoForward={goForward}
        onGoParent={handleGoParent}
        onToggleCurrentFavorite={handleToggleCurrentFavorite}
        onSwitchTab={switchTab}
        onCloseTab={closeTab}
        onReorderTabs={reorderTabs}
        onNewTab={() => openNewTab()}
        onViewModeChange={setViewMode}
        onSortChange={setSort}
        onToggleFoldersFirst={toggleFoldersFirst}
        onToggleIncludeSubdirs={handleToggleIncludeSubdirs}
        onToggleGroupByDirectory={toggleGroupByDirectory}
        onToggleShowHidden={toggleShowHidden}
        onToggleInspector={() =>
          isDesktop ? toggleInspector() : setMobileInspectorOpen((v) => !v)
        }
        onCreateDir={() => setCreateKind("dir")}
        onCreateFile={() => setCreateKind("file")}
        onUploadClick={() => uploadInputRef.current?.click()}
        onOpenGoToFolder={() => setGoToOpen(true)}
        onRefresh={() =>
          isDisksView ? disksQuery.refresh() : void invalidateFiles()
        }
        onSearchChange={updateSearch}
        onClearSearch={clearSearch}
        onToggleSearchExpanded={() => setSearchExpanded((v) => !v)}
        hostOptions={currentHostOptions}
        extraPaneCount={currentHostExtraPanes.length}
        splitDirection={splitDirection}
        onAddHostPane={() => {
          addExtraPane(primaryHostId)
        }}
        onToggleSplitDirection={() =>
          setSplitDirection(
            splitDirection === "horizontal" ? "vertical" : "horizontal"
          )
        }
      />

      {/* 后台文件传输进度条（支持实时进度与一键停止） */}
      <FileTransferTasksBar onTaskSettled={() => void invalidateFiles()} />
      {uploadProgress ? <UploadProgressBar progress={uploadProgress} /> : null}

      {/* 智能分类 / 索引检索 / 含子目录 状态横幅 */}
      {hasActiveSearch ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-violet-500/8 px-3 py-1 text-xs">
          <span className="flex flex-wrap items-center gap-1.5">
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
                  共 <strong>{visibleStats.dirCount.toLocaleString()}</strong>{" "}
                  个目录 ·{" "}
                  <strong>{visibleStats.fileCount.toLocaleString()}</strong>{" "}
                  个文件
                </>
              )}
              {visibleStats.fileTotalSize > 0
                ? ` · ${formatBytes(visibleStats.fileTotalSize)}`
                : ""}
              {resultMeta?.elapsedMs !== undefined
                ? `（${resultMeta.elapsedMs} ms）`
                : ""}
            </span>
          </span>
          <Button type="button" variant="ghost" size="sm" onClick={clearSearch}>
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
                  : `${visibleStats.fileCount.toLocaleString()} 个文件 · ${formatBytes(visibleStats.fileTotalSize)}`}
              </Badge>
            ) : null}
            {resultMeta?.elapsedMs !== undefined ? (
              <Badge variant="outline" className="h-4 px-1 text-[10px]">
                {resultMeta.elapsedMs} ms
              </Badge>
            ) : null}
          </span>
        </div>
      ) : isRecursiveDir ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-emerald-500/8 px-3 py-1 text-xs">
          <span className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
            <Layers className="size-3.5 text-emerald-500" />
            <span>
              含全部子目录与子文件：
              <strong>{visibleStats.dirCount.toLocaleString()}</strong> 个目录 ·{" "}
              <strong>{visibleStats.fileCount.toLocaleString()}</strong> 个文件
              {visibleStats.fileTotalSize > 0
                ? ` · ${formatBytes(visibleStats.fileTotalSize)}`
                : ""}
              {flattenQuery.data?.truncated
                ? `（已截断，索引共 ${(flattenQuery.data.totalMatches ?? 0).toLocaleString()} 项）`
                : ""}
              {flattenQuery.data?.elapsedMs !== undefined
                ? `（${flattenQuery.data.elapsedMs} ms）`
                : ""}
            </span>
          </span>
          {includeSubdirs ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={toggleIncludeSubdirs}
            >
              仅看当前层
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* 主体：支持单窗格或多主机分屏 */}
      <div
        className={cn(
          "flex min-h-0 flex-1 overflow-hidden",
          currentHostExtraPanes.length > 0 &&
            (isDesktop && splitDirection === "horizontal"
              ? "flex-row divide-x"
              : "flex-col divide-y")
        )}
      >
        <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
          {isDesktop && sidebarOpen ? (
            <aside className="min-h-0 w-52 shrink-0 overflow-hidden border-r bg-subtle/15">
              {sidebarNode}
            </aside>
          ) : null}

          <main
            className={cn(
              "relative flex min-w-0 flex-1 flex-col overflow-hidden transition-colors",
              mainDropActive && "bg-primary/5 ring-1 ring-primary/40 ring-inset"
            )}
            onDragOver={(e) => {
              if (
                location.type === "directory" &&
                e.dataTransfer.types.includes(FINDER_DRAG_MIME)
              ) {
                e.preventDefault()
                setMainDropActive(true)
              }
            }}
            onDragLeave={(e) => {
              if (e.currentTarget === e.target) {
                setMainDropActive(false)
              }
            }}
            onDrop={(e) => {
              if (location.type !== "directory") return
              e.preventDefault()
              setMainDropActive(false)
              const payload = parseFinderDragPayload(
                e.dataTransfer,
                primaryHostId,
                primaryHostName
              )
              if (payload) {
                handleOpenDropMenu(
                  payload,
                  primaryHostId,
                  primaryHostName,
                  location.path,
                  { x: e.clientX, y: e.clientY }
                )
              }
            }}
          >
            {!isDisksView &&
            !hasActiveSearch &&
            !isRecursiveDir &&
            location.type === "directory" &&
            dirQuery.data?.liveError ? (
              <div className="shrink-0 px-3 pt-2">
                <Alert variant="destructive">
                  <AlertTriangle className="size-4" />
                  <AlertTitle>
                    实时目录读取失败，当前展示本地索引缓存
                  </AlertTitle>
                  <AlertDescription>{dirQuery.data.liveError}</AlertDescription>
                </Alert>
              </div>
            ) : null}
            {isDisksView ? (
              <DisksPanel
                onOpenDirectory={(path) =>
                  navigate({ type: "directory", path })
                }
                onOpenCleanup={onOpenCleanup}
              />
            ) : viewMode === "list" ? (
              <FinderListView
                items={visibleItems}
                selectedPaths={selectedPaths}
                selectedItems={selectedItems}
                sortBy={sortBy}
                sortOrder={sortOrder}
                showParentPath={
                  hasActiveSearch ||
                  isRecursiveDir ||
                  location.type !== "directory"
                }
                groupByDirectory={groupByDirectory}
                basePath={
                  location.type === "directory" ? location.path : undefined
                }
                canPaste={Boolean(clipboard && location.type === "directory")}
                currentPath={
                  location.type === "directory" ? location.path : "/"
                }
                isDirectory={location.type === "directory" && !hasActiveSearch}
                canGoBack={canGoBack}
                canGoForward={canGoForward}
                loading={Boolean(activeQuery?.isLoading)}
                error={
                  activeQuery?.isError ? describeError(activeQuery.error) : null
                }
                emptyText={
                  hasActiveSearch
                    ? "没有匹配的索引结果"
                    : location.type === "smart"
                      ? "本机索引中暂无该分类的文件"
                      : "此文件夹为空"
                }
                onBack={goBack}
                onForward={goForward}
                onRefresh={() => void invalidateFiles()}
                onCreateFolder={() => setCreateKind("dir")}
                onCreateFile={() => setCreateKind("file")}
                onUpload={() => uploadInputRef.current?.click()}
                onSelectionPathsChange={(paths) => {
                  setSelectedPaths(new Set(paths))
                  if (paths.length > 0) {
                    setLastSelectedPath(paths[paths.length - 1] ?? null)
                  }
                }}
                onGoParent={
                  !hasActiveSearch && canGoParent ? handleGoParent : undefined
                }
                onOpenDirectory={(dirPath) =>
                  navigate({ type: "directory", path: dirPath })
                }
                onSortChange={setSort}
                hostId={primaryHostId}
                hostName={primaryHostName}
                actions={itemActions}
              />
            ) : activeQuery?.isError ? (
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
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                {!hasActiveSearch && canGoParent ? (
                  <button
                    type="button"
                    onClick={handleGoParent}
                    className="grid w-full shrink-0 cursor-pointer grid-cols-[minmax(180px,1fr)_130px_110px_88px_32px] items-center gap-2 border-b border-border/40 px-3 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:bg-subtle/50 hover:text-foreground"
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
                ) : null}
                <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
                  <Folder className="size-10 opacity-30" />
                  <div>
                    {hasActiveSearch
                      ? "没有匹配的索引结果"
                      : location.type === "smart"
                        ? "本机索引中暂无该分类的文件"
                        : "此文件夹为空"}
                  </div>
                </div>
              </div>
            ) : viewMode === "tree" ? (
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
                onRequestDelete={(request) => {
                  if (request.permanent) {
                    setDeleteDialog(request)
                    return
                  }
                  void deleteAction.run({
                    paths: request.paths,
                    permanent: false,
                  })
                }}
              />
            ) : (
              <FinderIconsView
                items={visibleItems}
                selectedPaths={selectedPaths}
                selectedItems={selectedItems}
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
                hostId={primaryHostId}
                hostName={primaryHostName}
                actions={itemActions}
              />
            )}
          </main>

          {isDesktop &&
          showInspector &&
          currentHostExtraPanes.length === 0 &&
          !isDisksView ? (
            <aside className="min-h-0 w-72 shrink-0 overflow-hidden border-l bg-subtle/10">
              {inspectorNode}
            </aside>
          ) : null}
        </div>

        {currentHostExtraPanes.map((pane) => (
          <div
            key={pane.id}
            className="flex min-h-0 min-w-0 flex-1 overflow-hidden"
          >
            <FileHostPane
              pane={pane}
              hostOptions={currentHostOptions}
              showHidden={showHidden}
              clipboard={clipboard}
              onChangeHost={updateExtraPaneHost}
              onInitHome={initExtraPaneHome}
              onNavigate={navigateExtraPane}
              onGoBack={goBackExtraPane}
              onGoForward={goForwardExtraPane}
              onClose={removeExtraPane}
              onCopyToClipboard={setClipboard}
              onPasteIntoPane={(destHostId, destPath) =>
                void handlePasteInto(destHostId, destPath)
              }
              onDropRequest={handleOpenDropMenu}
            />
          </div>
        ))}
      </div>

      {/* 底部路径栏 */}
      {showPathBar && breadcrumbs.length > 0 ? (
        <div className="flex items-center gap-0.5 overflow-x-auto border-t bg-subtle/20 px-3 py-1 text-[11px] select-none">
          {breadcrumbs.map((seg, idx) => (
            <div key={seg.path} className="flex shrink-0 items-center gap-0.5">
              {idx > 0 ? (
                <ChevronRight className="size-3 text-muted-foreground/60" />
              ) : null}
              <button
                type="button"
                onClick={() => navigate({ type: "directory", path: seg.path })}
                className={cn(
                  "flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 transition hover:bg-subtle",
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

      {/* 底部状态栏（磁盘视图不展示文件统计） */}
      {isDisksView ? null : (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-subtle/30 px-3 py-1 text-[11px] text-muted-foreground select-none">
          <div className="flex flex-wrap items-center gap-2">
            <span>
              {visibleStats.dirCount > 0 && visibleStats.fileCount > 0
                ? `${visibleStats.dirCount.toLocaleString()} 个目录 · ${visibleStats.fileCount.toLocaleString()} 个文件`
                : visibleStats.dirCount > 0
                  ? `${visibleStats.dirCount.toLocaleString()} 个目录`
                  : `${visibleStats.fileCount.toLocaleString()} 个文件`}
              {visibleStats.fileTotalSize > 0
                ? ` · ${formatBytes(visibleStats.fileTotalSize)}`
                : ""}
            </span>
            {selectedItems.length > 0 ? (
              <span>
                · 已选 {selectedItems.length} 项（
                {formatBytes(selectedTotalSize)}）
              </span>
            ) : null}
            {clipboard ? (
              <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
                剪贴板：{clipboard.mode === "copy" ? "拷贝" : "剪切"}{" "}
                {clipboard.paths.length} 项
                {clipboard.hostName ? `（${clipboard.hostName}）` : ""}
              </Badge>
            ) : null}
            {mountedVolume ? (
              <button
                type="button"
                onClick={() => navigate({ type: "disks" })}
                title="查看磁盘与卷"
                className="flex cursor-pointer items-center gap-1 rounded border bg-background/70 px-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-subtle hover:text-foreground"
              >
                <HardDrive className="size-3" />
                <span>
                  {mountedVolume.name} · {describeVolumeUsage(mountedVolume)}
                </span>
              </button>
            ) : null}
          </div>
        </div>
      )}

      {/* 移动端侧边栏抽屉 */}
      <Dialog open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
        <DialogContent className="p-0">
          <DialogHeader className="border-b px-3 py-2.5">
            <DialogTitle className="text-sm">文件导航</DialogTitle>
          </DialogHeader>
          <div className="h-[calc(100%-3rem)]">{sidebarNode}</div>
        </DialogContent>
      </Dialog>

      {/* 移动端检验器抽屉 */}
      <Dialog open={mobileInspectorOpen} onOpenChange={setMobileInspectorOpen}>
        <DialogContent className="p-0">
          <DialogHeader className="border-b px-3 py-2.5">
            <DialogTitle className="text-sm">简介与预览</DialogTitle>
          </DialogHeader>
          <div className="h-[calc(100%-3rem)]">{inspectorNode}</div>
        </DialogContent>
      </Dialog>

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
        onDelete={(item, permanent = false) => {
          if (permanent) {
            setDeleteDialog(buildDeleteStateForItems([item], true))
            return
          }
          void deleteAction.run({ paths: [item.path], permanent: false })
        }}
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
          const req = transferState
          setTransferState(null)
          await requestTransfer({
            mode: req.mode,
            sourceHostId: primaryHostId,
            sourceHostName: primaryHostName,
            destHostId: primaryHostId,
            destHostName: primaryHostName,
            paths: req.items.map((i) => i.path),
            destPath,
          })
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

      {/* 含子目录大数量确认 AlertDialog */}
      <ConfirmMenu
        open={includeSubdirsConfirm.open}
        onOpenChange={(open) =>
          setIncludeSubdirsConfirm((prev) => ({ ...prev, open }))
        }
        actionLabel="展开全部"
        onConfirm={() => {
          setIncludeSubdirsConfirm((prev) => ({ ...prev, open: false }))
          toggleIncludeSubdirs()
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

      {/* 拖拽放下后的操作菜单：复制到这里 / 移动到这里 */}
      <DropActionMenu
        request={pendingDrop}
        onClose={() => setPendingDrop(null)}
        onSelect={(mode) => {
          const req = pendingDrop
          setPendingDrop(null)
          if (!req) return
          void requestTransfer({
            mode,
            sourceHostId: req.sourceHostId,
            sourceHostName: req.sourceHostName,
            destHostId: req.destHostId,
            destHostName: req.destHostName,
            paths: req.paths,
            destPath: req.destPath,
          })
        }}
      />

      {/* 同名冲突询问弹窗：覆盖 / 跳过 / 保留两份 */}
      <FileConflictDialog
        state={pendingConflict}
        onCancel={() => setPendingConflict(null)}
        onChoose={(policy) => {
          const req = pendingConflict
          setPendingConflict(null)
          if (!req) return
          void executeTransfer({
            mode: req.mode,
            sourceHostId: req.sourceHostId,
            destHostId: req.destHostId,
            destHostName: req.destHostName,
            paths: req.paths,
            destPath: req.destPath,
            conflictPolicy: policy,
          }).then((ok) => {
            if (ok && req.mode === "move" && clipboard?.mode === "cut") {
              setClipboard(null)
            }
          })
        }}
      />
    </div>
  )
}
