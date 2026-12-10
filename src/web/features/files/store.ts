import { getActiveHostId, subscribeActiveHostId } from "@shared/client-api"
import { isDescendantPath } from "@web/features/files/domain"
import {
  type ClipboardMode,
  closeTabInPane,
  createInitialFinderWorkspace,
  type FinderWorkspaceState,
  getActiveTabOfPane,
  navigateActiveTabInPane,
  openTabInPane,
  type PaneId,
  readStoredFavorites,
  type SplitMode,
  saveStoredFavorites,
  setSplitModeInWorkspace,
  switchTabInPane,
  toggleFavoritePath,
} from "@web/features/files/finderWorkspace"
import { create } from "zustand"

let nextTabCounter = 3

const updatePaneSelection = (
  finder: FinderWorkspaceState,
  paneId: PaneId,
  selected: string[]
): FinderWorkspaceState => ({
  ...finder,
  panes: {
    ...finder.panes,
    [paneId]: {
      ...finder.panes[paneId],
      selected,
    },
  },
})

const collectAncestors = (rootPath: string, targetPath: string): string[] => {
  const ancestors: string[] = []
  let cursor = targetPath
  while (cursor !== rootPath && isDescendantPath(rootPath, cursor)) {
    ancestors.push(cursor)
    const index = cursor.lastIndexOf("/")
    if (index <= 0) break
    cursor = cursor.slice(0, index)
  }
  return ancestors
}

export type FilesSearchState = {
  query: string
  mode: "fuzzy" | "substring" | "wildcard" | "exact"
  caseSensitive: boolean
  /** 关掉时只比文件名（走统一紧凑索引），开启才会读文件内容。 */
  searchContent: boolean
  /**
   * 搜索范围：仅当前目录（一层）、含子目录或全盘。
   * 仅搜文件名且索引就绪时，含子目录与全盘均直查统一紧凑索引。
   */
  scope: "current" | "subtree" | "global"
  active: boolean
}

type FilesLocalState = {
  /** 主/副栏、多标签页、收藏目录、剪贴板状态（Finder 工作区）。 */
  finder: FinderWorkspaceState
  /** 正在拖拽中的源路径（供跨栏/跨标签页/收藏夹拖拽共享）。 */
  draggingPaths: string[]
  /** 与 activePane 同步的便捷字段。 */
  currentPath: string
  /** 目录树里已展开的路径。 */
  expanded: string[]
  /** 当前栏选中的条目路径。 */
  selected: string[]
  /** 内容搜索的输入；active 为 true 时才真的发请求。 */
  search: FilesSearchState

  setDraggingPaths: (paths: string[]) => void
  setSplitMode: (splitMode: SplitMode) => void
  setActivePane: (paneId: PaneId) => void
  openTab: (paneId: PaneId, targetPath?: string) => void
  switchTab: (paneId: PaneId, tabId: string) => void
  closeTab: (paneId: PaneId, tabId: string) => void
  toggleFavorite: (targetPath: string, label?: string) => void
  setClipboard: (
    mode: ClipboardMode,
    paths: string[],
    sourcePane: PaneId
  ) => void
  clearClipboard: () => void

  setCurrentPath: (path: string, paneId?: PaneId) => void
  enterDirectory: (rootPath: string, path: string, paneId?: PaneId) => void
  toggleExpanded: (path: string) => void
  expandAncestors: (rootPath: string, path: string) => void
  collapseAll: () => void
  setSelected: (paths: string[], paneId?: PaneId) => void
  replaceSelectedPath: (from: string, to: string, paneId?: PaneId) => void
  toggleSelected: (path: string, checked: boolean, paneId?: PaneId) => void
  setSelectedForPaths: (
    checked: boolean,
    paths: string[],
    paneId?: PaneId
  ) => void
  clearSelection: (paneId?: PaneId) => void

  setSearchQuery: (query: string) => void
  setSearchMode: (mode: FilesSearchState["mode"]) => void
  setSearchCaseSensitive: (value: boolean) => void
  setSearchContent: (value: boolean) => void
  setSearchScope: (scope: FilesSearchState["scope"]) => void
  submitSearch: () => void
  clearSearch: () => void
}

const syncConvenience = (finder: FinderWorkspaceState) => {
  const activePane = finder.panes[finder.activePane]
  return {
    currentPath: getActiveTabOfPane(activePane).path,
    selected: [...activePane.selected],
  }
}

