/**
 * 文件管理 Finder 化扩展规范：多标签页、常用目录收藏、双栏分屏（左右/上下）、
 * 剪切/复制/粘贴板与跨栏拖拽移动/复制纯函数状态机（SSOT）。
 */

export type SplitMode = "single" | "horizontal" | "vertical"
export type PaneId = "primary" | "secondary"
export type ClipboardMode = "copy" | "cut"
export type DropTransferMode = "copy" | "move"

export type FileTabSpec = {
  readonly id: string
  readonly path: string
  readonly title: string
}

export type FileFavoriteSpec = {
  readonly path: string
  readonly label: string
}

export type FileClipboardSpec = {
  readonly mode: ClipboardMode
  readonly paths: readonly string[]
  readonly sourcePane: PaneId
}

export type FilePaneSpec = {
  readonly id: PaneId
  readonly tabs: readonly FileTabSpec[]
  readonly activeTabId: string
  readonly selected: readonly string[]
}

export type FinderWorkspaceState = {
  readonly splitMode: SplitMode
  readonly activePane: PaneId
  readonly panes: Readonly<Record<PaneId, FilePaneSpec>>
  readonly favorites: readonly FileFavoriteSpec[]
  readonly clipboard: FileClipboardSpec | null
}

export const FINDER_LIMITS = {
  maxTabsPerPane: 16,
  maxFavorites: 32,
} as const

export const tabTitleFromPath = (targetPath: string): string => {
  if (!targetPath || targetPath === "/") return "/"
  const parts = targetPath.split("/").filter(Boolean)
  return parts[parts.length - 1] ?? "/"
}

export const createInitialFinderWorkspace = (
  rootPath: string
): FinderWorkspaceState => ({
  splitMode: "single",
  activePane: "primary",
  panes: {
    primary: {
      id: "primary",
      tabs: [
        { id: "tab-1", path: rootPath, title: tabTitleFromPath(rootPath) },
      ],
      activeTabId: "tab-1",
      selected: [],
    },
    secondary: {
      id: "secondary",
      tabs: [
        { id: "tab-2", path: rootPath, title: tabTitleFromPath(rootPath) },
      ],
      activeTabId: "tab-2",
      selected: [],
    },
  },
  favorites: [],
  clipboard: null,
})

export const setSplitMode = (
  state: FinderWorkspaceState,
  splitMode: SplitMode
): FinderWorkspaceState => {
  if (state.splitMode === splitMode) return state
  return {
    ...state,
    splitMode,
    activePane: splitMode === "single" ? "primary" : state.activePane,
  }
}

export const openTabInPane = (
  state: FinderWorkspaceState,
  paneId: PaneId,
  newTabId: string,
  targetPath: string
): FinderWorkspaceState => {
  const pane = state.panes[paneId]
  const nextTab: FileTabSpec = {
    id: newTabId,
    path: targetPath,
    title: tabTitleFromPath(targetPath),
  }
  const tabs = [...pane.tabs, nextTab].slice(-FINDER_LIMITS.maxTabsPerPane)
  return {
    ...state,
    activePane: paneId,
    panes: {
      ...state.panes,
      [paneId]: {
        ...pane,
        tabs,
        activeTabId: newTabId,
        selected: [],
      },
    },
  }
}

export const closeTabInPane = (
  state: FinderWorkspaceState,
  paneId: PaneId,
  tabId: string
): FinderWorkspaceState => {
  const pane = state.panes[paneId]
  if (pane.tabs.length <= 1) return state
  const index = pane.tabs.findIndex((t) => t.id === tabId)
  if (index === -1) return state
  const nextTabs = pane.tabs.filter((t) => t.id !== tabId)
  const nextActive =
    pane.activeTabId === tabId
      ? (nextTabs[Math.min(index, nextTabs.length - 1)]?.id ?? pane.activeTabId)
      : pane.activeTabId
  return {
    ...state,
    panes: {
      ...state.panes,
      [paneId]: {
        ...pane,
        tabs: nextTabs,
        activeTabId: nextActive,
      },
    },
  }
}

export const toggleFavoritePath = (
  state: FinderWorkspaceState,
  targetPath: string,
  label?: string
): FinderWorkspaceState => {
  const exists = state.favorites.some((item) => item.path === targetPath)
  const favorites = exists
    ? state.favorites.filter((item) => item.path !== targetPath)
    : [
        ...state.favorites,
        {
          path: targetPath,
          label: label?.trim() || tabTitleFromPath(targetPath),
        },
      ].slice(0, FINDER_LIMITS.maxFavorites)
  return { ...state, favorites }
}

export const resolveDropAction = (input: {
  readonly sourcePaths: readonly string[]
  readonly destDir: string
  readonly altKeyCopy: boolean
}): {
  readonly allowed: boolean
  readonly mode: DropTransferMode
  readonly reason: string | null
} => {
  if (input.sourcePaths.length === 0) {
    return { allowed: false, mode: "move", reason: "未选中任何条目" }
  }
  const normalizedDest =
    input.destDir.length > 1 ? input.destDir.replace(/\/+$/, "") : input.destDir
  // 禁止将目录拖拽移入/拷入其自身或子目录，防止递归死循环。
  for (const src of input.sourcePaths) {
    const normalizedSrc = src.length > 1 ? src.replace(/\/+$/, "") : src
    if (
      normalizedDest === normalizedSrc ||
      normalizedDest.startsWith(
        normalizedSrc === "/" ? "/" : `${normalizedSrc}/`
      )
    ) {
      if (normalizedDest === normalizedSrc) {
        return { allowed: false, mode: "move", reason: "不能拖放到自身" }
      }
      if (normalizedSrc !== "/") {
        return {
          allowed: false,
          mode: "move",
          reason: "不能把目录放进它自己的子目录",
        }
      }
    }
  }
  return {
    allowed: true,
    mode: input.altKeyCopy ? "copy" : "move",
    reason: null,
  }
}
