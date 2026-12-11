import {
  type ActionResponse,
  type FileBatchResult,
  type FileEntry,
  type FsIndexRebuildBody,
  type FsIndexRebuildResult,
  TASK_KINDS,
} from "@shared/api-contract"
import {
  copyEntries as copyEntriesApi,
  createDirectory as createDirectoryApi,
  createFile as createFileApi,
  deleteEntries as deleteEntriesApi,
  downloadFileUrl,
  moveEntries as moveEntriesApi,
  rebuildFsIndex as rebuildFsIndexApi,
  renameEntry as renameEntryApi,
} from "@shared/client-api"
import {
  fileDirectoryTarget,
  fileTaskTarget,
  fsIndexRebuildTaskTarget,
} from "@shared/task-targets"
import { useQueryClient } from "@tanstack/react-query"
import {
  buildCrumbs,
  dirnameOf,
  type PathCrumb,
  parentPath,
  withName,
} from "@web/features/files/domain"
import {
  getActiveTabOfPane,
  type PaneId,
} from "@web/features/files/finderWorkspace"
import {
  type FileSearchRequest,
  filesKeys,
  SEARCH_CURRENT_DEPTH,
  SEARCH_SUBTREE_DEPTH,
  useDirectoryQuery,
  useFileSearchQuery,
  useFsIndexStatusQuery,
} from "@web/features/files/queries"
import { useFilesLocalStore } from "@web/features/files/store"
import { registerTaskCompletion } from "@web/features/tasks/completion"
import { useTaskAction } from "@web/hooks/use-task-action"
import { useCallback, useEffect, useMemo } from "react"
import { toast } from "sonner"

/** 用临时 <a> 触发浏览器原生下载；window.open 在非直接点击时会被拦截。 */
const triggerDownload = (path: string): void => {
  const link = document.createElement("a")
  link.href = downloadFileUrl(path)
  link.download = ""
  document.body.append(link)
  link.click()
  link.remove()
}

/**
 * 文件管理页的数据入口。
 *
 * - 远程状态：TanStack Query（每个目录一份 DirectoryResponse，树与表共用）
 * - 本地共享状态：Zustand（当前目录、树的展开、表格的勾选）
 * - 页面级瞬时状态：React state（表格排序、弹窗开关，留在各自组件里）
 */
