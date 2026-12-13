import { create } from "zustand"
import { persist } from "zustand/middleware"
import { isSameLocation, normalizePath } from "./domain"
import type {
  FinderClipboard,
  FinderFavorite,
  FinderLocation,
  FinderSearchFilters,
  FinderSortBy,
  FinderSortOrder,
  FinderTab,
  FinderViewMode,
  ResultTreeSortBy,
  ResultViewMode,
} from "./types"

const DEFAULT_SEARCH_FILTERS: FinderSearchFilters = {
  query: "",
  scope: "global",
  mode: "fuzzy",
  kind: "all",
  ext: "",
  minSizeMb: 0,
}

let tabSeq = 1
const nextTabId = (): string => `files-tab-${Date.now()}-${tabSeq++}`

const createTab = (location: FinderLocation): FinderTab => ({
  id: nextTabId(),
  location,
  history: [location],
  historyIndex: 0,
  columnPath: null,
})

export type FilesLocalState = {
  tabs: FinderTab[]
  activeTabId: string
  /** 普通目录浏览视图模式 */
  viewMode: FinderViewMode
  /** 智能分类与索引检索结果的视图模式（默认目录树） */
  resultViewMode: ResultViewMode
  /** 结果目录树的排序方式 */
  treeSortBy: ResultTreeSortBy
  /** 结果目录树是否折叠单子目录空链 */
  treeCompact: boolean
  /** 目录视图是否递归平铺显示所有子目录和子文件 */
  flattenDir: boolean
  /** 列表/图标视图是否按所属目录分组展示 */
  groupByDirectory: boolean
  iconScale: number
  sortBy: FinderSortBy
  sortOrder: FinderSortOrder
  foldersFirst: boolean
  showHidden: boolean
  showInspector: boolean
  showPathBar: boolean
  sidebarOpen: boolean
  favorites: FinderFavorite[]
  clipboard: FinderClipboard | null
  search: FinderSearchFilters
  /** 已初始化默认路径标记，首次拿到服务端默认 home 后自动定位。 */
  initializedRoot: boolean

  initHomePath: (homePath: string) => void
  navigate: (location: FinderLocation) => void
  goBack: () => void
  goForward: () => void
  setColumnPath: (path: string | null) => void
  openNewTab: (location?: FinderLocation) => void
  switchTab: (tabId: string) => void
  closeTab: (tabId: string) => void
  setViewMode: (mode: FinderViewMode) => void
  setResultViewMode: (mode: ResultViewMode) => void
  setTreeSortBy: (sortBy: ResultTreeSortBy) => void
  toggleTreeCompact: () => void
  toggleFlattenDir: () => void
  toggleGroupByDirectory: () => void
  setIconScale: (scale: number) => void
  setSort: (sortBy: FinderSortBy, sortOrder?: FinderSortOrder) => void
  toggleFoldersFirst: () => void
  toggleShowHidden: () => void
  toggleInspector: () => void
  togglePathBar: () => void
  toggleSidebar: () => void
  addFavorite: (fav: FinderFavorite) => void
  removeFavorite: (path: string) => void
  setClipboard: (clipboard: FinderClipboard | null) => void
  updateSearch: (patch: Partial<FinderSearchFilters>) => void
  clearSearch: () => void
}

const initialTab = createTab({ type: "directory", path: "/" })