export const useFilesLocalStore = create<FilesLocalState>((set) => ({
  finder: createInitialFinderWorkspace(
    "",
    readStoredFavorites(getActiveHostId())
  ),
  draggingPaths: [],
  currentPath: "",
  expanded: [],
  selected: [],

  setDraggingPaths: (draggingPaths) => set({ draggingPaths }),

  setSplitMode: (splitMode) =>
    set((state) => {
      const nextFinder = setSplitModeInWorkspace(state.finder, splitMode)
      return { finder: nextFinder, ...syncConvenience(nextFinder) }
    }),

  setActivePane: (paneId) =>
    set((state) => {
      if (state.finder.activePane === paneId) return state
      const nextFinder = { ...state.finder, activePane: paneId }
      return { finder: nextFinder, ...syncConvenience(nextFinder) }
    }),

  openTab: (paneId, targetPath) =>
    set((state) => {
      const resolvedTarget =
        targetPath ?? getActiveTabOfPane(state.finder.panes[paneId]).path
      const newTabId = `tab-${nextTabCounter++}`
      const nextFinder = openTabInPane(
        state.finder,
        paneId,
        newTabId,
        resolvedTarget
      )
      return { finder: nextFinder, ...syncConvenience(nextFinder) }
    }),

  switchTab: (paneId, tabId) =>
    set((state) => {
      const nextFinder = switchTabInPane(state.finder, paneId, tabId)
      return { finder: nextFinder, ...syncConvenience(nextFinder) }
    }),

  closeTab: (paneId, tabId) =>
    set((state) => {
      const nextFinder = closeTabInPane(state.finder, paneId, tabId)
      return { finder: nextFinder, ...syncConvenience(nextFinder) }
    }),

  toggleFavorite: (targetPath, label) =>
    set((state) => {
      const nextFinder = toggleFavoritePath(state.finder, targetPath, label)
      saveStoredFavorites(getActiveHostId(), nextFinder.favorites)
      return { finder: nextFinder }
    }),

  setClipboard: (mode, paths, sourcePane) =>
    set((state) => ({
      finder: {
        ...state.finder,
        clipboard:
          paths.length > 0 ? { mode, paths: [...paths], sourcePane } : null,
      },
    })),

  clearClipboard: () =>
    set((state) => ({
      finder: { ...state.finder, clipboard: null },
    })),

  setCurrentPath: (path, paneId) =>
    set((state) => {
      const targetPane = paneId ?? state.finder.activePane
      const nextFinder = navigateActiveTabInPane(state.finder, targetPane, path)
      return { finder: nextFinder, ...syncConvenience(nextFinder) }
    }),

  enterDirectory: (rootPath, path, paneId) =>
    set((state) => {
      const targetPane = paneId ?? state.finder.activePane
      const nextFinder = navigateActiveTabInPane(state.finder, targetPane, path)
      const ancestors = collectAncestors(rootPath, path)
      return {
        finder: nextFinder,
        ...syncConvenience(nextFinder),
        expanded: Array.from(new Set([...state.expanded, ...ancestors])),
      }
    }),

  toggleExpanded: (path) =>
    set((state) => ({
      expanded: state.expanded.includes(path)
        ? state.expanded.filter((item) => item !== path)
        : [...state.expanded, path],
    })),

  expandAncestors: (rootPath, path) =>
    set((state) => {
      const lineage = [rootPath, ...collectAncestors(rootPath, path)]
      return { expanded: Array.from(new Set([...state.expanded, ...lineage])) }
    }),

  collapseAll: () => set({ expanded: [] }),

  setSelected: (selected, paneId) =>
    set((state) => {
      const targetPane = paneId ?? state.finder.activePane
      const nextFinder = updatePaneSelection(state.finder, targetPane, selected)
      return { finder: nextFinder, ...syncConvenience(nextFinder) }
    }),

  replaceSelectedPath: (from, to, paneId) =>
    set((state) => {
      const targetPane = paneId ?? state.finder.activePane
      const currentSelected = state.finder.panes[targetPane].selected
      const nextFinder = updatePaneSelection(
        state.finder,
        targetPane,
        currentSelected.map((item) => (item === from ? to : item))
      )
      return { finder: nextFinder, ...syncConvenience(nextFinder) }
    }),

  toggleSelected: (path, checked, paneId) =>
    set((state) => {
      const targetPane = paneId ?? state.finder.activePane
      const prev = state.finder.panes[targetPane].selected
      const next = checked
        ? Array.from(new Set([...prev, path]))
        : prev.filter((item) => item !== path)
      const nextFinder = updatePaneSelection(state.finder, targetPane, next)
      return { finder: nextFinder, ...syncConvenience(nextFinder) }
    }),

  setSelectedForPaths: (checked, paths, paneId) =>
    set((state) => {
      const targetPane = paneId ?? state.finder.activePane
      const prev = state.finder.panes[targetPane].selected
      const next = checked
        ? Array.from(new Set([...prev, ...paths]))
        : prev.filter((item) => !paths.includes(item))
      const nextFinder = updatePaneSelection(state.finder, targetPane, next)
      return { finder: nextFinder, ...syncConvenience(nextFinder) }
    }),

  clearSelection: (paneId) =>
    set((state) => {
      const targetPane = paneId ?? state.finder.activePane
      const nextFinder = updatePaneSelection(state.finder, targetPane, [])
      return { finder: nextFinder, ...syncConvenience(nextFinder) }
    }),

  search: {
    query: "",
    mode: "fuzzy",
    caseSensitive: false,
    searchContent: false,
    scope: "subtree",
    active: false,
  },

  setSearchQuery: (query) =>
    set((state) => ({ search: { ...state.search, query } })),

  setSearchMode: (mode) =>
    set((state) => ({ search: { ...state.search, mode } })),

  setSearchCaseSensitive: (caseSensitive) =>
    set((state) => ({ search: { ...state.search, caseSensitive } })),

  setSearchContent: (searchContent) =>
    set((state) => ({ search: { ...state.search, searchContent } })),

  setSearchScope: (scope) =>
    set((state) => ({ search: { ...state.search, scope } })),

  submitSearch: () =>
    set((state) => {
      const targetPane = state.finder.activePane
      const nextFinder = updatePaneSelection(state.finder, targetPane, [])
      return {
        finder: nextFinder,
        search: {
          ...state.search,
          active: state.search.query.trim().length > 0,
        },
        selected: [],
      }
    }),

  clearSearch: () =>
    set((state) => ({ search: { ...state.search, query: "", active: false } })),
}))

subscribeActiveHostId(() => {
  const nextFinder = createInitialFinderWorkspace(
    "",
    readStoredFavorites(getActiveHostId())
  )
  useFilesLocalStore.setState((state) => ({
    finder: nextFinder,
    draggingPaths: [],
    currentPath: "",
    expanded: [],
    selected: [],
    search: { ...state.search, query: "", active: false },
  }))
})
