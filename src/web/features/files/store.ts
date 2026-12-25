import { LOCAL_HOST_ID } from "@shared/hosts"
import { create } from "zustand"
import { persist } from "zustand/middleware"
import { isSameLocation, normalizePath } from "./domain"
import type {
  FinderClipboard,
  FinderExtraPane,
  FinderFavorite,
  FinderLocation,
  FinderSearchFilters,
  FinderSortBy,
  FinderSortOrder,
  FinderSplitDirection,
  FinderTab,
  FinderViewMode,
  ResultTreeSortBy,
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
let paneSeq = 1
const nextPaneId = (): string => `files-pane-${Date.now()}-${paneSeq++}`

const createTab = (location: FinderLocation): FinderTab => ({
  id: nextTabId(),
  location,
  history: [location],
  historyIndex: 0,
})

export type HostFilesSession = {
  tabs: FinderTab[]
  activeTabId: string
  initializedRoot: boolean
}

export type FilesLocalState = {
  /** 当前主窗格绑定的主机 ID，用于按主机隔离与记忆标签页路径。 */
  activeHostId: string
  /** 按主机记忆的标签页与路径会话，切换主机时自动保存并恢复。 */
  hostSessions: Record<string, HostFilesSession>
  /** 按主机记忆的最近访问目录路径（供分屏窗格切换主机时直接恢复）。 */
  lastPathByHost: Record<string, string>
  tabs: FinderTab[]
  activeTabId: string
  /** 通用展示模式：列表 / 相册 / 树形 */
  viewMode: FinderViewMode
  /** 树形视图的排序方式 */
  treeSortBy: ResultTreeSortBy
  /** 树形视图是否折叠单子目录空链 */
  treeCompact: boolean
  /** 目录浏览时是否包含所有子目录与子文件 */
  includeSubdirs: boolean
  /** 列表/相册视图是否按所属目录分块展示 */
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
  /** 额外分屏主机窗格（支持打开一个或多个 Host 目录并排操作）。 */
  extraPanes: FinderExtraPane[]
  /** 多窗格排列方向：左右或上下。 */
  splitDirection: FinderSplitDirection

  initHomePath: (homePath: string) => void
  switchHost: (hostId: string) => void
  navigate: (location: FinderLocation) => void
  goBack: () => void
  goForward: () => void
  openNewTab: (location?: FinderLocation) => void
  switchTab: (tabId: string) => void
  closeTab: (tabId: string) => void
  reorderTabs: (activeId: string, overId: string) => void
  setViewMode: (mode: FinderViewMode) => void
  setTreeSortBy: (sortBy: ResultTreeSortBy) => void
  toggleTreeCompact: () => void
  toggleIncludeSubdirs: () => void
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
  addExtraPane: (hostId: string, initialPath?: string) => string
  removeExtraPane: (paneId: string) => void
  updateExtraPaneHost: (paneId: string, hostId: string) => void
  initExtraPaneHome: (paneId: string, homePath: string) => void
  navigateExtraPane: (paneId: string, path: string) => void
  goBackExtraPane: (paneId: string) => void
  goForwardExtraPane: (paneId: string) => void
  setSplitDirection: (dir: FinderSplitDirection) => void
}

const initialTab = createTab({ type: "directory", path: "/" })

export const useFilesLocalStore = create<FilesLocalState>()(
  persist(
    (set, get) => ({
      activeHostId: LOCAL_HOST_ID,
      hostSessions: {},
      lastPathByHost: {},
      tabs: [initialTab],
      activeTabId: initialTab.id,
      viewMode: "list",
      treeSortBy: "size",
      treeCompact: true,
      includeSubdirs: false,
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
      extraPanes: [],
      splitDirection: "horizontal",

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
          set((prev) => ({
            initializedRoot: true,
            hostSessions: {
              ...prev.hostSessions,
              [prev.activeHostId]: {
                tabs: prev.tabs,
                activeTabId: prev.activeTabId,
                initializedRoot: true,
              },
            },
          }))
          return
        }
        const loc: FinderLocation = { type: "directory", path: normalized }
        const nextTabs: FinderTab[] = [
          {
            ...first,
            location: loc,
            history: [loc],
            historyIndex: 0,
          },
        ]
        set((prev) => ({
          initializedRoot: true,
          tabs: nextTabs,
          lastPathByHost: {
            ...prev.lastPathByHost,
            [prev.activeHostId]: normalized,
          },
          hostSessions: {
            ...prev.hostSessions,
            [prev.activeHostId]: {
              tabs: nextTabs,
              activeTabId: first.id,
              initializedRoot: true,
            },
          },
        }))
      },

      switchHost: (nextHostId) => {
        const normalizedHost = nextHostId.trim() || LOCAL_HOST_ID
        set((state) => {
          if (state.activeHostId === normalizedHost) return state
          const savedSessions: Record<string, HostFilesSession> = {
            ...state.hostSessions,
            [state.activeHostId]: {
              tabs: state.tabs,
              activeTabId: state.activeTabId,
              initializedRoot: state.initializedRoot,
            },
          }
          const existing = savedSessions[normalizedHost]
          if (existing && existing.tabs.length > 0) {
            return {
              activeHostId: normalizedHost,
              hostSessions: savedSessions,
              tabs: existing.tabs,
              activeTabId: existing.activeTabId,
              initializedRoot: existing.initializedRoot,
              includeSubdirs: false,
              search: { ...DEFAULT_SEARCH_FILTERS, scope: state.search.scope },
              extraPanes: state.extraPanes.filter(
                (p) => p.hostId === normalizedHost
              ),
            }
          }
          const rememberedPath = state.lastPathByHost[normalizedHost]
          const freshTab = createTab({
            type: "directory",
            path: rememberedPath ? normalizePath(rememberedPath) : "/",
          })
          return {
            activeHostId: normalizedHost,
            hostSessions: savedSessions,
            tabs: [freshTab],
            activeTabId: freshTab.id,
            initializedRoot: Boolean(rememberedPath),
            includeSubdirs: false,
            search: { ...DEFAULT_SEARCH_FILTERS, scope: state.search.scope },
            extraPanes: state.extraPanes.filter(
              (p) => p.hostId === normalizedHost
            ),
          }
        })
      },

      navigate: (location) => {
        const normalizedLoc: FinderLocation =
          location.type === "directory"
            ? { type: "directory", path: normalizePath(location.path) }
            : location
        set((state) => {
          const nextTabs = state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab
            if (isSameLocation(tab.location, normalizedLoc)) {
              return tab
            }
            const truncated = tab.history.slice(0, tab.historyIndex + 1)
            const nextHistory = [...truncated, normalizedLoc].slice(-50)
            return {
              ...tab,
              location: normalizedLoc,
              history: nextHistory,
              historyIndex: nextHistory.length - 1,
            }
          })
          const nextLastPathByHost =
            normalizedLoc.type === "directory"
              ? {
                  ...state.lastPathByHost,
                  [state.activeHostId]: normalizedLoc.path,
                }
              : state.lastPathByHost
          return {
            includeSubdirs: false,
            search: { ...DEFAULT_SEARCH_FILTERS, scope: state.search.scope },
            tabs: nextTabs,
            lastPathByHost: nextLastPathByHost,
            hostSessions: {
              ...state.hostSessions,
              [state.activeHostId]: {
                tabs: nextTabs,
                activeTabId: state.activeTabId,
                initializedRoot: true,
              },
            },
          }
        })
      },

      goBack: () => {
        set((state) => ({
          includeSubdirs: false,
          tabs: state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId || tab.historyIndex <= 0)
              return tab
            const nextIndex = tab.historyIndex - 1
            return {
              ...tab,
              location: tab.history[nextIndex],
              historyIndex: nextIndex,
            }
          }),
        }))
      },

      goForward: () => {
        set((state) => ({
          includeSubdirs: false,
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
            }
          }),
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
            ? { activeTabId: tabId, includeSubdirs: false }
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

      reorderTabs: (activeId, overId) => {
        set((state) => {
          if (activeId === overId) return state
          const oldIndex = state.tabs.findIndex((t) => t.id === activeId)
          const newIndex = state.tabs.findIndex((t) => t.id === overId)
          if (oldIndex < 0 || newIndex < 0) return state
          const nextTabs = [...state.tabs]
          const [moved] = nextTabs.splice(oldIndex, 1)
          nextTabs.splice(newIndex, 0, moved)
          return { tabs: nextTabs }
        })
      },

      setViewMode: (viewMode) => set({ viewMode }),
      setTreeSortBy: (treeSortBy) => set({ treeSortBy }),
      toggleTreeCompact: () =>
        set((state) => ({ treeCompact: !state.treeCompact })),
      toggleIncludeSubdirs: () =>
        set((state) => ({ includeSubdirs: !state.includeSubdirs })),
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
      addExtraPane: (hostId, initialPath) => {
        const id = nextPaneId()
        const remembered = initialPath ?? get().lastPathByHost[hostId]
        const normalized = remembered ? normalizePath(remembered) : "/"
        const pane: FinderExtraPane = {
          id,
          hostId,
          path: normalized,
          history: [normalized],
          historyIndex: 0,
          initialized: Boolean(remembered),
        }
        set((state) => ({ extraPanes: [...state.extraPanes, pane] }))
        return id
      },
      removeExtraPane: (paneId) =>
        set((state) => ({
          extraPanes: state.extraPanes.filter((p) => p.id !== paneId),
        })),
      updateExtraPaneHost: (paneId, hostId) =>
        set((state) => {
          const remembered = state.lastPathByHost[hostId]
          const nextPath = remembered ? normalizePath(remembered) : "/"
          return {
            extraPanes: state.extraPanes.map((p) =>
              p.id === paneId
                ? {
                    ...p,
                    hostId,
                    path: nextPath,
                    history: [nextPath],
                    historyIndex: 0,
                    initialized: Boolean(remembered),
                  }
                : p
            ),
          }
        }),
      initExtraPaneHome: (paneId, homePath) => {
        const normalized = normalizePath(homePath)
        set((state) => {
          const target = state.extraPanes.find((p) => p.id === paneId)
          return {
            lastPathByHost: target
              ? { ...state.lastPathByHost, [target.hostId]: normalized }
              : state.lastPathByHost,
            extraPanes: state.extraPanes.map((p) =>
              p.id === paneId && !p.initialized
                ? {
                    ...p,
                    path: normalized,
                    history: [normalized],
                    historyIndex: 0,
                    initialized: true,
                  }
                : p
            ),
          }
        })
      },
      navigateExtraPane: (paneId, nextPath) => {
        const normalized = normalizePath(nextPath)
        set((state) => {
          const target = state.extraPanes.find((p) => p.id === paneId)
          return {
            lastPathByHost: target
              ? { ...state.lastPathByHost, [target.hostId]: normalized }
              : state.lastPathByHost,
            extraPanes: state.extraPanes.map((p) => {
              if (p.id !== paneId) return p
              if (p.path === normalized) return { ...p, initialized: true }
              const nextHistory = [
                ...p.history.slice(0, p.historyIndex + 1),
                normalized,
              ].slice(-50)
              return {
                ...p,
                path: normalized,
                history: nextHistory,
                historyIndex: nextHistory.length - 1,
                initialized: true,
              }
            }),
          }
        })
      },
      goBackExtraPane: (paneId) =>
        set((state) => ({
          extraPanes: state.extraPanes.map((p) => {
            if (p.id !== paneId || p.historyIndex <= 0) return p
            const nextIndex = p.historyIndex - 1
            return {
              ...p,
              path: p.history[nextIndex] ?? p.path,
              historyIndex: nextIndex,
            }
          }),
        })),
      goForwardExtraPane: (paneId) =>
        set((state) => ({
          extraPanes: state.extraPanes.map((p) => {
            if (p.id !== paneId || p.historyIndex >= p.history.length - 1) {
              return p
            }
            const nextIndex = p.historyIndex + 1
            return {
              ...p,
              path: p.history[nextIndex] ?? p.path,
              historyIndex: nextIndex,
            }
          }),
        })),
      setSplitDirection: (splitDirection) => set({ splitDirection }),
    }),
    {
      name: "hostdeck-files-v2",
      version: 4,
      migrate: (persisted) => {
        if (persisted && typeof persisted === "object") {
          const rest = { ...(persisted as Record<string, unknown>) }
          delete rest.resultViewMode
          delete rest.flattenDir
          // 不持久化 includeSubdirs，避免刷新或切回根目录时自动拉取全盘子项
          delete rest.includeSubdirs
          if (
            rest.viewMode !== "list" &&
            rest.viewMode !== "icons" &&
            rest.viewMode !== "tree"
          ) {
            rest.viewMode = "list"
          }
          return rest as unknown as FilesLocalState
        }
        return persisted as FilesLocalState
      },
      partialize: (state) => ({
        viewMode: state.viewMode,
        treeSortBy: state.treeSortBy,
        treeCompact: state.treeCompact,
        groupByDirectory: state.groupByDirectory,
        iconScale: state.iconScale,
        sortBy: state.sortBy,
        sortOrder: state.sortOrder,
        foldersFirst: state.foldersFirst,
        showHidden: state.showHidden,
        showInspector: state.showInspector,
        showPathBar: state.showPathBar,
        favorites: state.favorites,
        splitDirection: state.splitDirection,
        lastPathByHost: state.lastPathByHost,
      }),
    }
  )
)