export const useFilesLocalStore = create<FilesLocalState>()(
  persist(
    (set, get) => ({
      tabs: [initialTab],
      activeTabId: initialTab.id,
      viewMode: "list",
      resultViewMode: "tree",
      treeSortBy: "size",
      treeCompact: true,
      flattenDir: false,
      groupByDirectory: false,
      iconScale: 96,
      sortBy: "name",
      sortOrder: "asc",
      foldersFirst: true,
      showHidden: false,
      showInspector: true,
      showPathBar: true,
      sidebarOpen: true,
      favorites: [],
      clipboard: null,
      search: { ...DEFAULT_SEARCH_FILTERS },
      initializedRoot: false,

      initHomePath: (homePath) => {
        const state = get()
        if (state.initializedRoot) return
        const normalized = normalizePath(homePath)
        const first = state.tabs[0]
        const shouldReplace =
          state.tabs.length === 1 &&
          first?.location.type === "directory" &&
          first.location.path === "/"
        if (!shouldReplace) {
          set({ initializedRoot: true })
          return
        }
        const loc: FinderLocation = { type: "directory", path: normalized }
        set({
          initializedRoot: true,
          tabs: [
            {
              ...first,
              location: loc,
              history: [loc],
              historyIndex: 0,
              columnPath: null,
            },
          ],
        })
      },

      navigate: (location) => {
        const normalizedLoc: FinderLocation =
          location.type === "directory"
            ? { type: "directory", path: normalizePath(location.path) }
            : location
        set((state) => ({
          search: { ...DEFAULT_SEARCH_FILTERS, scope: state.search.scope },
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab
            if (isSameLocation(tab.location, normalizedLoc)) {
              return { ...tab, columnPath: null }
            }
            const truncated = tab.history.slice(0, tab.historyIndex + 1)
            const nextHistory = [...truncated, normalizedLoc].slice(-50)
            return {
              ...tab,
              location: normalizedLoc,
              history: nextHistory,
              historyIndex: nextHistory.length - 1,
              columnPath: null,
            }
          }),
        }))
      },

      goBack: () => {
        set((state) => ({
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId || tab.historyIndex <= 0)
              return tab
            const nextIndex = tab.historyIndex - 1
            return {
              ...tab,
              location: tab.history[nextIndex],
              historyIndex: nextIndex,
              columnPath: null,
            }
          }),
        }))
      },

      goForward: () => {
        set((state) => ({
          tabs: state.tabs.map((tab) => {
            if (
              tab.id !== state.activeTabId ||
              tab.historyIndex >= tab.history.length - 1
            ) {
              return tab
            }
            const nextIndex = tab.historyIndex + 1
            return {
              ...tab,
              location: tab.history[nextIndex],
              historyIndex: nextIndex,
              columnPath: null,
            }
          }),
        }))
      },

      setColumnPath: (path) => {
        set((state) => ({
          tabs: state.tabs.map((tab) =>
            tab.id === state.activeTabId
              ? { ...tab, columnPath: path ? normalizePath(path) : null }
              : tab
          ),
        }))
      },

      openNewTab: (location) => {
        const state = get()
        const currentTab =
          state.tabs.find((t) => t.id === state.activeTabId) ?? state.tabs[0]
        const loc = location ??
          currentTab?.location ?? {
            type: "directory" as const,
            path: "/",
          }
        const normalizedLoc: FinderLocation =
          loc.type === "directory"
            ? { type: "directory", path: normalizePath(loc.path) }
            : loc
        const created = createTab(normalizedLoc)
        set({
          tabs: [...state.tabs, created],
          activeTabId: created.id,
        })
      },

      switchTab: (tabId) => {
        set((state) =>
          state.tabs.some((t) => t.id === tabId)
            ? { activeTabId: tabId }
            : state
        )
      },

      closeTab: (tabId) => {
        set((state) => {
          if (state.tabs.length <= 1) return state
          const idx = state.tabs.findIndex((t) => t.id === tabId)
          if (idx < 0) return state
          const nextTabs = state.tabs.filter((t) => t.id !== tabId)
          const nextActive =
            state.activeTabId === tabId
              ? nextTabs[Math.min(idx, nextTabs.length - 1)].id
              : state.activeTabId
          return { tabs: nextTabs, activeTabId: nextActive }
        })
      },

      setViewMode: (viewMode) => set({ viewMode }),
      setResultViewMode: (resultViewMode) => set({ resultViewMode }),
      setTreeSortBy: (treeSortBy) => set({ treeSortBy }),
      toggleTreeCompact: () =>
        set((state) => ({ treeCompact: !state.treeCompact })),
      toggleFlattenDir: () =>
        set((state) => ({ flattenDir: !state.flattenDir })),
      toggleGroupByDirectory: () =>
        set((state) => ({ groupByDirectory: !state.groupByDirectory })),
      setIconScale: (iconScale) =>
        set({ iconScale: Math.max(64, Math.min(160, iconScale)) }),
      setSort: (sortBy, sortOrder) =>
        set((state) => {
          if (sortOrder) return { sortBy, sortOrder }
          if (state.sortBy === sortBy) {
            return {
              sortBy,
              sortOrder: state.sortOrder === "asc" ? "desc" : "asc",
            }
          }
          return {
            sortBy,
            sortOrder:
              sortBy === "size" ||
              sortBy === "allocated" ||
              sortBy === "modified"
                ? "desc"
                : "asc",
          }
        }),
      toggleFoldersFirst: () =>
        set((state) => ({ foldersFirst: !state.foldersFirst })),
      toggleShowHidden: () =>
        set((state) => ({ showHidden: !state.showHidden })),
      toggleInspector: () =>
        set((state) => ({ showInspector: !state.showInspector })),
      togglePathBar: () =>
        set((state) => ({ showPathBar: !state.showPathBar })),
      toggleSidebar: () =>
        set((state) => ({ sidebarOpen: !state.sidebarOpen })),

      addFavorite: (fav) => {
        const normalized = normalizePath(fav.path)
        set((state) => {
          if (state.favorites.some((item) => item.path === normalized)) {
            return state
          }
          return {
            favorites: [
              ...state.favorites,
              { path: normalized, label: fav.label },
            ],
          }
        })
      },

      removeFavorite: (target) => {
        const normalized = normalizePath(target)
        set((state) => ({
          favorites: state.favorites.filter((item) => item.path !== normalized),
        }))
      },

      setClipboard: (clipboard) => set({ clipboard }),
      updateSearch: (patch) =>
        set((state) => ({ search: { ...state.search, ...patch } })),
      clearSearch: () => set({ search: { ...DEFAULT_SEARCH_FILTERS } }),
    }),
    {
      name: "hostdeck-files-v2",
      version: 2,
      migrate: (persisted) => {
        if (persisted && typeof persisted === "object") {
          const rest = { ...(persisted as Record<string, unknown>) }
          delete rest.tagsByPath
          return rest as unknown as FilesLocalState
        }
        return persisted as FilesLocalState
      },
      partialize: (state) => ({
        viewMode: state.viewMode,
        resultViewMode: state.resultViewMode,
        treeSortBy: state.treeSortBy,
        treeCompact: state.treeCompact,
        flattenDir: state.flattenDir,
        groupByDirectory: state.groupByDirectory,
        iconScale: state.iconScale,
        sortBy: state.sortBy,
        sortOrder: state.sortOrder,
        foldersFirst: state.foldersFirst,
        showHidden: state.showHidden,
        showInspector: state.showInspector,
        showPathBar: state.showPathBar,
        favorites: state.favorites,
      }),
    }
  )
)