export const useFiles = (paneId: PaneId = "primary") => {
  const queryClient = useQueryClient()
  const local = useFilesLocalStore()
  const pane = local.finder.panes[paneId]
  const activeTab = getActiveTabOfPane(pane)

  // 根目录：空串请求由服务端解析成真实根路径，树根与面包屑都以它为准
  const rootQuery = useDirectoryQuery("")
  const rootPath = rootQuery.data?.path ?? ""

  // 当前目录：根定位完成后就用真实根路径，与目录树共用同一份缓存
  const targetPath = activeTab.path === "" ? rootPath : activeTab.path
  const currentQuery = useDirectoryQuery(targetPath)
  const indexStatusQuery = useFsIndexStatusQuery()

  const refreshFiles = useCallback((): void => {
    void queryClient.invalidateQueries({ queryKey: ["files"] })
    void queryClient.invalidateQueries({ queryKey: filesKeys.indexStatus })
  }, [queryClient])

  // 新建、改名、保存内容与索引重建完成后统一刷新目录与索引状态缓存。
  useEffect(() => {
    const unregister = [
      registerTaskCompletion(TASK_KINDS.fileCreate, refreshFiles),
      registerTaskCompletion(TASK_KINDS.fileRename, refreshFiles),
      registerTaskCompletion(TASK_KINDS.fileWriteContent, refreshFiles),
      registerTaskCompletion(TASK_KINDS.fsIndexRebuild, () => {
        refreshFiles()
        void queryClient.invalidateQueries({ queryKey: ["disk-growth"] })
      }),
    ]
    return () => {
      for (const off of unregister) off()
    }
  }, [queryClient, refreshFiles])

  const rebuildIndexAction = useTaskAction<
    FsIndexRebuildResult,
    FsIndexRebuildBody
  >({
    kind: TASK_KINDS.fsIndexRebuild,
    target: (payload) =>
      fsIndexRebuildTaskTarget(payload.scope ?? "full", payload.path),
    run: (requestId, payload) => rebuildFsIndexApi(requestId, payload),
    onCompleted: (result) => {
      refreshFiles()
      void queryClient.invalidateQueries({ queryKey: ["disk-growth"] })
      toast.success(
        result.scope === "full"
          ? `全盘索引已重建（${result.dirCount} 个目录、${result.fileCount} 个文件）`
          : `目录索引已更新：${result.roots[0] ?? "/"}（${result.fileCount} 个文件）`
      )
    },
  })

  const createAction = useTaskAction<
    ActionResponse,
    { kind: "mkdir" | "newfile"; parent: string; name: string }
  >({
    kind: TASK_KINDS.fileCreate,
    target: (payload) => fileDirectoryTarget(payload.parent),
    run: (requestId, payload) =>
      payload.kind === "mkdir"
        ? createDirectoryApi(requestId, payload.parent, payload.name)
        : createFileApi(requestId, payload.parent, payload.name),
    onCompleted: (result) => {
      refreshFiles()
      toast.success(result.message)
    },
  })

  const renameAction = useTaskAction<
    ActionResponse,
    { path: string; name: string }
  >({
    kind: TASK_KINDS.fileRename,
    target: (payload) => fileDirectoryTarget(dirnameOf(payload.path)),
    run: (requestId, payload) =>
      renameEntryApi(requestId, payload.path, payload.name),
    onCompleted: (result, payload) => {
      local.replaceSelectedPath(
        payload.path,
        withName(payload.path, payload.name),
        paneId
      )
      refreshFiles()
      toast.success(result.message)
    },
  })
  /** 三个批量操作的终态统一刷新目录缓存（慢路径走这里）。 */
  useEffect(() => {
    const refresh = (): void => {
      void queryClient.invalidateQueries({ queryKey: ["files"] })
    }
    const unregister = [
      registerTaskCompletion(TASK_KINDS.fileDelete, refresh),
      registerTaskCompletion(TASK_KINDS.fileCopy, refresh),
      registerTaskCompletion(TASK_KINDS.fileMove, refresh),
    ]
    return () => {
      for (const off of unregister) off()
    }
  }, [queryClient])

  const deleteAction = useTaskAction<FileBatchResult, string[]>({
    kind: TASK_KINDS.fileDelete,
    target: fileTaskTarget,
    run: (requestId, paths) => deleteEntriesApi(requestId, paths),
    onCompleted: (result, paths) => {
      const issueMessages = [
        ...result.failed.map((item) => item.message),
        ...(result.partial ?? []).map((item) => item.message),
      ]
      const issueCount = issueMessages.length
      // 有失败或需核实项时是部分完成，不能报成成功。
      if (issueCount === 0) {
        toast.success(`已删除 ${result.completed.length} 项`)
      } else {
        toast.warning(
          `已删除 ${result.completed.length} 项，${issueCount} 项需要核实`,
          { description: issueMessages.join("；") }
        )
      }

      if (
        result.failed.length === 0 &&
        (result.partial?.length ?? 0) === 0 &&
        paths.length === result.completed.length
      ) {
        resetSelection()
      }
      void queryClient.invalidateQueries({ queryKey: ["files"] })
    },
  })

  const transferAction = useTaskAction<
    FileBatchResult,
    { mode: "copy" | "move"; paths: string[]; destPath: string }
  >({
    kind: TASK_KINDS.fileCopy,
    target: (payload) => fileTaskTarget([...payload.paths, payload.destPath]),
    run: (requestId, payload) =>
      payload.mode === "copy"
        ? copyEntriesApi(requestId, payload.paths, payload.destPath)
        : moveEntriesApi(requestId, payload.paths, payload.destPath),
    onCompleted: (result, payload) => {
      const issueMessages = [
        ...result.failed.map((item) => item.message),
        ...(result.partial ?? []).map((item) => item.message),
      ]
      const issueCount = issueMessages.length
      const action = payload.mode === "copy" ? "已复制" : "已移动"
      // 同上：存在失败或需核实项时按部分完成提示。
      if (issueCount === 0) {
        toast.success(`${action} ${result.completed.length} 项`)
      } else {
        toast.warning(
          `${action} ${result.completed.length} 项，${issueCount} 项需要核实`,
          { description: issueMessages.join("；") }
        )
      }

      if (
        payload.mode === "move" &&
        result.failed.length === 0 &&
        (result.partial?.length ?? 0) === 0
      ) {
        resetSelection()
      }
      void queryClient.invalidateQueries({ queryKey: ["files"] })
    },
  })

  const entries = currentQuery.data?.entries ?? []
  const resolvedPath = currentQuery.data?.path ?? targetPath
  const crumbs: PathCrumb[] = resolvedPath
    ? buildCrumbs(rootPath, resolvedPath)
    : []
  const selectedEntries = entries.filter((entry) =>
    pane.selected.includes(entry.path)
  )

  const isSelected = (path: string): boolean => pane.selected.includes(path)
  const selectOnly = (path: string): void => {
    local.setActivePane(paneId)
    local.setSelected([path], paneId)
  }

  /** 让当前目录与已展开的树节点重新拉一次。 */
  const refresh = (): void => {
    void queryClient.invalidateQueries({ queryKey: filesKeys.all })
  }

  const enterDirectory = (path: string): void => {
    local.enterDirectory(rootPath, path, paneId)
  }

  const goToParent = (): void => {
    if (!rootPath) return
    const parent = parentPath(rootPath, resolvedPath)
    if (parent === resolvedPath) return
    local.enterDirectory(rootPath, parent, paneId)
  }

  const canGoUp = rootPath.length > 0 && resolvedPath !== rootPath

  /**
   * 写操作后清空选择：删除与移动会让被选条目离开当前目录，
   * 选择留着就会出现指向不存在条目的残留。
   */
  const resetSelection = (): void => {
    local.setSelected([], paneId)
  }

  const createEntry = (kind: "mkdir" | "newfile", name: string) =>
    createAction.run({ kind, parent: resolvedPath, name })

  const renameEntry = (path: string, name: string) =>
    renameAction.run({ path, name })

  const deleteEntries = (paths: string[]) =>
    paths.length === 0 ? Promise.resolve(false) : deleteAction.run(paths)

  const transferEntries = (
    mode: "copy" | "move",
    paths: string[],
    destPath: string
  ) =>
    paths.length === 0
      ? Promise.resolve(false)
      : transferAction.run({ mode, paths, destPath })

  const downloadEntry = (entry: FileEntry): void => {
    if (entry.kind !== "file") {
      toast.error("目录暂不支持下载")
      return
    }
    triggerDownload(entry.path)
  }

  const isMutating =
    createAction.busy ||
    renameAction.busy ||
    deleteAction.busy ||
    transferAction.busy

  // 搜索词、模式与开关都来自共享 store；对象引用稳定，避免每次渲染都换 query key
  const searchInput = useMemo<FileSearchRequest | null>(
    () =>
      local.search.active && local.search.query.trim().length > 0
        ? {
            root:
              local.search.scope === "global" ? rootPath || "/" : resolvedPath,
            query: local.search.query.trim(),
            mode: local.search.mode,
            caseSensitive: local.search.caseSensitive,
            searchContent: local.search.searchContent,
            scope: local.search.scope,
            // 范围选项直接决定契约里的 maxDepth：仅当前目录只走一层
            maxDepth:
              local.search.scope === "current"
                ? SEARCH_CURRENT_DEPTH
                : SEARCH_SUBTREE_DEPTH,
          }
        : null,
    [local.search, resolvedPath, rootPath]
  )
  const searchQuery = useFileSearchQuery(searchInput)

  /** 打开某条搜索结果：目录直接进入，文件跳到所在目录并选中。 */
  const openSearchResult = (
    entryPath: string,
    kind: "dir" | "file" = "file"
  ): void => {
    if (kind === "dir") {
      local.enterDirectory(rootPath, entryPath, paneId)
    } else {
      local.enterDirectory(rootPath, dirnameOf(entryPath), paneId)
      local.setSelected([entryPath], paneId)
    }
    local.clearSearch()
  }

  const rebuildFullIndex = () => rebuildIndexAction.run({ scope: "full" })
  const rebuildCurrentDirIndex = () =>
    rebuildIndexAction.run({
      scope: "directory",
      path: resolvedPath || rootPath || "/",
    })
  /** 重建某个指定目录的索引；待重建目录的逐条入口用它。 */
  const rebuildDirIndex = (dirPath: string) =>
    rebuildIndexAction.run({ scope: "directory", path: dirPath })

  return {
    paneId,
    // 数据
    rootPath,
    currentPath: resolvedPath,
    entries,
    crumbs,
    selectedEntries,
    isLoading: currentQuery.isLoading || rootQuery.isLoading,
    isFetching: currentQuery.isFetching,
    isMutating,
    error: currentQuery.error ?? rootQuery.error,

    // 本地共享状态
    isExpanded: (path: string) => local.expanded.includes(path),
    toggleExpanded: local.toggleExpanded,
    collapseAll: local.collapseAll,

    // 内容搜索
    search: local.search,
    setSearchQuery: local.setSearchQuery,
    setSearchMode: local.setSearchMode,
    setSearchCaseSensitive: local.setSearchCaseSensitive,
    setSearchContent: local.setSearchContent,
    setSearchScope: local.setSearchScope,
    submitSearch: local.submitSearch,
    clearSearch: local.clearSearch,
    searchResult: searchQuery.data ?? null,
    searchLoading: searchQuery.isFetching,
    searchError: searchQuery.error,
    openSearchResult,
    selected: pane.selected,
    isSelected,
    selectOnly,
    toggleSelected: (path: string, checked: boolean) => {
      local.setActivePane(paneId)
      local.toggleSelected(path, checked, paneId)
    },
    setSelectedForPaths: (checked: boolean, paths: string[]) => {
      local.setActivePane(paneId)
      local.setSelectedForPaths(checked, paths, paneId)
    },
    clearSelection: () => local.clearSelection(paneId),

    // 导航
    enterDirectory,
    goToParent,
    canGoUp,
    refresh,

    // 写操作
    createEntry,
    renameEntry,
    deleteEntries,
    transferEntries,
    downloadEntry,

    // 统一文件索引
    indexStatus: indexStatusQuery.data ?? null,
    isRebuildingIndex: rebuildIndexAction.busy,
    rebuildFullIndex,
    rebuildCurrentDirIndex,
    rebuildDirIndex,
  }
}

export type FilesModel = ReturnType<typeof useFiles>
